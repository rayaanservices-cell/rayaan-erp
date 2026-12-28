import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, gstEntriesTable } from "@workspace/db";
import { requireRole, parseId } from "../middlewares/auth";

const router: IRouter = Router();
const canAccess = requireRole("admin", "accounts");

function serialize(r: typeof gstEntriesTable.$inferSelect) {
  return {
    id: r.id,
    entryType: r.entryType,
    invoiceNo: r.invoiceNo,
    date: r.date,
    month: r.month,
    customerVendor: r.customerVendor,
    transactionType: r.transactionType,
    taxableAmount: Number(r.taxableAmount),
    gstRate: Number(r.gstRate),
    cgst: Number(r.cgst),
    sgst: Number(r.sgst),
    igst: Number(r.igst),
    totalGst: Number(r.totalGst),
    invoiceTotal: Number(r.invoiceTotal),
    remarks: r.remarks,
    createdAt: r.createdAt.toISOString(),
  };
}

const ALLOWED = new Set(["entryType","invoiceNo","date","month","customerVendor","transactionType","taxableAmount","gstRate","cgst","sgst","igst","totalGst","invoiceTotal","remarks"]);
const NUMERIC = new Set(["taxableAmount","gstRate","cgst","sgst","igst","totalGst","invoiceTotal"]);

router.get("/gst-entries", canAccess, async (req, res): Promise<void> => {
  const { type, month } = req.query;
  const rows = await db.select().from(gstEntriesTable).orderBy(gstEntriesTable.createdAt);
  let filtered = rows;
  if (type && typeof type === "string") {
    filtered = filtered.filter(r => r.entryType === type);
  }
  if (month && typeof month === "string") {
    const m = parseInt(month, 10);
    if (Number.isFinite(m)) filtered = filtered.filter(r => r.month === m);
  }
  res.json(filtered.map(serialize));
});

router.post("/gst-entries", canAccess, async (req, res): Promise<void> => {
  const { entryType, invoiceNo, date, month, customerVendor, transactionType, taxableAmount, gstRate, cgst, sgst, igst, totalGst, invoiceTotal, remarks } = req.body;
  if (!entryType || !invoiceNo || !customerVendor || taxableAmount == null || gstRate == null) {
    res.status(400).json({ error: "Required fields missing" });
    return;
  }
  const [row] = await db.insert(gstEntriesTable).values({
    entryType,
    invoiceNo,
    date: date ?? null,
    month: month ?? null,
    customerVendor,
    transactionType: transactionType ?? "Local",
    taxableAmount: String(taxableAmount),
    gstRate: String(gstRate),
    cgst: String(cgst ?? 0),
    sgst: String(sgst ?? 0),
    igst: String(igst ?? 0),
    totalGst: String(totalGst ?? 0),
    invoiceTotal: String(invoiceTotal ?? 0),
    remarks: remarks ?? null,
  }).returning();
  res.status(201).json(serialize(row));
});

router.patch("/gst-entries/:id", canAccess, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.body)) {
    if (!ALLOWED.has(k)) continue;
    updates[k] = NUMERIC.has(k) && v != null ? String(v) : v;
  }
  const [row] = await db.update(gstEntriesTable).set(updates).where(eq(gstEntriesTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(serialize(row));
});

router.delete("/gst-entries/:id", canAccess, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(gstEntriesTable).where(eq(gstEntriesTable.id, id));
  res.sendStatus(204);
});

export default router;
