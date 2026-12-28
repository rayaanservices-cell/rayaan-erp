import { Router, type IRouter } from "express";
import { eq, inArray, and } from "drizzle-orm";
import {
  db, ordersTable, orderItemsTable,
  machineBomTable, sparePartsTable, stockActivityTable,
  dispatchItemsTable, usersTable,
} from "@workspace/db";
import { requireRole, parseId } from "../middlewares/auth";

const router: IRouter = Router();
const canRead  = requireRole("admin", "production", "sales");
const canWrite = requireRole("admin", "production");

function serializeItem(i: typeof orderItemsTable.$inferSelect) {
  return {
    id: i.id,
    orderId: i.orderId,
    product: i.product,
    machineId: i.machineId ?? null,
    qty: Number(i.qty),
    cutting:     i.cutting     != null ? Number(i.cutting)     : null,
    fabrication: i.fabrication != null ? Number(i.fabrication) : null,
    painting:    i.painting    != null ? Number(i.painting)    : null,
    assembly:    i.assembly    != null ? Number(i.assembly)    : null,
    delivery:    i.delivery    != null ? Number(i.delivery)    : null,
    remarks: i.remarks,
  };
}

function serializeOrder(
  o: typeof ordersTable.$inferSelect,
  items: typeof orderItemsTable.$inferSelect[]
) {
  return {
    id: o.id,
    priority: o.priority,
    orderNo: o.orderNo,
    customerName: o.customerName,
    expectedDeliveryDate: o.expectedDeliveryDate,
    orderReceived: o.orderReceived,
    advanceReceived: o.advanceReceived,
    status: o.status,
    stockDeducted: o.stockDeducted,
    remarks: o.remarks,
    createdAt: o.createdAt.toISOString(),
    items: items.map(serializeItem),
  };
}

// ---------- Helpers ----------

/** Get display name for the acting user */
async function getUserName(userId: number | undefined): Promise<string> {
  if (!userId) return "System";
  const [u] = await db.select({ name: usersTable.name }).from(usersTable).where(eq(usersTable.id, userId));
  return u?.name ?? "System";
}

/**
 * When an order transitions to InProduction:
 * 1. Deduct spare-part stock for each order item that has a machineId (BOM × qty)
 * 2. Log each deduction in stock_activity
 * 3. Auto-create dispatch records (one per order item)
 */
async function handleInProductionTransition(
  order: typeof ordersTable.$inferSelect,
  items: typeof orderItemsTable.$inferSelect[],
  actorName: string
) {
  for (const item of items) {
    if (!item.machineId) continue;

    const bomRows = await db
      .select()
      .from(machineBomTable)
      .where(eq(machineBomTable.machineId, item.machineId));

    for (const bom of bomRows) {
      const [part] = await db
        .select()
        .from(sparePartsTable)
        .where(eq(sparePartsTable.id, bom.sparePartId));
      if (!part) continue;

      const deductQty  = Number(bom.qty) * Number(item.qty);
      const prevStock  = Number(part.inStock);
      const newStock   = prevStock - deductQty; // allow negative — shortfall tracked for procurement

      await db
        .update(sparePartsTable)
        .set({ inStock: String(newStock) })
        .where(eq(sparePartsTable.id, part.id));

      await db.insert(stockActivityTable).values({
        actionType:    "Order Deduction",
        partId:        part.id,
        partName:      part.partName,
        quantity:      String(deductQty),
        previousStock: String(prevStock),
        newStock:      String(newStock),
        performedBy:   actorName,
        remarks:       `Order ${order.orderNo ?? order.id} → ${item.product} (machine ${item.machineId})`,
      });
    }
  }

  // Auto-create dispatch records (one per item, status = InProduction)
  for (const item of items) {
    await db.insert(dispatchItemsTable).values({
      orderId:          order.id,
      orderNo:          order.orderNo ?? String(order.id),
      customerName:     order.customerName,
      product:          item.product,
      qtyDispatched:    item.qty,
      deliveryStatus:   "InProduction",
      vehicleTransporter: null,
      lrDocketNo:       null,
      dispatchDate:     null,
      remarks:          null,
    });
  }
}

// ---------- Routes ----------

router.get("/orders", canRead, async (req, res): Promise<void> => {
  const { status, search } = req.query;
  const orders = await db
    .select()
    .from(ordersTable)
    .orderBy(ordersTable.priority, ordersTable.createdAt);

  let filtered = orders;
  if (status && typeof status === "string")
    filtered = filtered.filter(o => o.status === status);
  if (search && typeof search === "string") {
    const s = search.toLowerCase();
    filtered = filtered.filter(o =>
      o.customerName.toLowerCase().includes(s) ||
      (o.orderNo ?? "").toLowerCase().includes(s)
    );
  }

  if (filtered.length === 0) { res.json([]); return; }
  const ids      = filtered.map(o => o.id);
  const allItems = await db.select().from(orderItemsTable).where(inArray(orderItemsTable.orderId, ids));
  const byOrder  = new Map<number, typeof orderItemsTable.$inferSelect[]>();
  for (const it of allItems) {
    if (!byOrder.has(it.orderId)) byOrder.set(it.orderId, []);
    byOrder.get(it.orderId)!.push(it);
  }

  res.json(filtered.map(o => serializeOrder(o, byOrder.get(o.id) ?? [])));
});

