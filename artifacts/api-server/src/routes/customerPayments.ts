import { Router, type IRouter } from "express";
import { eq, inArray, and } from "drizzle-orm";
import { db, customerPaymentsTable, invoiceItemsTable, gstEntriesTable } from "@workspace/db";
import { requireRole, parseId } from "../middlewares/auth";

const router: IRouter = Router();
const canRead  = requireRole("admin", "accounts", "sales");
const canWrite = requireRole("admin", "accounts");

function computeTotals(items: Array<{ qty: number; unitRate: number; gstRate: number }>) {
  let subTotal = 0, gstTotal = 0;
  const computed = items.map(it => {
    const price     = Number(it.qty) * Number(it.unitRate);
    const gstAmount = price * (Number(it.gstRate) / 100);
    const total     = price + gstAmount;
    subTotal += price;
    gstTotal += gstAmount;
    return { price, gstAmount, total };
  });
  return { subTotal, gstTotal, totalAmount: subTotal + gstTotal, computed };
}

function serializeItem(i: typeof invoiceItemsTable.$inferSelect) {
  return {
    id: i.id,
    invoiceId: i.invoiceId,
    item: i.item,
    qty: Number(i.qty),
    unitRate: Number(i.unitRate),
    price: Number(i.price),
    gstRate: Number(i.gstRate),
    gstAmount: Number(i.gstAmount),
    total: Number(i.total),
  };
}

function serializeInvoice(
  p: typeof customerPaymentsTable.$inferSelect,
  items: typeof invoiceItemsTable.$inferSelect[]
) {
  return {
    id: p.id,
    invoiceNo: p.invoiceNo,
    customerName: p.customerName,
    gstNumber: p.gstNumber ?? null,
    invoiceDate: p.invoiceDate,
    dueDate: p.dueDate,
    subTotal: Number(p.subTotal),
    gstTotal: Number(p.gstTotal),
    totalAmount: Number(p.totalAmount),
    amtReceived: Number(p.amtReceived),
    balanceDue: Number(p.balanceDue),
    paymentStatus: p.paymentStatus,
    remarks: p.remarks,
    createdAt: p.createdAt.toISOString(),
    items: items.map(serializeItem),
  };
}

function deriveStatus(totalAmount: number, amtReceived: number): string {
  if (amtReceived <= 0) return "Pending";
  if (amtReceived >= totalAmount) return "Paid";
  return "Partial";
}

/** Derive an effective GST rate from totals */
function effectiveGstRate(subTotal: number, gstTotal: number): number {
  if (subTotal <= 0) return 18;
  return Math.round((gstTotal / subTotal) * 100 * 100) / 100;
}

/** Upsert a SALES GST entry for a customer invoice.
 *  Deletes any existing SALES entry with the same invoiceNo and re-inserts. */
async function upsertSalesGstEntry(opts: {
  invoiceNo: string;
  customerName: string;
  invoiceDate: string | null;
  subTotal: number;
  gstTotal: number;
  totalAmount: number;
}) {
  // Delete existing Sales entry for this invoiceNo
  const existing = await db
    .select({ id: gstEntriesTable.id })
    .from(gstEntriesTable)
    .where(and(
      eq(gstEntriesTable.invoiceNo, opts.invoiceNo),
      eq(gstEntriesTable.entryType, "SALES")
    ));
  for (const e of existing) {
    await db.delete(gstEntriesTable).where(eq(gstEntriesTable.id, e.id));
  }

  if (opts.gstTotal <= 0) return; // No GST to record

  const rate     = effectiveGstRate(opts.subTotal, opts.gstTotal);
  const halfGst  = opts.gstTotal / 2;
  const dateStr  = opts.invoiceDate ?? new Date().toISOString().split("T")[0];
  const month    = new Date(dateStr).getMonth() + 1;

  await db.insert(gstEntriesTable).values({
    entryType:       "SALES",
    invoiceNo:       opts.invoiceNo,
    date:            dateStr,
    month,
    customerVendor:  opts.customerName,
    transactionType: "Local",
    taxableAmount:   String(opts.subTotal),
    gstRate:         String(rate),
    cgst:            String(halfGst),
    sgst:            String(halfGst),
    igst:            "0",
    totalGst:        String(opts.gstTotal),
    invoiceTotal:    String(opts.totalAmount),
    remarks:         "Auto-created from Customer Invoice",
  });
}

