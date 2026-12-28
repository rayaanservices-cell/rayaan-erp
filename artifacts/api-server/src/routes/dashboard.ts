import { Router, type IRouter } from "express";
import { inArray } from "drizzle-orm";
import { db, ordersTable, orderItemsTable, customerPaymentsTable, vendorLedgerTable, expensesTable, sparePartsTable, dispatchItemsTable } from "@workspace/db";
import { requireRole } from "../middlewares/auth";

const router: IRouter = Router();
const canAccess = requireRole("admin", "accounts");

router.get("/dashboard/summary", canAccess, async (_req, res): Promise<void> => {
  // Use local calendar date (not UTC) to avoid off-by-one on timezone boundaries
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  const [orders, payments, vendors, expenses, spareParts, dispatchItems] = await Promise.all([
    db.select().from(ordersTable),
    db.select().from(customerPaymentsTable),
    db.select().from(vendorLedgerTable),
    db.select().from(expensesTable),
    db.select().from(sparePartsTable),
    db.select().from(dispatchItemsTable),
  ]);

  // Orders stats
  const totalOrders = orders.length;
  const pendingOrders = orders.filter(o => o.status === "Pending").length;
  const inProductionOrders = orders.filter(o => o.status === "InProduction").length;
  const dispatchedOrders = orders.filter(o => o.status === "Dispatched" || o.status === "Delivered").length;
  const completedOrders = orders.filter(o => o.status === "Completed" || o.status === "Dispatched" || o.status === "Delivered").length;
  const overdueOrders = orders.filter(o =>
    o.expectedDeliveryDate &&
    o.expectedDeliveryDate < today &&
    !["Completed", "Delivered", "Cancelled"].includes(o.status)
  ).length;

  // Finance stats
  const totalRevenue = payments.reduce((s, p) => s + Number(p.totalAmount), 0);
  const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount), 0);
  const netProfit = totalRevenue - totalExpenses;
  const customerOutstanding = payments.reduce((s, p) => s + Number(p.balanceDue), 0);
  const vendorOutstanding = vendors.reduce((s, v) => s + Number(v.balanceDue), 0);
  const totalVendorBills = vendors.reduce((s, v) => s + Number(v.billAmt ?? 0), 0);

  // Inventory stats
  const lowStockCount = spareParts.filter(p => Number(p.inStock) <= Number(p.alertAt)).length;
  const totalSparePartsCount = spareParts.length;

  // Dispatch stats
  const pendingDispatch = dispatchItems.filter(d => (d.deliveryStatus as string) === "InProduction" || (d.deliveryStatus as string) === "Waiting").length;
  const totalDispatched = dispatchItems.filter(d => (d.deliveryStatus as string) === "Dispatched").length;

  // Recent 5 orders
  const top5 = orders
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 5);

  const top5Ids = top5.map(o => o.id);
  const allItems = top5Ids.length > 0
    ? await db.select().from(orderItemsTable).where(inArray(orderItemsTable.orderId, top5Ids))
    : [];

  const recentOrders = top5.map(o => {
    const items = allItems
      .filter(i => i.orderId === o.id)
      .map(i => ({
        id: i.id,
        orderId: i.orderId,
        product: i.product,
        qty: Number(i.qty),
        cutting: i.cutting != null ? Number(i.cutting) : null,
        fabrication: i.fabrication != null ? Number(i.fabrication) : null,
        painting: i.painting != null ? Number(i.painting) : null,
        assembly: i.assembly != null ? Number(i.assembly) : null,
        delivery: i.delivery != null ? Number(i.delivery) : null,
        remarks: i.remarks ?? null,
      }));
    return {
      id: o.id, priority: o.priority, orderNo: o.orderNo,
      customerName: o.customerName,
      expectedDeliveryDate: o.expectedDeliveryDate,
      orderReceived: o.orderReceived,
      advanceReceived: o.advanceReceived,
      status: o.status, remarks: o.remarks,
      createdAt: o.createdAt.toISOString(),
      items,
    };
  });

  // Expense by category
  const catMap: Record<string, number> = {};
  for (const e of expenses) {
    catMap[e.category] = (catMap[e.category] || 0) + Number(e.amount);
  }
  const expenseByCategory = Object.entries(catMap)
    .sort((a, b) => b[1] - a[1])
    .map(([category, total]) => ({ category, total, month: null }));

  // Monthly revenue vs expenses (last 6 months)
  const monthlyRevenue = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleString("default", { month: "short", year: "2-digit" });
    const rev = payments
      .filter(p => p.createdAt.toISOString().startsWith(key))
      .reduce((s, p) => s + Number(p.totalAmount), 0);
    const exp = expenses
      .filter(e => e.date.startsWith(key))
      .reduce((s, e) => s + Number(e.amount), 0);
    monthlyRevenue.push({ month: label, revenue: rev, expenses: exp });
  }

  res.json({
    // Orders
    totalOrders, pendingOrders, inProductionOrders, dispatchedOrders,
    completedOrders, overdueOrders,
    // Finance
    totalRevenue, totalExpenses, netProfit,
    customerOutstanding, vendorOutstanding, totalVendorBills,
    // Inventory
    lowStockCount, totalSparePartsCount,
    // Dispatch
    pendingDispatch, totalDispatched,
    // Charts & tables
    recentOrders, expenseByCategory, monthlyRevenue,
  });
});

export default router;
