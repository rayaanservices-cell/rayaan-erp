import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import { db, vendorLedgerTable, gstEntriesTable } from "@workspace/db";
import { requireRole, parseId } from "../middlewares/auth";

const router: IRouter = Router();
const canAccess = requireRole("admin", "accounts");

function serialize(r: typeof vendorLedgerTable.$inferSelect) {
  return {
    id: r.id,
    date: r.date,
    vendorName: r.vendorName,
    gstNumber: r.gstNumber ?? null,
    billNo: r.billNo,
    itemPurchased: r.itemPurchased,
    qty: r.qty != null ? Number(r.qty) : null,
    unit: r.unit,
    rate: r.rate != null ? Number(r.rate) : null,
    billAmt: Number(r.billAmt),
    amtPaid: Number(r.amtPaid),
    balanceDue: Number(r.balanceDue),
    dueDate: r.dueDate,
    daysOverdue: r.daysOverdue,
    paymentStatus: r.paymentStatus,
    gstRate: r.gstRate != null ? Number(r.gstRate) : null,
    gstAmount: r.gstAmount != null ? Number(r.gstAmount) : null,
    transactionType: r.transactionType ?? "Local",
    remarks: r.remarks,
    createdAt: r.createdAt.toISOString(),
  };
}

const ALLOWED  = new Set(["date","vendorName","gstNumber","billNo","itemPurchased","qty","unit","rate","billAmt","amtPaid","balanceDue","dueDate","daysOverdue","paymentStatus","gstRate","gstAmount","transactionType","remarks"]);
const NUMERIC  = new Set(["qty","rate","billAmt","amtPaid","balanceDue","gstRate","gstAmount"]);

/** Compute GST amounts from billAmt (inclusive) and gstRate % */
function computeGst(billAmt: number, gstRate: number) {
  // Bill amount is GST-inclusive: taxable = billAmt / (1 + rate/100)
  const taxable   = billAmt / (1 + gstRate / 100);
  const gstAmount = billAmt - taxable;
  return { taxable, gstAmount };
}

/** Upsert a PURCHASE GST entry for a vendor bill.
 *  Uses billNo as the natural key (stored as invoiceNo in gst_entries). */
async function upsertPurchaseGstEntry(opts: {
  billNo: string;
  vendorName: string;
  date: string | null;
  billAmt: number;
  gstRate: number;
  transactionType: string;
}) {
  if (opts.gstRate <= 0) return; // Nothing to record

  const invoiceKey = opts.billNo || "";
  if (!invoiceKey) return;

  // Remove existing PURCHASE entry for this billNo
  const existing = await db
    .select({ id: gstEntriesTable.id })
    .from(gstEntriesTable)
    .where(and(
      eq(gstEntriesTable.invoiceNo, invoiceKey),
      eq(gstEntriesTable.entryType, "PURCHASE")
    ));
  for (const e of existing) {
    await db.delete(gstEntriesTable).where(eq(gstEntriesTable.id, e.id));
  }

  const { taxable, gstAmount } = computeGst(opts.billAmt, opts.gstRate);
  const isLocal = opts.transactionType !== "Interstate";
  const halfGst = gstAmount / 2;
  const dateStr = opts.date ?? new Date().toISOString().split("T")[0];
  const month   = new Date(dateStr).getMonth() + 1;

  await db.insert(gstEntriesTable).values({
    entryType:       "PURCHASE",
    invoiceNo:       invoiceKey,
    date:            dateStr,
    month,
    customerVendor:  opts.vendorName,
    transactionType: opts.transactionType,
    taxableAmount:   String(taxable),
    gstRate:         String(opts.gstRate),
    cgst:            isLocal ? String(halfGst) : "0",
    sgst:            isLocal ? String(halfGst) : "0",
    igst:            isLocal ? "0" : String(gstAmount),
    totalGst:        String(gstAmount),
    invoiceTotal:    String(opts.billAmt),
    remarks:         "Auto-created from Vendor Ledger",
  });
}

async function deletePurchaseGstEntry(billNo: string) {
  if (!billNo) return;
  const existing = await db
    .select({ id: gstEntriesTable.id })
    .from(gstEntriesTable)
    .where(and(
      eq(gstEntriesTable.invoiceNo, billNo),
      eq(gstEntriesTable.entryType, "PURCHASE")
    ));
  for (const e of existing) {
    await db.delete(gstEntriesTable).where(eq(gstEntriesTable.id, e.id));
  }
}

// ---------- Routes ----------

router.get("/vendor-ledger", canAccess, async (req, res): Promise<void> => {
  const { status, vendor } = req.query;
  const rows = await db.select().from(vendorLedgerTable).orderBy(vendorLedgerTable.createdAt);
  let filtered = rows;
  if (status && typeof status === "string")
    filtered = filtered.filter(r => r.paymentStatus === status);
  if (vendor && typeof vendor === "string") {
    const v = vendor.toLowerCase();
    filtered = filtered.filter(r => r.vendorName.toLowerCase().includes(v));
  }
  res.json(filtered.map(serialize));
});