/** Delete the SALES GST entry linked to an invoice */
async function deleteSalesGstEntry(invoiceNo: string) {
  const existing = await db
    .select({ id: gstEntriesTable.id })
    .from(gstEntriesTable)
    .where(and(
      eq(gstEntriesTable.invoiceNo, invoiceNo),
      eq(gstEntriesTable.entryType, "SALES")
    ));
  for (const e of existing) {
    await db.delete(gstEntriesTable).where(eq(gstEntriesTable.id, e.id));
  }
}

// ---------- Routes ----------

router.get("/customer-payments", canRead, async (req, res): Promise<void> => {
  const { status, search } = req.query;
  const invoices = await db
    .select()
    .from(customerPaymentsTable)
    .orderBy(customerPaymentsTable.createdAt);

  let filtered = invoices;
  if (status && typeof status === "string")
    filtered = filtered.filter(r => r.paymentStatus === status);
  if (search && typeof search === "string") {
    const s = search.toLowerCase();
    filtered = filtered.filter(r =>
      r.customerName.toLowerCase().includes(s) || r.invoiceNo.toLowerCase().includes(s)
    );
  }

  if (filtered.length === 0) { res.json([]); return; }
  const ids      = filtered.map(r => r.id);
  const allItems = await db.select().from(invoiceItemsTable).where(inArray(invoiceItemsTable.invoiceId, ids));
  const byInvoice = new Map<number, typeof invoiceItemsTable.$inferSelect[]>();
  for (const it of allItems) {
    if (!byInvoice.has(it.invoiceId)) byInvoice.set(it.invoiceId, []);
    byInvoice.get(it.invoiceId)!.push(it);
  }

  res.json(filtered.map(r => serializeInvoice(r, byInvoice.get(r.id) ?? [])));
});

router.post("/customer-payments", canWrite, async (req, res): Promise<void> => {
  const { invoiceNo, customerName, gstNumber, invoiceDate, dueDate, amtReceived, remarks, items = [] } = req.body;
  if (!invoiceNo || !customerName) {
    res.status(400).json({ error: "invoiceNo, customerName required" }); return;
  }
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: "At least one item required" }); return;
  }

  const { subTotal, gstTotal, totalAmount, computed } = computeTotals(items);
  const recv         = Number(amtReceived ?? 0);
  const balanceDue   = totalAmount - recv;
  const paymentStatus = req.body.paymentStatus ?? deriveStatus(totalAmount, recv);

  const [invoice] = await db.insert(customerPaymentsTable).values({
    invoiceNo, customerName,
    gstNumber: gstNumber ?? null,
    invoiceDate: invoiceDate ?? null,
    dueDate: dueDate ?? null,
    subTotal: String(subTotal),
    gstTotal: String(gstTotal),
    totalAmount: String(totalAmount),
    amtReceived: String(recv),
    balanceDue: String(balanceDue),
    paymentStatus,
    remarks: remarks ?? null,
  }).returning();

  const inserted = await db.insert(invoiceItemsTable).values(
    items.map((it: any, idx: number) => ({
      invoiceId:  invoice.id,
      item:       it.item,
      qty:        String(it.qty),
      unitRate:   String(it.unitRate),
      price:      String(computed[idx].price),
      gstRate:    String(it.gstRate),
      gstAmount:  String(computed[idx].gstAmount),
      total:      String(computed[idx].total),
    }))
  ).returning();

  // Auto-sync to GST register (SALES / GSTR-1)
  await upsertSalesGstEntry({ invoiceNo, customerName, invoiceDate: invoiceDate ?? null, subTotal, gstTotal, totalAmount });

  res.status(201).json(serializeInvoice(invoice, inserted));
});