router.post("/orders", canWrite, async (req, res): Promise<void> => {
  const { customerName, priority, orderNo, expectedDeliveryDate, orderReceived,
    advanceReceived, status, remarks, items = [] } = req.body;
  if (!customerName) { res.status(400).json({ error: "customerName required" }); return; }
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: "At least one item required" }); return;
  }

  const [order] = await db.insert(ordersTable).values({
    priority: priority ?? null,
    orderNo: orderNo ?? null,
    customerName,
    expectedDeliveryDate: expectedDeliveryDate ?? null,
    orderReceived: orderReceived ?? "No",
    advanceReceived: advanceReceived ?? "No",
    status: status ?? "Pending",
    stockDeducted: false,
    remarks: remarks ?? null,
  }).returning();

  const inserted = await db.insert(orderItemsTable).values(
    items.map((it: any) => ({
      orderId:     order.id,
      product:     it.product,
      machineId:   it.machineId ?? null,
      qty:         String(it.qty),
      cutting:     it.cutting     != null ? String(it.cutting)     : null,
      fabrication: it.fabrication != null ? String(it.fabrication) : null,
      painting:    it.painting    != null ? String(it.painting)    : null,
      assembly:    it.assembly    != null ? String(it.assembly)    : null,
      delivery:    it.delivery    != null ? String(it.delivery)    : null,
      remarks:     it.remarks ?? null,
    }))
  ).returning();

  // If order is created directly as InProduction, trigger deduction
  if (order.status === "InProduction") {
    const actorName = await getUserName((req.session as any)?.userId);
    await handleInProductionTransition(order, inserted, actorName);
    await db.update(ordersTable)
      .set({ stockDeducted: true })
      .where(eq(ordersTable.id, order.id));
  }

  res.status(201).json(serializeOrder(order, inserted));
});

router.get("/orders/:id", canRead, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const [order] = await db.select().from(ordersTable).where(eq(ordersTable.id, id));
  if (!order) { res.status(404).json({ error: "Order not found" }); return; }
  const items = await db.select().from(orderItemsTable).where(eq(orderItemsTable.orderId, id));
  res.json(serializeOrder(order, items));
});

router.patch("/orders/:id", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }

  // Fetch current state before update
  const [current] = await db.select().from(ordersTable).where(eq(ordersTable.id, id));
  if (!current) { res.status(404).json({ error: "Order not found" }); return; }

  const ALLOWED = new Set([
    "priority","orderNo","customerName","expectedDeliveryDate",
    "orderReceived","advanceReceived","status","remarks",
  ]);
  const headerUpdates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.body)) {
    if (ALLOWED.has(k)) headerUpdates[k] = v;
  }

  const [order] = await db
    .update(ordersTable)
    .set(headerUpdates)
    .where(eq(ordersTable.id, id))
    .returning();
  if (!order) { res.status(404).json({ error: "Order not found" }); return; }

  // Replace items if provided
  if (Array.isArray(req.body.items)) {
    await db.delete(orderItemsTable).where(eq(orderItemsTable.orderId, id));
    if (req.body.items.length > 0) {
      await db.insert(orderItemsTable).values(
        req.body.items.map((it: any) => ({
          orderId:     id,
          product:     it.product,
          machineId:   it.machineId ?? null,
          qty:         String(it.qty),
          cutting:     it.cutting     != null ? String(it.cutting)     : null,
          fabrication: it.fabrication != null ? String(it.fabrication) : null,
          painting:    it.painting    != null ? String(it.painting)    : null,
          assembly:    it.assembly    != null ? String(it.assembly)    : null,
          delivery:    it.delivery    != null ? String(it.delivery)    : null,
          remarks:     it.remarks ?? null,
        }))
      );
    }
  }

  const items = await db.select().from(orderItemsTable).where(eq(orderItemsTable.orderId, id));

  // Trigger InProduction side-effects once
  const transitioningToInProduction =
    order.status === "InProduction" &&
    current.status !== "InProduction" &&
    !current.stockDeducted;

  if (transitioningToInProduction) {
    const actorName = await getUserName((req.session as any)?.userId);
    await handleInProductionTransition(order, items, actorName);
    await db.update(ordersTable)
      .set({ stockDeducted: true })
      .where(eq(ordersTable.id, id));
    order.stockDeducted = true;
  }

  res.json(serializeOrder(order, items));
});

router.delete("/orders/:id", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(orderItemsTable).where(eq(orderItemsTable.orderId, id));
  await db.delete(ordersTable).where(eq(ordersTable.id, id));
  res.sendStatus(204);
});

export default router;
