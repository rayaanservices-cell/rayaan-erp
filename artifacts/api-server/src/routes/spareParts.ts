import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { db, sparePartsTable, stockActivityTable } from "@workspace/db";
import { requireRole, parseId } from "../middlewares/auth";

const router: IRouter = Router();
const canRead  = requireRole("admin", "production", "accounts");
const canWrite = requireRole("admin", "production");

function computeStatus(inStock: number, alertAt: number): string {
  if (inStock <= 0) return "Out";
  if (inStock <= alertAt) return "Low";
  return "OK";
}

function serialize(r: typeof sparePartsTable.$inferSelect) {
  const inStock = Number(r.inStock);
  const alertAt = Number(r.alertAt);
  const rate = Number(r.rate ?? 0);
  const gstPercent = Number(r.gstPercent ?? 18);
  const totalPerUnit = rate * (1 + gstPercent / 100);
  return {
    id: r.id,
    partName: r.partName,
    category: r.category,
    inStock,
    unit: r.unit,
    alertAt,
    supplier: r.supplier ?? null,
    rate,
    gstPercent,
    totalPerUnit: Math.round(totalPerUnit * 100) / 100,
    status: computeStatus(inStock, alertAt),
    remarks: r.remarks,
    createdAt: r.createdAt.toISOString(),
  };
}

const ALLOWED = new Set(["partName","category","inStock","unit","alertAt","supplier","rate","gstPercent","remarks"]);

router.get("/spare-parts", canRead, async (_req, res): Promise<void> => {
  const rows = await db.select().from(sparePartsTable).orderBy(sparePartsTable.partName);
  res.json(rows.map(serialize));
});

router.post("/spare-parts", canWrite, async (req, res): Promise<void> => {
  const { partName, category, inStock, unit, alertAt, supplier, remarks } = req.body;
  if (!partName || !category) {
    res.status(400).json({ error: "partName and category required" }); return;
  }
  const stockNum = Number(inStock ?? 0);
  const alertNum = Number(alertAt ?? 5);
  if (isNaN(stockNum) || stockNum < 0) { res.status(400).json({ error: "inStock must be a non-negative number" }); return; }
  if (isNaN(alertNum) || alertNum < 0) { res.status(400).json({ error: "alertAt must be a non-negative number" }); return; }
  const rateNum = Number(req.body.rate ?? 0);
  const gstNum  = Number(req.body.gstPercent ?? 18);
  const [row] = await db.insert(sparePartsTable).values({
    partName, category,
    inStock: String(stockNum),
    unit: unit ?? "pcs",
    alertAt: String(alertNum),
    supplier: supplier ?? null,
    rate: String(isNaN(rateNum) ? 0 : rateNum),
    gstPercent: String(isNaN(gstNum) ? 18 : gstNum),
    remarks: remarks ?? null,
  }).returning();

  // log activity
  await db.insert(stockActivityTable).values({
    actionType: "StockIn",
    partId: row.id,
    partName: row.partName,
    quantity: String(inStock ?? 0),
    previousStock: "0",
    newStock: String(inStock ?? 0),
    performedBy: (req.session as any)?.user?.name ?? null,
    remarks: "Initial stock entry",
  });

  res.status(201).json(serialize(row));
});

router.patch("/spare-parts/:id", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }

  const existing = await db.select().from(sparePartsTable).where(eq(sparePartsTable.id, id));
  if (!existing[0]) { res.status(404).json({ error: "Not found" }); return; }

  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.body)) {
    if (!ALLOWED.has(k)) continue;
    updates[k] = (k === "inStock" || k === "alertAt") && v != null ? String(v) : v;
  }
  const [row] = await db.update(sparePartsTable).set(updates).where(eq(sparePartsTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }

  // log stock change if inStock changed
  if (req.body.inStock != null) {
    const prev = Number(existing[0].inStock);
    const next = Number(req.body.inStock);
    const diff = next - prev;
    await db.insert(stockActivityTable).values({
      actionType: diff >= 0 ? "StockIn" : "StockOut",
      partId: id,
      partName: row.partName,
      quantity: String(Math.abs(diff)),
      previousStock: String(prev),
      newStock: String(next),
      performedBy: (req.session as any)?.user?.name ?? null,
      remarks: req.body.remarks ?? null,
    });
  }

  res.json(serialize(row));
});

router.delete("/spare-parts/:id", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(sparePartsTable).where(eq(sparePartsTable.id, id));
  res.sendStatus(204);
});

// Quick stock adjustment endpoint
router.post("/spare-parts/:id/adjust", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }

  const { delta, actionType, remarks } = req.body;
  const parsedDelta = Number(delta);
  if (delta == null || isNaN(parsedDelta)) {
    res.status(400).json({ error: "delta must be a valid number" }); return;
  }

  const existing = await db.select().from(sparePartsTable).where(eq(sparePartsTable.id, id));
  if (!existing[0]) { res.status(404).json({ error: "Not found" }); return; }

  const prev = Number(existing[0].inStock);
  const next = Math.max(0, prev + parsedDelta);
  // actual movement may differ from requested delta if clamped at zero
  const actualDelta = next - prev;

  const [row] = await db.update(sparePartsTable)
    .set({ inStock: String(next) })
    .where(eq(sparePartsTable.id, id))
    .returning();

  await db.insert(stockActivityTable).values({
    actionType: actionType ?? (parsedDelta >= 0 ? "StockIn" : "StockOut"),
    partId: id,
    partName: row.partName,
    quantity: String(Math.abs(actualDelta)),   // actual applied movement
    previousStock: String(prev),
    newStock: String(next),
    performedBy: (req.session as any)?.user?.name ?? null,
    remarks: remarks ?? null,
  });

  res.json(serialize(row));
});

export default router;