router.patch("/customer-payments/:id", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }

  const ALLOWED = new Set(["invoiceNo","customerName","gstNumber","invoiceDate","dueDate","amtReceived","paymentStatus","remarks"]);
  const headerUpdates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.body)) {
    if (ALLOWED.has(k)) headerUpdates[k] = v;
  }

  let subTotal = 0, gstTotal = 0, totalAmount = 0;

  // If items provided, recompute totals
  if (Array.isArray(req.body.items) && req.body.items.length > 0) {
    const computed = computeTotals(req.body.items);
    subTotal    = computed.subTotal;
    gstTotal    = computed.gstTotal;
    totalAmount = computed.totalAmount;
    const recv  = Number(req.body.amtReceived ?? 0);
    headerUpdates.subTotal    = String(subTotal);
    headerUpdates.gstTotal    = String(gstTotal);
    headerUpdates.totalAmount = String(totalAmount);
    headerUpdates.amtReceived = String(recv);
    headerUpdates.balanceDue  = String(totalAmount - recv);
    if (!headerUpdates.paymentStatus) {
      headerUpdates.paymentStatus = deriveStatus(totalAmount, recv);
    }

    await db.delete(invoiceItemsTable).where(eq(invoiceItemsTable.invoiceId, id));
    await db.insert(invoiceItemsTable).values(
      req.body.items.map((it: any, idx: number) => {
        const c = computeTotals([it]).computed[0];
        return {
          invoiceId: id,
          item:      it.item,
          qty:       String(it.qty),
          unitRate:  String(it.unitRate),
          price:     String(c.price),
          gstRate:   String(it.gstRate),
          gstAmount: String(c.gstAmount),
          total:     String(c.total),
        };
      })
    );
  } else if (headerUpdates.amtReceived !== undefined) {
    const [current] = await db.select().from(customerPaymentsTable).where(eq(customerPaymentsTable.id, id));
    if (current) {
      const recv  = Number(headerUpdates.amtReceived);
      const total = Number(current.totalAmount);
      headerUpdates.balanceDue = String(total - recv);
      if (!headerUpdates.paymentStatus) {
        headerUpdates.paymentStatus = deriveStatus(total, recv);
      }
      subTotal    = Number(current.subTotal);
      gstTotal    = Number(current.gstTotal);
      totalAmount = total;
    }
  }

  // Fetch current record BEFORE update so we know the old invoiceNo
  const [before] = await db
    .select({ invoiceNo: customerPaymentsTable.invoiceNo })
    .from(customerPaymentsTable)
    .where(eq(customerPaymentsTable.id, id));
  const oldInvoiceNo = before?.invoiceNo;

  const [invoice] = await db
    .update(customerPaymentsTable)
    .set(headerUpdates)
    .where(eq(customerPaymentsTable.id, id))
    .returning();
  if (!invoice) { res.status(404).json({ error: "Not found" }); return; }

  const items = await db.select().from(invoiceItemsTable).where(eq(invoiceItemsTable.invoiceId, id));

  // If invoiceNo changed, remove GST entry under the old key first
  if (oldInvoiceNo && oldInvoiceNo !== invoice.invoiceNo) {
    await deleteSalesGstEntry(oldInvoiceNo);
  }

  // Re-sync GST entry under the current invoiceNo
  await upsertSalesGstEntry({
    invoiceNo:    invoice.invoiceNo,
    customerName: invoice.customerName,
    invoiceDate:  invoice.invoiceDate,
    subTotal:     Number(invoice.subTotal),
    gstTotal:     Number(invoice.gstTotal),
    totalAmount:  Number(invoice.totalAmount),
  });

  res.json(serializeInvoice(invoice, items));
});

router.delete("/customer-payments/:id", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const [inv] = await db.select({ invoiceNo: customerPaymentsTable.invoiceNo })
    .from(customerPaymentsTable).where(eq(customerPaymentsTable.id, id));
  if (inv) await deleteSalesGstEntry(inv.invoiceNo);
  await db.delete(invoiceItemsTable).where(eq(invoiceItemsTable.invoiceId, id));
  await db.delete(customerPaymentsTable).where(eq(customerPaymentsTable.id, id));
  res.sendStatus(204);
});

export default router;