router.post("/vendor-ledger", canAccess, async (req, res): Promise<void> => {
  const { date, vendorName, gstNumber, billNo, itemPurchased, qty, unit, rate, billAmt,
    amtPaid, balanceDue, dueDate, paymentStatus, gstRate, transactionType, remarks } = req.body;
  if (!vendorName || billAmt == null) {
    res.status(400).json({ error: "vendorName, billAmt required" }); return;
  }
  const bill    = Number(billAmt);
  const paid    = Number(amtPaid ?? 0);
  const gstRateN = gstRate != null ? Number(gstRate) : 0;
  const gstAmtN  = gstRateN > 0 ? computeGst(bill, gstRateN).gstAmount : null;

  const [row] = await db.insert(vendorLedgerTable).values({
    date:            date ?? null,
    vendorName,
    gstNumber:       gstNumber ?? null,
    billNo:          billNo ?? null,
    itemPurchased:   itemPurchased ?? null,
    qty:             qty  != null ? String(qty)  : null,
    unit:            unit ?? null,
    rate:            rate != null ? String(rate) : null,
    billAmt:         String(bill),
    amtPaid:         String(paid),
    balanceDue:      String(balanceDue ?? (bill - paid)),
    dueDate:         dueDate ?? null,
    daysOverdue:     null,
    paymentStatus:   paymentStatus ?? "Pending",
    gstRate:         gstRateN > 0 ? String(gstRateN) : null,
    gstAmount:       gstAmtN != null ? String(gstAmtN) : null,
    transactionType: transactionType ?? "Local",
    remarks:         remarks ?? null,
  }).returning();

  // Auto-sync to GST register (PURCHASE / GSTR-2)
  if (gstRateN > 0 && billNo) {
    await upsertPurchaseGstEntry({
      billNo,
      vendorName,
      date: date ?? null,
      billAmt: bill,
      gstRate: gstRateN,
      transactionType: transactionType ?? "Local",
    });
  }

  res.status(201).json(serialize(row));
});

router.patch("/vendor-ledger/:id", canAccess, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }

  // Fetch current record BEFORE update to track billNo changes
  const [before] = await db
    .select({ billNo: vendorLedgerTable.billNo, gstRate: vendorLedgerTable.gstRate })
    .from(vendorLedgerTable)
    .where(eq(vendorLedgerTable.id, id));
  const oldBillNo = before?.billNo;

  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.body)) {
    if (!ALLOWED.has(k)) continue;
    updates[k] = NUMERIC.has(k) && v != null ? String(v) : v;
  }

  // Recompute gstAmount if gstRate or billAmt changed
  const gstRateN = req.body.gstRate != null ? Number(req.body.gstRate) : null;
  const billAmtN = req.body.billAmt != null ? Number(req.body.billAmt) : null;
  if (gstRateN != null && billAmtN != null && gstRateN > 0) {
    updates.gstAmount = String(computeGst(billAmtN, gstRateN).gstAmount);
  } else if (gstRateN != null && gstRateN <= 0) {
    // GST explicitly removed
    updates.gstRate   = null;
    updates.gstAmount = null;
  }

  const [row] = await db.update(vendorLedgerTable).set(updates).where(eq(vendorLedgerTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }

  const newBillNo = row.billNo;
  const newGstR   = row.gstRate != null ? Number(row.gstRate) : 0;

  // If billNo changed, clean up the old GST entry
  if (oldBillNo && oldBillNo !== newBillNo) {
    await deletePurchaseGstEntry(oldBillNo);
  }

  if (newGstR > 0 && newBillNo) {
    // Upsert (recreates under new billNo if it changed)
    await upsertPurchaseGstEntry({
      billNo:          newBillNo,
      vendorName:      row.vendorName,
      date:            row.date,
      billAmt:         Number(row.billAmt),
      gstRate:         newGstR,
      transactionType: row.transactionType ?? "Local",
    });
  } else if (newBillNo) {
    // gstRate cleared — remove any existing PURCHASE entry
    await deletePurchaseGstEntry(newBillNo);
  }

  res.json(serialize(row));
});

router.delete("/vendor-ledger/:id", canAccess, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const [row] = await db.select({ billNo: vendorLedgerTable.billNo })
    .from(vendorLedgerTable).where(eq(vendorLedgerTable.id, id));
  if (row?.billNo) await deletePurchaseGstEntry(row.billNo);
  await db.delete(vendorLedgerTable).where(eq(vendorLedgerTable.id, id));
  res.sendStatus(204);
});

export default router;
