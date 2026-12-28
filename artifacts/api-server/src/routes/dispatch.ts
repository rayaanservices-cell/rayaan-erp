import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, dispatchItemsTable } from "@workspace/db";
import { requireRole, parseId } from "../middlewares/auth";

const router: IRouter = Router();
const canAccess = requireRole("admin", "production");

function serialize(r: typeof dispatchItemsTable.$inferSelect) {
  return {
    id:                 r.id,
    orderId:            r.orderId ?? null,
    dispatchDate:       r.dispatchDate,
    orderNo:            r.orderNo,
    customerName:       r.customerName,
    product:            r.product,
    qtyDispatched:      Number(r.qtyDispatched),
    vehicleTransporter: r.vehicleTransporter,
    lrDocketNo:         r.lrDocketNo,
    deliveryStatus:     r.deliveryStatus,
    remarks:            r.remarks,
    createdAt:          r.createdAt.toISOString(),
  };
}

const ALLOWED = new Set([
  "dispatchDate","orderNo","customerName","product","qtyDispatched",
  "vehicleTransporter","lrDocketNo","deliveryStatus","remarks",
]);

router.get("/dispatch", canAccess, async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(dispatchItemsTable)
    .orderBy(dispatchItemsTable.createdAt);
  res.json(rows.map(serialize));
});

router.post("/dispatch", canAccess, async (req, res): Promise<void> => {
  const {
    dispatchDate, orderNo, customerName, product,
    qtyDispatched, vehicleTransporter, lrDocketNo,
    deliveryStatus, remarks, orderId,
  } = req.body;
  if (!orderNo || !customerName || !product || qtyDispatched == null) {
    res.status(400).json({ error: "orderNo, customerName, product, qtyDispatched required" });
    return;
  }
  const [row] = await db.insert(dispatchItemsTable).values({
    orderId:            orderId ?? null,
    dispatchDate:       dispatchDate ?? null,
    orderNo, customerName, product,
    qtyDispatched:      String(qtyDispatched),
    vehicleTransporter: vehicleTransporter ?? null,
    lrDocketNo:         lrDocketNo ?? null,
    deliveryStatus:     deliveryStatus ?? "Pending",
    remarks:            remarks ?? null,
  }).returning();
  res.status(201).json(serialize(row));
});

router.patch("/dispatch/:id", canAccess, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.body)) {
    if (!ALLOWED.has(k)) continue;
    updates[k] = k === "qtyDispatched" && v != null ? String(v) : v;
  }
  const [row] = await db
    .update(dispatchItemsTable)
    .set(updates)
    .where(eq(dispatchItemsTable.id, id))
    .returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(serialize(row));
});

router.delete("/dispatch/:id", canAccess, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(dispatchItemsTable).where(eq(dispatchItemsTable.id, id));
  res.sendStatus(204);
});

export default router;
