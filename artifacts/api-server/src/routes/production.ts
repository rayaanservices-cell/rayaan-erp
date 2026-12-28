import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, productionItemsTable } from "@workspace/db";
import { requireRole, parseId } from "../middlewares/auth";

const router: IRouter = Router();
const canAccess = requireRole("admin", "production");

function serialize(r: typeof productionItemsTable.$inferSelect) {
  return {
    id: r.id,
    orderNo: r.orderNo,
    product: r.product,
    qtyToProduce: Number(r.qtyToProduce),
    productionStart: r.productionStart,
    expectedEnd: r.expectedEnd,
    completionPct: Number(r.completionPct),
    status: r.status,
    remarks: r.remarks,
    createdAt: r.createdAt.toISOString(),
  };
}

const ALLOWED = new Set(["orderNo","product","qtyToProduce","productionStart","expectedEnd","completionPct","status","remarks"]);
const NUMERIC = new Set(["qtyToProduce","completionPct"]);

router.get("/production", canAccess, async (_req, res): Promise<void> => {
  const rows = await db.select().from(productionItemsTable).orderBy(productionItemsTable.createdAt);
  res.json(rows.map(serialize));
});

router.post("/production", canAccess, async (req, res): Promise<void> => {
  const { orderNo, product, qtyToProduce, productionStart, expectedEnd, completionPct, status, remarks } = req.body;
  if (!orderNo || !product || qtyToProduce == null) {
    res.status(400).json({ error: "orderNo, product, qtyToProduce required" });
    return;
  }
  const [row] = await db.insert(productionItemsTable).values({
    orderNo, product,
    qtyToProduce: String(qtyToProduce),
    productionStart: productionStart ?? null,
    expectedEnd: expectedEnd ?? null,
    completionPct: String(completionPct ?? 0),
    status: status ?? "NotStarted",
    remarks: remarks ?? null,
  }).returning();
  res.status(201).json(serialize(row));
});

router.patch("/production/:id", canAccess, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.body)) {
    if (!ALLOWED.has(k)) continue;
    updates[k] = NUMERIC.has(k) && v != null ? String(v) : v;
  }
  const [row] = await db.update(productionItemsTable).set(updates).where(eq(productionItemsTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(serialize(row));
});

router.delete("/production/:id", canAccess, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(productionItemsTable).where(eq(productionItemsTable.id, id));
  res.sendStatus(204);
});

export default router;
