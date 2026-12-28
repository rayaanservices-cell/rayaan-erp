import { Router, type IRouter } from "express";
import bcrypt from "bcryptjs";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  sparePartsTable,
  csvImportLogsTable,
  stockActivityTable,
  machinesTable,
  machineBomTable,
  machineExpensesTable,
  ordersTable,
  orderItemsTable,
  productionItemsTable,
  dispatchItemsTable,
  customerPaymentsTable,
  invoiceItemsTable,
  expensesTable,
  vendorLedgerTable,
  gstEntriesTable,
  crmCustomersTable,
  crmCommunicationsTable,
  hrEmployeesTable,
  hrSalaryIncrementsTable,
  hrPayrollTable,
  hrSalaryPaymentsTable,
  usersTable,
  rolePermissionsTable,
} from "@workspace/db";
import { requireAdmin, requireRole } from "../middlewares/auth";
import {
  calculateEmploymentPay,
  calculatePayrollPaymentTotals,
  calculatePayrollTotals,
  getCalendarDays,
  getEmploymentDays,
  getMonthStart,
  getPayrollPaymentsForEmployeeMonth,
  getPayrollProratedSalary,
  getPayrollSalaryRate,
  roundMoney,
} from "../lib/hr-payroll";

const router: IRouter = Router();

// ─── helpers ──────────────────────────────────────────────────────────────────

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

function optStr(v: unknown): string | null {
  const s = str(v);
  return s ? s : null;
}

function num(v: unknown, fallback = 0): number {
  if (v == null || v === "") return fallback;
  const cleaned = typeof v === "string" ? v.replace(/[₹,\s%]/g, "") : v;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function optNum(v: unknown): number | null {
  if (v == null || v === "") return null;
  const cleaned = typeof v === "string" ? v.replace(/[₹,\s%]/g, "") : v;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function bool(v: unknown, fallback = false): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = str(v).toLowerCase();
  if (!s) return fallback;
  return ["true", "yes", "y", "1", "active", "received"].includes(s);
}

/** Normalise Excel serial numbers, ISO dates, or "15 Jan 2025" into YYYY-MM-DD */
function dateStr(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v === "number" && Number.isFinite(v) && v > 20000 && v < 80000) {
    // Excel epoch (1899-12-30)
    const ms = Math.round((v - 25569) * 86400 * 1000);
    return new Date(ms).toISOString().slice(0, 10);
  }
  const s = str(v);
  if (!s || s === "—" || s === "-") return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 10);
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const [, d, m, y] = dmy;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const d = String(parsed.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return s;
}

function monthStr(v: unknown): string | null {
  const s = str(v);
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  const d = dateStr(v);
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.slice(0, 7) : null;
}

function key(v: unknown): string {
  return str(v).toLowerCase();
}

