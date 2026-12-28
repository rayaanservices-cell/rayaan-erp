import { Router, type IRouter } from "express";
import { inArray, and, eq, notInArray } from "drizzle-orm";
import {
  db, ordersTable, orderItemsTable,
  machineBomTable, sparePartsTable, machinesTable,
} from "@workspace/db";
import { requireRole } from "../middlewares/auth";

const router: IRouter = Router();
const canRead = requireRole("admin", "accounts", "production");

// ─── Excluded statuses: orders in these states have no pending demand ──────────
const EXCLUDED = ["Cancelled", "Completed", "Delivered"];

router.get("/to-order", canRead, async (_req, res): Promise<void> => {
  // 1. All spare parts
  const allParts = await db.select().from(sparePartsTable);
  const partMap = new Map(allParts.map(p => [p.id, p]));

  // 2. Pending orders: stock not yet deducted, not in a terminal status
  const pendingOrders = await db
    .select()
    .from(ordersTable)
    .where(and(eq(ordersTable.stockDeducted, false), notInArray(ordersTable.status, EXCLUDED)));

  const today = new Date().toISOString().split("T")[0];

  // Maps: partId → total pending demand across all orders
  const totalDemandPerPart = new Map<number, number>();

  // Flat demand rows (one per order × BOM part)
  type DemandRow = {
    date: string;
    orderNo: string;
    customerName: string;
    machineName: string;
    orderQty: number;
    partId: number;
    orderDemand: number; // bomQty × orderItemQty for THIS order item
  };
  const demandRows: DemandRow[] = [];

  if (pendingOrders.length > 0) {
    const orderIds = pendingOrders.map(o => o.id);
    const orderMap = new Map(pendingOrders.map(o => [o.id, o]));

    // 3. Order items with a linked machine
    const allItems = await db
      .select()
      .from(orderItemsTable)
      .where(inArray(orderItemsTable.orderId, orderIds));
    const machineItems = allItems.filter(i => i.machineId != null);

    if (machineItems.length > 0) {
      const machineIds = [...new Set(machineItems.map(i => i.machineId!))];

      // 4. BOMs for those machines
      const boms = await db
        .select()
        .from(machineBomTable)
        .where(inArray(machineBomTable.machineId, machineIds));

      // 5. Machine names
      const machines = await db
        .select({ id: machinesTable.id, machineName: machinesTable.machineName })
        .from(machinesTable)
        .where(inArray(machinesTable.id, machineIds));
      const machineNameMap = new Map(machines.map(m => [m.id, m.machineName]));

      // BOM lookup: machineId → [{sparePartId, qty}]
      const bomMap = new Map<number, { sparePartId: number; qty: number }[]>();
      for (const b of boms) {
        const list = bomMap.get(b.machineId) ?? [];
        list.push({ sparePartId: b.sparePartId, qty: Number(b.qty) });
        bomMap.set(b.machineId, list);
      }

      // 6. Compute demand per (orderItem × BOM part)
      for (const item of machineItems) {
        const order = orderMap.get(item.orderId);
        if (!order) continue;
        const bomList = bomMap.get(item.machineId!) ?? [];
        for (const b of bomList) {
          const demand = b.qty * Number(item.qty);
          totalDemandPerPart.set(b.sparePartId, (totalDemandPerPart.get(b.sparePartId) ?? 0) + demand);
          demandRows.push({
            date:         order.createdAt.toISOString().split("T")[0],
            orderNo:      order.orderNo ?? `#${order.id}`,
            customerName: order.customerName,
            machineName:  machineNameMap.get(item.machineId!) ?? item.product,
            orderQty:     Number(item.qty),
            partId:       b.sparePartId,
            orderDemand:  demand,
          });
        }
      }
    }
  }

  // 7. Determine which parts need to be in the list
  //    Include if:  netStock (= inStock - totalPendingDemand) <= alertAt
  //    OR           inStock already <= alertAt  (covers negative stock too)
  //    OR           there is ANY pending demand for the part (from a live order)
  //                 so that placing an order is always immediately visible
  const includedPartIds = new Set<number>();
  for (const p of allParts) {
    const inStock  = Number(p.inStock);
    const alertAt  = Number(p.alertAt);
    const demand   = totalDemandPerPart.get(p.id) ?? 0;
    const netStock = inStock - demand;
    if (netStock <= alertAt || inStock <= alertAt || demand > 0) {
      includedPartIds.add(p.id);
    }
  }

  // 8. Build output rows
  type ResultRow = {
    date: string; orderNo: string; customerName: string; machineName: string;
    orderQty: number; partId: number; partName: string; supplier: string; unit: string;
    currentStock: number; alertAt: number; orderDemand: number;
    totalPendingDemand: number; netStock: number; toOrderQty: number;
    rate: number; gstPercent: number; subTotal: number; gstAmount: number; totalAmount: number;
  };
  const result: ResultRow[] = [];

  /** Compute the three money fields from a rate, gstPercent and qty to order */
  function money(rate: number, gstPercent: number, qty: number) {
    const subTotal   = parseFloat((rate * qty).toFixed(2));
    const gstAmount  = parseFloat((subTotal * gstPercent / 100).toFixed(2));
    const totalAmount = parseFloat((subTotal + gstAmount).toFixed(2));
    return { subTotal, gstAmount, totalAmount };
  }

  // Rows from pending-order demand
  for (const r of demandRows) {
    if (!includedPartIds.has(r.partId)) continue;
    const part        = partMap.get(r.partId)!;
    const inStock     = Number(part.inStock);
    const alertAt     = Number(part.alertAt);
    const totalDemand = totalDemandPerPart.get(r.partId) ?? 0;
    const netStock    = inStock - totalDemand;
    // Order exactly enough to cover total pending demand from current stock
    const toOrderQty  = Math.max(0, Math.ceil(totalDemand - inStock));
    const rate        = Number(part.rate);
    const gstPercent  = Number(part.gstPercent);
    result.push({
      date:               r.date,
      orderNo:            r.orderNo,
      customerName:       r.customerName,
      machineName:        r.machineName,
      orderQty:           r.orderQty,
      partId:             r.partId,
      partName:           part.partName,
      supplier:           part.supplier ?? "—",
      unit:               part.unit,
      currentStock:       inStock,
      alertAt,
      orderDemand:        r.orderDemand,
      totalPendingDemand: totalDemand,
      netStock,
      toOrderQty,
      rate,
      gstPercent,
      ...money(rate, gstPercent, toOrderQty),
    });
  }

  // Parts at/below alert with NO pending order demand → still need ordering
  for (const p of allParts) {
    if (!includedPartIds.has(p.id)) continue;
    if (totalDemandPerPart.has(p.id)) continue; // already covered via demand rows
    const inStock    = Number(p.inStock);
    const alertAt    = Number(p.alertAt);
    // If stock went negative (production consumed more than was available),
    // show the exact shortfall so procurement knows what to buy.
    // If stock is non-negative but below buffer, top up to alertAt.
    const toOrderQty = inStock < 0
      ? Math.ceil(-inStock)
      : Math.max(0, Math.ceil(alertAt - inStock));
    const rate       = Number(p.rate);
    const gstPercent = Number(p.gstPercent);
    result.push({
      date:               today,
      orderNo:            "—",
      customerName:       "—",
      machineName:        "—",
      orderQty:           0,
      partId:             p.id,
      partName:           p.partName,
      supplier:           p.supplier ?? "—",
      unit:               p.unit,
      currentStock:       inStock,
      alertAt,
      orderDemand:        0,
      totalPendingDemand: 0,
      netStock:           inStock,
      toOrderQty,
      rate,
      gstPercent,
      ...money(rate, gstPercent, toOrderQty),
    });
  }

  // 9. Sort: supplier asc → date asc → partName asc
  result.sort((a, b) =>
    a.supplier.localeCompare(b.supplier) ||
    a.date.localeCompare(b.date) ||
    a.partName.localeCompare(b.partName)
  );

  res.json(result);
});

export default router;