function currentMonthIST(): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}`;
}

async function getActorName(userId: number | undefined): Promise<string> {
  if (!userId) return "System";
  const [u] = await db
    .select({ name: usersTable.name })
    .from(usersTable)
    .where(eq(usersTable.id, userId));
  return u?.name ?? "System";
}

function effectiveGstRate(subTotal: number, gstTotal: number): number {
  if (subTotal <= 0 || gstTotal <= 0) return 0;
  return Math.round((gstTotal / subTotal) * 10000) / 100;
}

async function upsertSalesGst(opts: {
  invoiceNo: string;
  customerName: string;
  invoiceDate: string | null;
  subTotal: number;
  gstTotal: number;
  totalAmount: number;
}) {
  const existing = await db
    .select({ id: gstEntriesTable.id })
    .from(gstEntriesTable)
    .where(and(eq(gstEntriesTable.invoiceNo, opts.invoiceNo), eq(gstEntriesTable.entryType, "SALES")));
  for (const e of existing) {
    await db.delete(gstEntriesTable).where(eq(gstEntriesTable.id, e.id));
  }
  if (opts.gstTotal <= 0) return;
  const d = opts.invoiceDate ?? new Date().toISOString().slice(0, 10);
  const half = roundMoney(opts.gstTotal / 2);
  await db.insert(gstEntriesTable).values({
    entryType: "SALES",
    invoiceNo: opts.invoiceNo,
    date: d,
    month: new Date(d).getMonth() + 1 || null,
    customerVendor: opts.customerName,
    transactionType: "Local",
    taxableAmount: String(roundMoney(opts.subTotal)),
    gstRate: String(effectiveGstRate(opts.subTotal, opts.gstTotal)),
    cgst: String(half),
    sgst: String(half),
    igst: "0",
    totalGst: String(roundMoney(opts.gstTotal)),
    invoiceTotal: String(roundMoney(opts.totalAmount)),
    remarks: "Auto-synced from Customer Invoice import",
  });
}

async function upsertPurchaseGst(opts: {
  billNo: string;
  vendorName: string;
  date: string | null;
  billAmt: number;
  gstRate: number;
  transactionType: string;
}) {
  const existing = await db
    .select({ id: gstEntriesTable.id })
    .from(gstEntriesTable)
    .where(and(eq(gstEntriesTable.invoiceNo, opts.billNo), eq(gstEntriesTable.entryType, "PURCHASE")));
  for (const e of existing) {
    await db.delete(gstEntriesTable).where(eq(gstEntriesTable.id, e.id));
  }
  if (opts.gstRate <= 0) return;
  const taxable = roundMoney(opts.billAmt / (1 + opts.gstRate / 100));
  const gstAmount = roundMoney(opts.billAmt - taxable);
  const isLocal = opts.transactionType !== "Interstate";
  const half = roundMoney(gstAmount / 2);
  const d = opts.date ?? new Date().toISOString().slice(0, 10);
  await db.insert(gstEntriesTable).values({
    entryType: "PURCHASE",
    invoiceNo: opts.billNo,
    date: d,
    month: new Date(d).getMonth() + 1 || null,
    customerVendor: opts.vendorName,
    transactionType: isLocal ? "Local" : "Interstate",
    taxableAmount: String(taxable),
    gstRate: String(opts.gstRate),
    cgst: isLocal ? String(half) : "0",
    sgst: isLocal ? String(half) : "0",
    igst: isLocal ? "0" : String(gstAmount),
    totalGst: String(gstAmount),
    invoiceTotal: String(roundMoney(opts.billAmt)),
    remarks: "Auto-synced from Vendor Ledger import",
  });
}

// ─── 1. Spare Parts JSON Import ──────────────────────────────────────────────

router.post("/spare-parts/import-json", requireRole("admin", "production"), async (req, res): Promise<void> => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const mode: "set" | "add" = req.body?.mode === "add" ? "add" : "set";
  if (rows.length === 0) {
    res.status(400).json({ error: "No rows provided" });
    return;
  }

  const actor = await getActorName(req.session?.userId);
  const existing = await db.select().from(sparePartsTable);
  const byName = new Map(existing.map((p) => [key(p.partName), p]));

  let created = 0;
  let updated = 0;
  const warnings: string[] = [];

  for (const r of rows) {
    const partName = str(r.partName);
    if (!partName) {
      warnings.push("Skipped row without Part Name");
      continue;
    }
    const existingRow = byName.get(key(partName));
    const stockVal = optNum(r.inStock);

    if (!existingRow) {
      const [inserted] = await db
        .insert(sparePartsTable)
        .values({
          partName,
          category: str(r.category) || "Other",
          inStock: String(stockVal ?? 0),
          unit: str(r.unit) || "pcs",
          alertAt: String(optNum(r.alertAt) ?? 5),
          supplier: optStr(r.supplier),
          rate: String(optNum(r.rate) ?? 0),
          gstPercent: String(optNum(r.gstPercent) ?? 18),
          remarks: optStr(r.remarks),
        })
        .returning();
      byName.set(key(partName), inserted);
      if ((stockVal ?? 0) !== 0) {
        await db.insert(stockActivityTable).values({
          actionType: "StockIn",
          partId: inserted.id,
          partName: inserted.partName,
          quantity: String(stockVal ?? 0),
          previousStock: "0",
          newStock: String(stockVal ?? 0),
          performedBy: actor,
          remarks: "Excel import (new part)",
        });
      }
      created++;
    } else {
      const prev = Number(existingRow.inStock);
      const nextStock =
        stockVal == null ? prev : mode === "add" ? prev + stockVal : stockVal;
      const updates: Record<string, unknown> = { inStock: String(nextStock) };
      if (str(r.category)) updates.category = str(r.category);
      if (str(r.unit)) updates.unit = str(r.unit);
      if (optNum(r.alertAt) != null) updates.alertAt = String(optNum(r.alertAt));
      if (r.supplier !== undefined && str(r.supplier)) updates.supplier = str(r.supplier);
      if (optNum(r.rate) != null) updates.rate = String(optNum(r.rate));
      if (optNum(r.gstPercent) != null) updates.gstPercent = String(optNum(r.gstPercent));
      if (r.remarks !== undefined && str(r.remarks)) updates.remarks = str(r.remarks);
      const [upd] = await db
        .update(sparePartsTable)
        .set(updates)
        .where(eq(sparePartsTable.id, existingRow.id))
        .returning();
      byName.set(key(partName), upd);
      if (nextStock !== prev) {
        const diff = nextStock - prev;
        await db.insert(stockActivityTable).values({
          actionType: diff >= 0 ? "StockIn" : "StockOut",
          partId: upd.id,
          partName: upd.partName,
          quantity: String(Math.abs(diff)),
          previousStock: String(prev),
          newStock: String(nextStock),
          performedBy: actor,
          remarks: mode === "add" ? "Excel import (added stock)" : "Excel import (set stock)",
        });
      }
      updated++;
    }
  }

  await db.insert(csvImportLogsTable).values({
    rows: created + updated,
    newCount: created,
    updatedCount: updated,
    note: `Excel import (${mode}): ${created} new, ${updated} updated`,
  });

  res.json({ created, updated, skipped: warnings.length, warnings });
});

// ─── 2. To Order Stock Receipt Import ────────────────────────────────────────

router.post("/to-order/import-stock", requireRole("admin", "production"), async (req, res): Promise<void> => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: "No rows provided" });
    return;
  }
  const actor = await getActorName(req.session?.userId);
  const parts = await db.select().from(sparePartsTable);
  const byName = new Map(parts.map((p) => [key(p.partName), p]));

  let updated = 0;
  const warnings: string[] = [];

  for (const r of rows) {
    const partName = str(r.partName);
    const qty = num(r.receivedQty ?? r.toOrderQty, 0);
    if (!partName || partName.toUpperCase() === "GRAND TOTAL") continue;
    if (qty <= 0) {
      warnings.push(`Skipped "${partName}" (qty <= 0)`);
      continue;
    }
    const part = byName.get(key(partName));
    if (!part) {
      warnings.push(`Part not found: "${partName}"`);
      continue;
    }
    const prev = Number(part.inStock);
    const next = prev + qty;
    const [upd] = await db
      .update(sparePartsTable)
      .set({ inStock: String(next) })
      .where(eq(sparePartsTable.id, part.id))
      .returning();
    byName.set(key(partName), upd);
    await db.insert(stockActivityTable).values({
      actionType: "StockIn",
      partId: part.id,
      partName: part.partName,
      quantity: String(qty),
      previousStock: String(prev),
      newStock: String(next),
      performedBy: actor,
      remarks: str(r.orderNo) ? `Received from To Order import (${str(r.orderNo)})` : "Received from To Order import",
    });
    updated++;
  }

  res.json({ created: 0, updated, skipped: warnings.length, warnings });
});

// ─── 3. Machines Export Bundle & Import ──────────────────────────────────────

router.get("/machines/export-bundle", requireRole("admin", "production", "accounts", "sales"), async (_req, res): Promise<void> => {
  const [machines, bom, expenses, parts] = await Promise.all([
    db.select().from(machinesTable).orderBy(machinesTable.createdAt),
    db.select().from(machineBomTable),
    db.select().from(machineExpensesTable),
    db.select().from(sparePartsTable),
  ]);
  const machineNameById = new Map(machines.map((m) => [m.id, m.machineName]));
  const partById = new Map(parts.map((p) => [p.id, p]));

  res.json({
    machines: machines.map((m) => ({
      id: m.id,
      machineName: m.machineName,
      machineType: m.machineType,
      model: m.model,
      description: m.description,
      status: m.status,
      notes: m.notes,
      createdBy: m.createdBy,
      createdAt: m.createdAt.toISOString(),
    })),
    bom: bom.map((b) => {
      const part = partById.get(b.sparePartId);
      const rate = Number(part?.rate ?? 0);
      const gst = Number(part?.gstPercent ?? 0);
      const qty = Number(b.qty);
      return {
        machineId: b.machineId,
        machineName: machineNameById.get(b.machineId) ?? "",
        sparePartId: b.sparePartId,
        partName: part?.partName ?? "",
        qty,
        unit: part?.unit ?? "pcs",
        rate,
        gstPercent: gst,
        lineCost: roundMoney(qty * rate * (1 + gst / 100)),
      };
    }),
    expenses: expenses.map((e) => ({
      id: e.id,
      machineId: e.machineId,
      machineName: machineNameById.get(e.machineId) ?? "",
      name: e.name,
      amount: Number(e.amount),
    })),
  });
});

router.post("/machines/import", requireRole("admin", "production"), async (req, res): Promise<void> => {
  const machineRows: any[] = Array.isArray(req.body?.machines) ? req.body.machines : [];
  const bomRows: any[] = Array.isArray(req.body?.bom) ? req.body.bom : [];
  const expenseRows: any[] = Array.isArray(req.body?.expenses) ? req.body.expenses : [];

  if (machineRows.length === 0 && bomRows.length === 0 && expenseRows.length === 0) {
    res.status(400).json({ error: "No rows provided" });
    return;
  }

  const actor = await getActorName(req.session?.userId);
  const existingMachines = await db.select().from(machinesTable);
  const byName = new Map(existingMachines.map((m) => [key(m.machineName), m]));
  const parts = await db.select().from(sparePartsTable);
  const partByName = new Map(parts.map((p) => [key(p.partName), p]));

  let created = 0;
  let updated = 0;
  const warnings: string[] = [];

  for (const r of machineRows) {
    const machineName = str(r.machineName);
    if (!machineName) {
      warnings.push("Skipped machine row without Machine Name");
      continue;
    }
    const existing = byName.get(key(machineName));
    if (!existing) {
      const [inserted] = await db
        .insert(machinesTable)
        .values({
          machineName,
          machineType: optStr(r.machineType),
          model: optStr(r.model),
          description: optStr(r.description),
          status: str(r.status) || "Active",
          notes: optStr(r.notes),
          createdBy: actor,
        })
        .returning();
      byName.set(key(machineName), inserted);
      created++;
    } else {
      const updates: Record<string, unknown> = {};
      if (r.machineType !== undefined && str(r.machineType)) updates.machineType = str(r.machineType);
      if (r.model !== undefined && str(r.model)) updates.model = str(r.model);
      if (r.description !== undefined && str(r.description)) updates.description = str(r.description);
      if (str(r.status)) updates.status = str(r.status);
      if (r.notes !== undefined && str(r.notes)) updates.notes = str(r.notes);
      if (Object.keys(updates).length > 0) {
        const [upd] = await db
          .update(machinesTable)
          .set(updates)
          .where(eq(machinesTable.id, existing.id))
          .returning();
        byName.set(key(machineName), upd);
      }
      updated++;
    }
  }

  // Group BOM rows by machineName and replace BOM for machines included in BOM sheet
  const bomByMachine = new Map<string, any[]>();
  for (const b of bomRows) {
    const mName = key(b.machineName);
    if (!mName) continue;
    const list = bomByMachine.get(mName) ?? [];
    list.push(b);
    bomByMachine.set(mName, list);
  }
  for (const [mKey, list] of bomByMachine.entries()) {
    const machine = byName.get(mKey);
    if (!machine) {
      warnings.push(`BOM skipped for unknown machine "${list[0]?.machineName}"`);
      continue;
    }
    const validInserts: { machineId: number; sparePartId: number; qty: string }[] = [];
    for (const b of list) {
      const pName = str(b.partName);
      if (!pName) continue;
      const part = partByName.get(key(pName));
      if (!part) {
        warnings.push(`BOM part not found: "${pName}" (machine "${machine.machineName}")`);
        continue;
      }
      validInserts.push({
        machineId: machine.id,
        sparePartId: part.id,
        qty: String(num(b.qty, 1)),
      });
    }
    if (validInserts.length > 0) {
      await db.delete(machineBomTable).where(eq(machineBomTable.machineId, machine.id));
      await db.insert(machineBomTable).values(validInserts);
    }
  }

  // Group expense rows by machineName and replace expenses for those machines
  const expByMachine = new Map<string, any[]>();
  for (const e of expenseRows) {
    const mName = key(e.machineName);
    if (!mName) continue;
    const list = expByMachine.get(mName) ?? [];
    list.push(e);
    expByMachine.set(mName, list);
  }
  for (const [mKey, list] of expByMachine.entries()) {
    const machine = byName.get(mKey);
    if (!machine) {
      warnings.push(`Expense skipped for unknown machine "${list[0]?.machineName}"`);
      continue;
    }
    const validInserts = list
      .filter((e) => str(e.name))
      .map((e) => ({
        machineId: machine.id,
        name: str(e.name),
        amount: String(num(e.amount, 0)),
      }));
    if (validInserts.length > 0) {
      await db.delete(machineExpensesTable).where(eq(machineExpensesTable.machineId, machine.id));
      await db.insert(machineExpensesTable).values(validInserts);
    }
  }

  res.json({ created, updated, skipped: warnings.length, warnings });
});

// ─── 4. Orders Import ────────────────────────────────────────────────────────

router.post("/orders/import", requireRole("admin", "production"), async (req, res): Promise<void> => {
  const orderRows: any[] = Array.isArray(req.body?.orders) ? req.body.orders : [];
  const itemRows: any[] = Array.isArray(req.body?.items) ? req.body.items : [];
  if (orderRows.length === 0) {
    res.status(400).json({ error: "No order rows provided" });
    return;
  }

  const existingOrders = await db.select().from(ordersTable);
  const byOrderNo = new Map<string, typeof ordersTable.$inferSelect>();
  for (const o of existingOrders) {
    if (o.orderNo) byOrderNo.set(key(o.orderNo), o);
  }
  const machines = await db.select().from(machinesTable);
  const machineByName = new Map(machines.map((m) => [key(m.machineName), m]));

  // Group items by orderNo
  const itemsByOrderNo = new Map<string, any[]>();
  for (const it of itemRows) {
    const no = key(it.orderNo);
    if (!no || !str(it.product)) continue;
    const list = itemsByOrderNo.get(no) ?? [];
    list.push(it);
    itemsByOrderNo.set(no, list);
  }

  let created = 0;
  let updated = 0;
  const warnings: string[] = [];

  for (const r of orderRows) {
    const customerName = str(r.customerName);
    if (!customerName) {
      warnings.push("Skipped order row without Customer Name");
      continue;
    }
    const orderNo = optStr(r.orderNo);
    const existing = orderNo ? byOrderNo.get(key(orderNo)) : undefined;

    const payload = {
      priority: optNum(r.priority) != null ? Math.round(num(r.priority)) : null,
      orderNo,
      customerName,
      expectedDeliveryDate: dateStr(r.expectedDeliveryDate),
      orderReceived: bool(r.orderReceived, false) ? "Yes" : "No",
      advanceReceived: bool(r.advanceReceived, false) ? "Yes" : "No",
      status: str(r.status) || "Pending",
      remarks: optStr(r.remarks),
    };

    let orderId: number;
    if (!existing) {
      const [inserted] = await db.insert(ordersTable).values(payload).returning();
      orderId = inserted.id;
      if (orderNo) byOrderNo.set(key(orderNo), inserted);
      created++;
    } else {
      const [upd] = await db
        .update(ordersTable)
        .set(payload)
        .where(eq(ordersTable.id, existing.id))
        .returning();
      orderId = upd.id;
      updated++;
    }

    const linkedItems = orderNo ? itemsByOrderNo.get(key(orderNo)) : undefined;
    const flatItem = !linkedItems && str(r.product) ? [r] : undefined;
    const itemsToSave = linkedItems ?? flatItem;

    if (itemsToSave && itemsToSave.length > 0) {
      await db.delete(orderItemsTable).where(eq(orderItemsTable.orderId, orderId));
      await db.insert(orderItemsTable).values(
        itemsToSave.map((it) => {
          const prod = str(it.product);
          const matchedMachine = machineByName.get(key(prod));
          return {
            orderId,
            product: prod,
            machineId: matchedMachine?.id ?? null,
            qty: String(num(it.qty, 1)),
            cutting: optNum(it.cutting) != null ? String(optNum(it.cutting)) : null,
            fabrication: optNum(it.fabrication) != null ? String(optNum(it.fabrication)) : null,
            painting: optNum(it.painting) != null ? String(optNum(it.painting)) : null,
            assembly: optNum(it.assembly) != null ? String(optNum(it.assembly)) : null,
            delivery: optNum(it.delivery) != null ? String(optNum(it.delivery)) : null,
            remarks: optStr(it.remarks),
          };
        }),
      );
    }
  }

  res.json({ created, updated, skipped: warnings.length, warnings });
});

// ─── 5. Production Import ────────────────────────────────────────────────────

router.post("/production/import", requireRole("admin", "production"), async (req, res): Promise<void> => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: "No rows provided" });
    return;
  }

  const existing = await db.select().from(productionItemsTable);
  const byKey = new Map(existing.map((r) => [`${key(r.orderNo)}::${key(r.product)}`, r]));

  let created = 0;
  let updated = 0;
  const warnings: string[] = [];

  for (const r of rows) {
    const orderNo = str(r.orderNo);
    const product = str(r.product);
    if (!orderNo || !product) {
      warnings.push("Skipped row missing Order No or Product");
      continue;
    }
    const payload = {
      orderNo,
      product,
      qtyToProduce: String(num(r.qtyToProduce, 1)),
      productionStart: dateStr(r.productionStart),
      expectedEnd: dateStr(r.expectedEnd),
      completionPct: String(Math.min(100, Math.max(0, num(r.completionPct, 0)))),
      status: str(r.status) || "NotStarted",
      remarks: optStr(r.remarks),
    };
    const k = `${key(orderNo)}::${key(product)}`;
    const match = byKey.get(k);
    if (!match) {
      const [inserted] = await db.insert(productionItemsTable).values(payload).returning();
      byKey.set(k, inserted);
      created++;
    } else {
      const [upd] = await db
        .update(productionItemsTable)
        .set(payload)
        .where(eq(productionItemsTable.id, match.id))
        .returning();
      byKey.set(k, upd);
      updated++;
    }
  }

  res.json({ created, updated, skipped: warnings.length, warnings });
});

// ─── 6. Dispatch Import ──────────────────────────────────────────────────────

router.post("/dispatch/import", requireRole("admin", "production"), async (req, res): Promise<void> => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: "No rows provided" });
    return;
  }

  const existing = await db.select().from(dispatchItemsTable);
  const byKey = new Map(existing.map((r) => [`${key(r.orderNo)}::${key(r.customerName)}::${key(r.product)}`, r]));

  let created = 0;
  let updated = 0;
  const warnings: string[] = [];

  for (const r of rows) {
    const orderNo = str(r.orderNo);
    const customerName = str(r.customerName);
    const product = str(r.product);
    if (!orderNo || !customerName || !product) {
      warnings.push("Skipped row missing Order No, Customer, or Product");
      continue;
    }
    const payload = {
      orderNo,
      customerName,
      product,
      qtyDispatched: String(num(r.qtyDispatched, 1)),
      dispatchDate: dateStr(r.dispatchDate),
      vehicleTransporter: optStr(r.vehicleTransporter),
      lrDocketNo: optStr(r.lrDocketNo),
      deliveryStatus: str(r.deliveryStatus) || "Pending",
      remarks: optStr(r.remarks),
    };
    const k = `${key(orderNo)}::${key(customerName)}::${key(product)}`;
    const match = byKey.get(k);
    if (!match) {
      const [inserted] = await db.insert(dispatchItemsTable).values(payload).returning();
      byKey.set(k, inserted);
      created++;
    } else {
      const [upd] = await db
        .update(dispatchItemsTable)
        .set(payload)
        .where(eq(dispatchItemsTable.id, match.id))
        .returning();
      byKey.set(k, upd);
      updated++;
    }
  }

  res.json({ created, updated, skipped: warnings.length, warnings });
});

// ─── 7. Customer Payments Import ─────────────────────────────────────────────

router.post("/customer-payments/import", requireRole("admin", "accounts"), async (req, res): Promise<void> => {
  const invoiceRows: any[] = Array.isArray(req.body?.invoices) ? req.body.invoices : [];
  const itemRows: any[] = Array.isArray(req.body?.items) ? req.body.items : [];
  if (invoiceRows.length === 0) {
    res.status(400).json({ error: "No invoice rows provided" });
    return;
  }

  const existing = await db.select().from(customerPaymentsTable);
  const byInv = new Map(existing.map((r) => [key(r.invoiceNo), r]));

  const itemsByInv = new Map<string, any[]>();
  for (const it of itemRows) {
    const no = key(it.invoiceNo);
    if (!no || !str(it.item)) continue;
    const list = itemsByInv.get(no) ?? [];
    list.push(it);
    itemsByInv.set(no, list);
  }

  let created = 0;
  let updated = 0;
  const warnings: string[] = [];

  for (const r of invoiceRows) {
    const invoiceNo = str(r.invoiceNo);
    const customerName = str(r.customerName);
    if (!invoiceNo || !customerName) {
      warnings.push("Skipped invoice row missing Invoice No or Customer Name");
      continue;
    }

    const lineItems = itemsByInv.get(key(invoiceNo)) ?? [];
    let subTotal = num(r.subTotal, 0);
    let gstTotal = num(r.gstTotal, 0);
    let totalAmount = num(r.totalAmount, subTotal + gstTotal);

    const computedLines = lineItems.map((it) => {
      const qty = num(it.qty, 1);
      const unitRate = num(it.unitRate, 0);
      const price = roundMoney(qty * unitRate);
      const gstRate = num(it.gstRate, 18);
      const gstAmount = roundMoney(price * (gstRate / 100));
      const total = roundMoney(price + gstAmount);
      return { item: str(it.item), qty, unitRate, price, gstRate, gstAmount, total };
    });

    if (computedLines.length > 0) {
      subTotal = roundMoney(computedLines.reduce((s, l) => s + l.price, 0));
      gstTotal = roundMoney(computedLines.reduce((s, l) => s + l.gstAmount, 0));
      totalAmount = roundMoney(subTotal + gstTotal);
    } else if (totalAmount === 0 && (subTotal > 0 || gstTotal > 0)) {
      totalAmount = roundMoney(subTotal + gstTotal);
    }

    const amtReceived = num(r.amtReceived, 0);
    const balanceDue = roundMoney(totalAmount - amtReceived);
    const status =
      str(r.paymentStatus) ||
      (balanceDue <= 0 && totalAmount > 0 ? "Paid" : amtReceived > 0 ? "Partial" : "Pending");
    const invDate = dateStr(r.invoiceDate);

    const payload = {
      invoiceNo,
      customerName,
      gstNumber: optStr(r.gstNumber),
      invoiceDate: invDate,
      dueDate: dateStr(r.dueDate),
      subTotal: String(subTotal),
      gstTotal: String(gstTotal),
      totalAmount: String(totalAmount),
      amtReceived: String(amtReceived),
      balanceDue: String(balanceDue),
      paymentStatus: status,
      remarks: optStr(r.remarks),
    };

    const match = byInv.get(key(invoiceNo));
    let invoiceId: number;
    if (!match) {
      const [inserted] = await db.insert(customerPaymentsTable).values(payload).returning();
      invoiceId = inserted.id;
      byInv.set(key(invoiceNo), inserted);
      created++;
    } else {
      const [upd] = await db
        .update(customerPaymentsTable)
        .set(payload)
        .where(eq(customerPaymentsTable.id, match.id))
        .returning();
      invoiceId = upd.id;
      updated++;
    }

    if (computedLines.length > 0) {
      await db.delete(invoiceItemsTable).where(eq(invoiceItemsTable.invoiceId, invoiceId));
      await db.insert(invoiceItemsTable).values(
        computedLines.map((l) => ({
          invoiceId,
          item: l.item,
          qty: String(l.qty),
          unitRate: String(l.unitRate),
          price: String(l.price),
          gstRate: String(l.gstRate),
          gstAmount: String(l.gstAmount),
          total: String(l.total),
        })),
      );
    }

    if (gstTotal > 0) {
      await upsertSalesGst({ invoiceNo, customerName, invoiceDate: invDate, subTotal, gstTotal, totalAmount });
    }
  }

  res.json({ created, updated, skipped: warnings.length, warnings });
});

// ─── 8. Expenses Import ──────────────────────────────────────────────────────

router.post("/expenses/import", requireRole("admin", "accounts"), async (req, res): Promise<void> => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: "No rows provided" });
    return;
  }

  let created = 0;
  const warnings: string[] = [];

  for (const r of rows) {
    const d = dateStr(r.date) ?? new Date().toISOString().slice(0, 10);
    const category = str(r.category);
    const amount = optNum(r.amount);
    if (!category || amount == null) {
      warnings.push("Skipped expense row missing Category or Amount");
      continue;
    }
    await db.insert(expensesTable).values({
      date: d,
      category,
      company: optStr(r.company),
      invNo: optStr(r.invNo),
      description: optStr(r.description),
      amount: String(amount),
      paidBy: optStr(r.paidBy),
      remarks: optStr(r.remarks),
    });
    created++;
  }

  res.json({ created, updated: 0, skipped: warnings.length, warnings });
});

// ─── 9. Vendor Ledger Import ─────────────────────────────────────────────────

router.post("/vendor-ledger/import", requireRole("admin", "accounts"), async (req, res): Promise<void> => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: "No rows provided" });
    return;
  }

  const existing = await db.select().from(vendorLedgerTable);
  const byBill = new Map<string, typeof vendorLedgerTable.$inferSelect>();
  for (const e of existing) {
    if (e.billNo) byBill.set(`${key(e.vendorName)}::${key(e.billNo)}`, e);
  }

  let created = 0;
  let updated = 0;
  const warnings: string[] = [];

  for (const r of rows) {
    const vendorName = str(r.vendorName);
    const billAmt = optNum(r.billAmt);
    if (!vendorName || billAmt == null) {
      warnings.push("Skipped vendor row missing Vendor Name or Bill Amt");
      continue;
    }
    const billNo = optStr(r.billNo);
    const amtPaid = num(r.amtPaid, 0);
    const balanceDue = roundMoney(optNum(r.balanceDue) ?? billAmt - amtPaid);
    const gstRate = num(r.gstRate, 0);
    const gstAmount =
      optNum(r.gstAmount) ??
      (gstRate > 0 ? roundMoney(billAmt - billAmt / (1 + gstRate / 100)) : null);
    const txType = str(r.transactionType) || "Local";
    const d = dateStr(r.date);
    const paymentStatus =
      str(r.paymentStatus) ||
      (balanceDue <= 0 && billAmt > 0 ? "Paid" : amtPaid > 0 ? "Partial" : "Pending");

    const payload = {
      date: d,
      vendorName,
      gstNumber: optStr(r.gstNumber),
      billNo,
      itemPurchased: optStr(r.itemPurchased),
      qty: optNum(r.qty) != null ? String(optNum(r.qty)) : null,
      unit: optStr(r.unit),
      rate: optNum(r.rate) != null ? String(optNum(r.rate)) : null,
      billAmt: String(billAmt),
      amtPaid: String(amtPaid),
      balanceDue: String(balanceDue),
      dueDate: dateStr(r.dueDate),
      daysOverdue: optNum(r.daysOverdue) != null ? Math.round(num(r.daysOverdue)) : null,
      paymentStatus,
      gstRate: gstRate > 0 ? String(gstRate) : null,
      gstAmount: gstAmount != null ? String(gstAmount) : null,
      transactionType: txType,
      remarks: optStr(r.remarks),
    };

    const k = billNo ? `${key(vendorName)}::${key(billNo)}` : "";
    const match = k ? byBill.get(k) : undefined;
    if (!match) {
      const [inserted] = await db.insert(vendorLedgerTable).values(payload).returning();
      if (k) byBill.set(k, inserted);
      created++;
    } else {
      const [upd] = await db
        .update(vendorLedgerTable)
        .set(payload)
        .where(eq(vendorLedgerTable.id, match.id))
        .returning();
      byBill.set(k, upd);
      updated++;
    }

    if (gstRate > 0 && billNo) {
      await upsertPurchaseGst({ billNo, vendorName, date: d, billAmt, gstRate, transactionType: txType });
    }
  }

  res.json({ created, updated, skipped: warnings.length, warnings });
});

// ─── 10. GST Entries Import ──────────────────────────────────────────────────

router.post("/gst-entries/import", requireRole("admin", "accounts"), async (req, res): Promise<void> => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const defaultEntryType: "SALES" | "PURCHASE" = req.body?.defaultEntryType === "PURCHASE" ? "PURCHASE" : "SALES";
  if (rows.length === 0) {
    res.status(400).json({ error: "No rows provided" });
    return;
  }

  const existing = await db.select().from(gstEntriesTable);
  const byKey = new Map(existing.map((r) => [`${key(r.entryType)}::${key(r.invoiceNo)}`, r]));

  let created = 0;
  let updated = 0;
  const warnings: string[] = [];

  for (const r of rows) {
    const rawDate = str(r.date);
    if (rawDate.toUpperCase() === "TOTAL") continue;
    const invoiceNo = str(r.invoiceNo);
    const customerVendor = str(r.customerVendor);
    if (!invoiceNo || !customerVendor) {
      warnings.push("Skipped GST row missing Invoice No or Party");
      continue;
    }
    const rawType = str(r.entryType).toUpperCase();
    const entryType: "SALES" | "PURCHASE" =
      rawType.includes("PURCH") || rawType.includes("GSTR-2")
        ? "PURCHASE"
        : rawType.includes("SALE") || rawType.includes("GSTR-1")
        ? "SALES"
        : defaultEntryType;

    const txType = str(r.transactionType) || "Local";
    const isLocal = txType.toLowerCase() !== "interstate";
    const taxable = num(r.taxableAmount, 0);
    const gstRate = num(r.gstRate, 0);
    let cgst = num(r.cgst, 0);
    let sgst = num(r.sgst, 0);
    let igst = num(r.igst, 0);
    let totalGst = optNum(r.totalGst) ?? roundMoney(cgst + sgst + igst);
    if (totalGst === 0 && taxable > 0 && gstRate > 0) {
      totalGst = roundMoney(taxable * (gstRate / 100));
      if (isLocal) {
        cgst = roundMoney(totalGst / 2);
        sgst = roundMoney(totalGst - cgst);
      } else {
        igst = totalGst;
      }
    }
    const invoiceTotal = optNum(r.invoiceTotal) ?? roundMoney(taxable + totalGst);
    const d = dateStr(r.date);
    const month = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? Number(d.slice(5, 7)) : optNum(r.month);

    const payload = {
      entryType,
      invoiceNo,
      date: d,
      month: month != null ? Math.round(month) : null,
      customerVendor,
      transactionType: isLocal ? "Local" : "Interstate",
      taxableAmount: String(taxable),
      gstRate: String(gstRate || effectiveGstRate(taxable, totalGst)),
      cgst: String(cgst),
      sgst: String(sgst),
      igst: String(igst),
      totalGst: String(totalGst),
      invoiceTotal: String(invoiceTotal),
      remarks: optStr(r.remarks),
    };

    const k = `${key(entryType)}::${key(invoiceNo)}`;
    const match = byKey.get(k);
    if (!match) {
      const [inserted] = await db.insert(gstEntriesTable).values(payload).returning();
      byKey.set(k, inserted);
      created++;
    } else {
      const [upd] = await db
        .update(gstEntriesTable)
        .set(payload)
        .where(eq(gstEntriesTable.id, match.id))
        .returning();
      byKey.set(k, upd);
      updated++;
    }
  }

  res.json({ created, updated, skipped: warnings.length, warnings });
});

// ─── 11. CRM Export Bundle & Import ──────────────────────────────────────────

router.get("/crm/export-bundle", requireRole("admin", "production", "accounts", "sales"), async (_req, res): Promise<void> => {
  const [customers, comms] = await Promise.all([
    db.select().from(crmCustomersTable).orderBy(desc(crmCustomersTable.updatedAt)),
    db.select().from(crmCommunicationsTable).orderBy(desc(crmCommunicationsTable.date)),
  ]);
  const companyById = new Map(customers.map((c) => [c.id, c.companyName]));

  res.json({
    customers: customers.map((c) => ({
      id: c.id,
      companyName: c.companyName,
      contact1Name: c.contact1Name,
      contact1Phone: c.contact1Phone,
      contact2Name: c.contact2Name,
      contact2Phone: c.contact2Phone,
      location: c.location,
      address: c.address,
      requirements: c.requirements,
      status: c.status,
      followUpDate: c.followUpDate,
      noFollowUp: c.noFollowUp,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })),
    communications: comms.map((cm) => ({
      id: cm.id,
      customerId: cm.customerId,
      companyName: companyById.get(cm.customerId) ?? "",
      date: cm.date,
      notes: cm.notes,
      createdAt: cm.createdAt.toISOString(),
    })),
  });
});

router.post("/crm/import", requireRole("admin", "sales"), async (req, res): Promise<void> => {
  const customerRows: any[] = Array.isArray(req.body?.customers) ? req.body.customers : [];
  const commRows: any[] = Array.isArray(req.body?.communications) ? req.body.communications : [];
  if (customerRows.length === 0 && commRows.length === 0) {
    res.status(400).json({ error: "No CRM rows provided" });
    return;
  }

  const validStatuses = new Set(["Hot", "Warm", "Current", "Cold", "Lost"]);
  const existing = await db.select().from(crmCustomersTable);
  const byName = new Map(existing.map((c) => [key(c.companyName), c]));

  let created = 0;
  let updated = 0;
  const warnings: string[] = [];

  for (const r of customerRows) {
    const companyName = str(r.companyName);
    if (!companyName) {
      warnings.push("Skipped customer row without Company Name");
      continue;
    }
    const rawStatus = str(r.status);
    const matchedStatus = [...validStatuses].find((s) => s.toLowerCase() === rawStatus.toLowerCase()) ?? "Cold";
    const noFollowUp = bool(r.noFollowUp, false);
    const payload = {
      companyName,
      contact1Name: optStr(r.contact1Name),
      contact1Phone: optStr(r.contact1Phone),
      contact2Name: optStr(r.contact2Name),
      contact2Phone: optStr(r.contact2Phone),
      location: optStr(r.location),
      address: optStr(r.address),
      requirements: optStr(r.requirements),
      status: matchedStatus,
      followUpDate: noFollowUp ? null : dateStr(r.followUpDate),
      noFollowUp,
      updatedAt: new Date(),
    };

    const match = byName.get(key(companyName));
    if (!match) {
      const [inserted] = await db.insert(crmCustomersTable).values(payload).returning();
      byName.set(key(companyName), inserted);
      created++;
    } else {
      const [upd] = await db
        .update(crmCustomersTable)
        .set(payload)
        .where(eq(crmCustomersTable.id, match.id))
        .returning();
      byName.set(key(companyName), upd);
      updated++;
    }
  }

  if (commRows.length > 0) {
    const existingComms = await db.select().from(crmCommunicationsTable);
    const commKeys = new Set(existingComms.map((c) => `${c.customerId}::${c.date}::${key(c.notes)}`));
    for (const cm of commRows) {
      const company = str(cm.companyName);
      const customer = byName.get(key(company));
      const d = dateStr(cm.date) ?? new Date().toISOString().slice(0, 10);
      const notes = str(cm.notes);
      if (!customer || !notes) {
        if (!customer && company) warnings.push(`Communication skipped for unknown company "${company}"`);
        continue;
      }
      const ck = `${customer.id}::${d}::${key(notes)}`;
      if (commKeys.has(ck)) continue;
      await db.insert(crmCommunicationsTable).values({ customerId: customer.id, date: d, notes });
      commKeys.add(ck);
    }
  }

  res.json({ created, updated, skipped: warnings.length, warnings });
});

// ─── 12. HR Export Bundle & Import ───────────────────────────────────────────

router.get("/hr/export-bundle", requireAdmin, async (req, res): Promise<void> => {
  const month = monthStr(req.query.month) ?? currentMonthIST();
  const monthStart = getMonthStart(month);
  const calendarDays = getCalendarDays(month);

  const [employees, increments, payrollRows, payments] = await Promise.all([
    db.select().from(hrEmployeesTable).orderBy(hrEmployeesTable.id),
    db.select().from(hrSalaryIncrementsTable).orderBy(hrSalaryIncrementsTable.effectiveDate),
    db.select().from(hrPayrollTable).where(eq(hrPayrollTable.month, monthStart)),
    db.select().from(hrSalaryPaymentsTable).orderBy(hrSalaryPaymentsTable.paymentDate),
  ]);

  const empById = new Map(employees.map((e) => [e.id, e]));
  const payrollByEmp = new Map(payrollRows.map((p) => [p.employeeId, p]));
  const incrementsByEmp = new Map<number, typeof increments>();
  for (const inc of increments) {
    const list = incrementsByEmp.get(inc.employeeId) ?? [];
    list.push(inc);
    incrementsByEmp.set(inc.employeeId, list);
  }

  const payrollComputed = employees.map((emp) => {
    const rec = payrollByEmp.get(emp.id);
    const empIncrements = (incrementsByEmp.get(emp.id) ?? []).map((i) => ({
      effectiveDate: i.effectiveDate,
      monthlySalary: Number(i.monthlySalary),
    }));
    const empDates = {
      dateOfJoining: emp.dateOfJoining,
      lastWorkingDay: emp.lastWorkingDay,
    };
    const empPayments = getPayrollPaymentsForEmployeeMonth(
      payments,
      emp.id,
      month,
    );
    const employment = calculateEmploymentPay(
      Number(emp.monthlySalary),
      empIncrements,
      empDates,
      month,
    );
    const monthlySalary = getPayrollSalaryRate(
      rec?.monthlySalarySnapshot,
      Number(emp.monthlySalary),
      empIncrements,
      empDates,
      month,
    );
    const proratedSalary = getPayrollProratedSalary(
      rec?.proratedSalarySnapshot,
      employment.proratedSalary,
    );
    const absentDays = rec?.absentDays ?? 0;
    const overtimeHours = Number(rec?.overtimeHours ?? 0);
    const otherExpenses = Number(rec?.otherExpenses ?? 0);
    const employmentDays = getEmploymentDays(empDates, month);
    const totals = calculatePayrollTotals({
      monthlySalary,
      proratedSalary,
      absentDays,
      employmentDays,
      overtimeHours,
      otherExpenses,
    });
    const payTotals = calculatePayrollPaymentTotals(totals.totalPayable, empPayments);
    const status =
      totals.totalPayable <= 0
        ? "No Pay"
        : payTotals.balanceDue <= 0
        ? "Paid"
        : payTotals.paidTotal > 0
        ? "Partial"
        : "Unpaid";

    return {
      month,
      employeeId: emp.id,
      employeeName: emp.name,
      monthlySalary,
      employmentDays,
      calendarDays,
      proratedSalary: roundMoney(proratedSalary),
      absentDays,
      absentDeduction: totals.absenceDeduction,
      overtimeHours,
      overtimePay: totals.overtimePay,
      otherExpenses,
      totalPayable: totals.totalPayable,
      paidTotal: payTotals.paidTotal,
      balanceDue: payTotals.balanceDue,
      status,
    };
  });

  res.json({
    month,
    employees: employees.map((e) => ({
      id: e.id,
      name: e.name,
      phone: e.phone,
      monthlySalary: Number(e.monthlySalary),
      dateOfJoining: e.dateOfJoining,
      lastWorkingDay: e.lastWorkingDay,
      isActive: e.isActive,
    })),
    increments: increments.map((i) => ({
      id: i.id,
      employeeId: i.employeeId,
      employeeName: empById.get(i.employeeId)?.name ?? "",
      effectiveDate: i.effectiveDate,
      monthlySalary: Number(i.monthlySalary),
      note: i.note,
    })),
    payroll: payrollComputed,
    payments: payments.map((p) => ({
      id: p.id,
      employeeId: p.employeeId,
      employeeName: empById.get(p.employeeId)?.name ?? "",
      month: p.month.slice(0, 7),
      paymentDate: p.paymentDate,
      amount: Number(p.amount),
      paymentType: p.paymentType,
      note: p.note,
    })),
  });
});

router.post("/hr/import", requireAdmin, async (req, res): Promise<void> => {
  const employeeRows: any[] = Array.isArray(req.body?.employees) ? req.body.employees : [];
  const incrementRows: any[] = Array.isArray(req.body?.increments) ? req.body.increments : [];
  const payrollRows: any[] = Array.isArray(req.body?.payroll) ? req.body.payroll : [];
  const paymentRows: any[] = Array.isArray(req.body?.payments) ? req.body.payments : [];

  if (
    employeeRows.length === 0 &&
    incrementRows.length === 0 &&
    payrollRows.length === 0 &&
    paymentRows.length === 0
  ) {
    res.status(400).json({ error: "No HR rows provided" });
    return;
  }

  const existingEmps = await db.select().from(hrEmployeesTable);
  const empByName = new Map(existingEmps.map((e) => [key(e.name), e]));

  let created = 0;
  let updated = 0;
  const warnings: string[] = [];

  for (const r of employeeRows) {
    const name = str(r.name);
    const salary = optNum(r.monthlySalary);
    if (!name || salary == null || salary <= 0) {
      warnings.push("Skipped employee row missing Name or valid Monthly Salary");
      continue;
    }
    const payload = {
      name,
      phone: optStr(r.phone),
      monthlySalary: String(roundMoney(salary)),
      dateOfJoining: dateStr(r.dateOfJoining),
      lastWorkingDay: dateStr(r.lastWorkingDay),
      isActive: bool(r.isActive, true),
      updatedAt: new Date(),
    };
    const match = empByName.get(key(name));
    if (!match) {
      const [inserted] = await db.insert(hrEmployeesTable).values(payload).returning();
      empByName.set(key(name), inserted);
      created++;
    } else {
      const [upd] = await db
        .update(hrEmployeesTable)
        .set(payload)
        .where(eq(hrEmployeesTable.id, match.id))
        .returning();
      empByName.set(key(name), upd);
      updated++;
    }
  }

  // Increments
  for (const r of incrementRows) {
    const emp = empByName.get(key(r.employeeName));
    const effectiveDate = dateStr(r.effectiveDate);
    const salary = optNum(r.monthlySalary);
    if (!emp || !effectiveDate || salary == null || salary <= 0) {
      warnings.push(`Skipped increment row for "${str(r.employeeName)}"`);
      continue;
    }
    const [existingInc] = await db
      .select()
      .from(hrSalaryIncrementsTable)
      .where(
        and(
          eq(hrSalaryIncrementsTable.employeeId, emp.id),
          eq(hrSalaryIncrementsTable.effectiveDate, effectiveDate),
        ),
      );
    if (!existingInc) {
      await db.insert(hrSalaryIncrementsTable).values({
        employeeId: emp.id,
        effectiveDate,
        monthlySalary: String(roundMoney(salary)),
        note: optStr(r.note),
      });
      created++;
    } else {
      await db
        .update(hrSalaryIncrementsTable)
        .set({ monthlySalary: String(roundMoney(salary)), note: optStr(r.note) })
        .where(eq(hrSalaryIncrementsTable.id, existingInc.id));
      updated++;
    }
  }

  // Payroll monthly attendance
  for (const r of payrollRows) {
    const emp = empByName.get(key(r.employeeName));
    const m = monthStr(r.month);
    if (!emp || !m) {
      warnings.push(`Skipped payroll row for "${str(r.employeeName)}"`);
      continue;
    }
    const mStart = getMonthStart(m);
    const absentDays = Math.max(0, Math.round(num(r.absentDays, 0)));
    const overtimeHours = Math.max(0, roundMoney(num(r.overtimeHours, 0)));
    const otherExpenses = Math.max(0, roundMoney(num(r.otherExpenses, 0)));
    const [existingPr] = await db
      .select()
      .from(hrPayrollTable)
      .where(and(eq(hrPayrollTable.employeeId, emp.id), eq(hrPayrollTable.month, mStart)));
    if (!existingPr) {
      await db.insert(hrPayrollTable).values({
        employeeId: emp.id,
        month: mStart,
        monthlySalarySnapshot: optNum(r.monthlySalary) != null ? String(roundMoney(num(r.monthlySalary))) : null,
        proratedSalarySnapshot: optNum(r.proratedSalary) != null ? String(roundMoney(num(r.proratedSalary))) : null,
        absentDays,
        overtimeHours: String(overtimeHours),
        otherExpenses: String(otherExpenses),
      });
      created++;
    } else {
      await db
        .update(hrPayrollTable)
        .set({
          absentDays,
          overtimeHours: String(overtimeHours),
          otherExpenses: String(otherExpenses),
          updatedAt: new Date(),
        })
        .where(eq(hrPayrollTable.id, existingPr.id));
      updated++;
    }
  }

  // Payments
  if (paymentRows.length > 0) {
    const existingPayments = await db.select().from(hrSalaryPaymentsTable);
    const existingKeys = new Set(
      existingPayments.map((p) => `${p.employeeId}::${p.paymentDate}::${Number(p.amount)}::${key(p.paymentType)}::${key(p.note)}`),
    );
    const validTypes = new Set(["advance", "partial", "salary"]);
    for (const r of paymentRows) {
      const emp = empByName.get(key(r.employeeName));
      const paymentDate = dateStr(r.paymentDate);
      const amount = optNum(r.amount);
      if (!emp || !paymentDate || amount == null || amount <= 0) {
        warnings.push(`Skipped payment row for "${str(r.employeeName)}"`);
        continue;
      }
      const m = monthStr(r.month) ?? paymentDate.slice(0, 7);
      const rawType = key(r.paymentType);
      const paymentType = validTypes.has(rawType) ? rawType : "salary";
      const note = optStr(r.note);
      const pk = `${emp.id}::${paymentDate}::${roundMoney(amount)}::${paymentType}::${key(note)}`;
      if (existingKeys.has(pk)) continue;
      await db.insert(hrSalaryPaymentsTable).values({
        employeeId: emp.id,
        month: getMonthStart(m),
        paymentDate,
        amount: String(roundMoney(amount)),
        paymentType,
        note,
      });
      existingKeys.add(pk);
      created++;
    }
  }

  res.json({ created, updated, skipped: warnings.length, warnings });
});

// ─── 13. Stock Activity Import ───────────────────────────────────────────────

router.post("/stock-activity/import", requireRole("admin", "production"), async (req, res): Promise<void> => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: "No rows provided" });
    return;
  }
  const actor = await getActorName(req.session?.userId);
  const parts = await db.select().from(sparePartsTable);
  const partByName = new Map(parts.map((p) => [key(p.partName), p]));

  let created = 0;
  const warnings: string[] = [];

  for (const r of rows) {
    const partName = str(r.partName);
    if (!partName) {
      warnings.push("Skipped stock activity row without Part Name");
      continue;
    }
    const matched = partByName.get(key(partName));
    await db.insert(stockActivityTable).values({
      actionType: str(r.actionType) || "Adjustment",
      partId: matched?.id ?? null,
      partName,
      quantity: String(num(r.quantity, 0)),
      previousStock: String(num(r.previousStock, 0)),
      newStock: String(num(r.newStock, 0)),
      performedBy: optStr(r.performedBy) ?? actor,
      remarks: optStr(r.remarks),
    });
    created++;
  }

  res.json({ created, updated: 0, skipped: warnings.length, warnings });
});

// ─── 14. Users & Role Permissions Import ─────────────────────────────────────

router.post("/users/import", requireAdmin, async (req, res): Promise<void> => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: "No user rows provided" });
    return;
  }
  const validRoles = new Set(["admin", "accounts", "production", "sales"]);
  const existing = await db.select().from(usersTable);
  const byUsername = new Map(existing.map((u) => [key(u.username), u]));

  let created = 0;
  let updated = 0;
  const warnings: string[] = [];

  for (const r of rows) {
    const username = str(r.username);
    const name = str(r.name);
    const role = key(r.role) || "sales";
    if (!username || !name) {
      warnings.push("Skipped user row missing Username or Name");
      continue;
    }
    if (!validRoles.has(role)) {
      warnings.push(`Invalid role "${role}" for user "${username}"`);
      continue;
    }
    const match = byUsername.get(key(username));
    const password = str(r.password);
    if (!match) {
      if (!password) {
        warnings.push(`Skipped new user "${username}" — Password column required for new accounts`);
        continue;
      }
      const passwordHash = await bcrypt.hash(password, 10);
      const [inserted] = await db
        .insert(usersTable)
        .values({ username, passwordHash, name, role })
        .returning();
      byUsername.set(key(username), inserted);
      created++;
    } else {
      const updates: Record<string, unknown> = { name, role };
      if (password) updates.passwordHash = await bcrypt.hash(password, 10);
      const [upd] = await db
        .update(usersTable)
        .set(updates)
        .where(eq(usersTable.id, match.id))
        .returning();
      byUsername.set(key(username), upd);
      updated++;
    }
  }

  res.json({ created, updated, skipped: warnings.length, warnings });
});

router.post("/role-permissions/import", requireAdmin, async (req, res): Promise<void> => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: "No permission rows provided" });
    return;
  }
  const validRoles = new Set(["admin", "accounts", "production", "sales"]);
  const entries: { role: string; moduleId: string }[] = [];
  const seen = new Set<string>();

  for (const r of rows) {
    const role = key(r.role);
    const moduleId = key(r.moduleId);
    if (!validRoles.has(role) || !moduleId) continue;
    const allowed = r.allowed === undefined ? true : bool(r.allowed, true);
    if (!allowed) continue;
    const k = `${role}::${moduleId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    entries.push({ role, moduleId });
  }

  // Always preserve admin access to Admin Panel
  if (!seen.has("admin::admin")) {
    entries.push({ role: "admin", moduleId: "admin" });
  }

  await db.delete(rolePermissionsTable);
  await db.insert(rolePermissionsTable).values(entries);
  res.json({ created: entries.length, updated: 0, skipped: 0, warnings: [] });
});

export default router;
