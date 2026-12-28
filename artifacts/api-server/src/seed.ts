import bcrypt from "bcryptjs";
import {
  db, usersTable, ordersTable, orderItemsTable, productionItemsTable,
  dispatchItemsTable, customerPaymentsTable, invoiceItemsTable,
  expensesTable, vendorLedgerTable, gstEntriesTable,
} from "@workspace/db";

async function seed() {
  console.log("Seeding database...");

  // Users
  await db.insert(usersTable).values([
    { username: "admin", passwordHash: await bcrypt.hash("admin123", 10), name: "Admin User", role: "admin" },
    { username: "accounts", passwordHash: await bcrypt.hash("accounts123", 10), name: "Accounts Team", role: "accounts" },
    { username: "production", passwordHash: await bcrypt.hash("production123", 10), name: "Production Team", role: "production" },
    { username: "sales", passwordHash: await bcrypt.hash("sales123", 10), name: "Sales Team", role: "sales" },
  ]).onConflictDoNothing();

  // Orders (multi-item)
  const [o1] = await db.insert(ordersTable).values({
    priority: 1, orderNo: "EST-000152", customerName: "Shivani Solar System",
    expectedDeliveryDate: "2026-07-05", orderReceived: "Yes", advanceReceived: "Yes",
    status: "InProduction", remarks: null,
  }).returning();
  await db.insert(orderItemsTable).values([
    { orderId: o1.id, product: "AVND50", qty: "1", cutting: "1", fabrication: "1", painting: "0", assembly: "0", delivery: "0", remarks: null },
    { orderId: o1.id, product: "Napkin Machine", qty: "1", cutting: "1", fabrication: "0", painting: "0", assembly: "0", delivery: "0", remarks: "Combo order" },
  ]);

  const [o2] = await db.insert(ordersTable).values({
    priority: 2, orderNo: "EST-000153", customerName: "Arogya Sandhan Santoshpur",
    expectedDeliveryDate: "2026-07-10", orderReceived: "Yes", advanceReceived: "No",
    status: "InProduction", remarks: null,
  }).returning();
  await db.insert(orderItemsTable).values([
    { orderId: o2.id, product: "SND50", qty: "2", cutting: "2", fabrication: "1", painting: "0", assembly: "0", delivery: "0", remarks: null },
  ]);

  const [o3] = await db.insert(ordersTable).values({
    priority: 3, orderNo: "EST-000154", customerName: "Rahul Enterprises",
    expectedDeliveryDate: "2026-07-15", orderReceived: "Yes", advanceReceived: "Yes",
    status: "Pending", remarks: null,
  }).returning();
  await db.insert(orderItemsTable).values([
    { orderId: o3.id, product: "AVND100", qty: "1", cutting: "0", fabrication: "0", painting: "0", assembly: "0", delivery: "0", remarks: null },
    { orderId: o3.id, product: "SND50", qty: "2", cutting: "0", fabrication: "0", painting: "0", assembly: "0", delivery: "0", remarks: null },
  ]);

  const [o4] = await db.insert(ordersTable).values({
    priority: 4, orderNo: "EST-000155", customerName: "National Hospital Supply",
    expectedDeliveryDate: "2026-07-20", orderReceived: "Yes", advanceReceived: "Yes",
    status: "InProduction", remarks: "Urgent — hospital procurement",
  }).returning();
  await db.insert(orderItemsTable).values([
    { orderId: o4.id, product: "SND100", qty: "3", cutting: "3", fabrication: "2", painting: "2", assembly: "1", delivery: "0", remarks: null },
  ]);

  const [o5] = await db.insert(ordersTable).values({
    priority: 5, orderNo: "EST-000150", customerName: "Green Valley Hospital",
    expectedDeliveryDate: "2026-06-30", orderReceived: "Yes", advanceReceived: "Yes",
    status: "Dispatched", remarks: null,
  }).returning();
  await db.insert(orderItemsTable).values([
    { orderId: o5.id, product: "Napkin Machine", qty: "2", cutting: "2", fabrication: "2", painting: "2", assembly: "2", delivery: "2", remarks: null },
  ]);

  // Production items
  await db.insert(productionItemsTable).values([
    { orderNo: "EST-000152", product: "AVND50", qtyToProduce: "1", productionStart: "2026-06-25", expectedEnd: "2026-07-05", completionPct: "40", status: "InProgress", remarks: null },
    { orderNo: "EST-000153", product: "SND50", qtyToProduce: "2", productionStart: "2026-06-28", expectedEnd: "2026-07-10", completionPct: "25", status: "InProgress", remarks: null },
    { orderNo: "EST-000155", product: "SND100", qtyToProduce: "3", productionStart: "2026-06-20", expectedEnd: "2026-07-20", completionPct: "60", status: "InProgress", remarks: "Assembly in progress" },
    { orderNo: "EST-000150", product: "Napkin Machine", qtyToProduce: "2", productionStart: "2026-06-10", expectedEnd: "2026-06-30", completionPct: "100", status: "Completed", remarks: null },
  ]).onConflictDoNothing();

  // Dispatch
  await db.insert(dispatchItemsTable).values([
    { dispatchDate: "2026-06-30", orderNo: "EST-000150", customerName: "Green Valley Hospital", product: "Napkin Machine", qtyDispatched: "2", vehicleTransporter: "Gati Logistics", lrDocketNo: "LR-2026-0087", deliveryStatus: "Delivered", remarks: null },
  ]).onConflictDoNothing();

  // Customer invoices (multi-item)
  function invTotals(items: Array<{qty: number; unitRate: number; gstRate: number}>) {
    let sub = 0, gst = 0;
    const lines = items.map(it => {
      const price = it.qty * it.unitRate;
      const gstAmt = price * it.gstRate / 100;
      sub += price; gst += gstAmt;
      return { price, gstAmt, total: price + gstAmt };
    });
    return { sub, gst, total: sub + gst, lines };
  }

  const inv1Items = [{ qty: 1, unitRate: 185000, gstRate: 18 }, { qty: 1, unitRate: 45000, gstRate: 18 }];
  const inv1 = invTotals(inv1Items);
  const [i1] = await db.insert(customerPaymentsTable).values({
    invoiceNo: "INV-2026-001", customerName: "Shivani Solar System",
    invoiceDate: "2026-06-01", dueDate: "2026-07-15",
    subTotal: String(inv1.sub), gstTotal: String(inv1.gst), totalAmount: String(inv1.total),
    amtReceived: "100000", balanceDue: String(inv1.total - 100000), paymentStatus: "Partial", remarks: null,
  }).returning();
  await db.insert(invoiceItemsTable).values([
    { invoiceId: i1.id, item: "AVND50", qty: "1", unitRate: "185000", price: String(inv1.lines[0].price), gstRate: "18", gstAmount: String(inv1.lines[0].gstAmt), total: String(inv1.lines[0].total) },
    { invoiceId: i1.id, item: "Napkin Machine", qty: "1", unitRate: "45000", price: String(inv1.lines[1].price), gstRate: "18", gstAmount: String(inv1.lines[1].gstAmt), total: String(inv1.lines[1].total) },
  ]);

  const inv2Items = [{ qty: 2, unitRate: 145000, gstRate: 18 }];
  const inv2 = invTotals(inv2Items);
  const [i2] = await db.insert(customerPaymentsTable).values({
    invoiceNo: "INV-2026-002", customerName: "Arogya Sandhan Santoshpur",
    invoiceDate: "2026-06-10", dueDate: "2026-07-20",
    subTotal: String(inv2.sub), gstTotal: String(inv2.gst), totalAmount: String(inv2.total),
    amtReceived: "0", balanceDue: String(inv2.total), paymentStatus: "Pending", remarks: null,
  }).returning();
  await db.insert(invoiceItemsTable).values([
    { invoiceId: i2.id, item: "SND50", qty: "2", unitRate: "145000", price: String(inv2.lines[0].price), gstRate: "18", gstAmount: String(inv2.lines[0].gstAmt), total: String(inv2.lines[0].total) },
  ]);

  const inv3Items = [{ qty: 3, unitRate: 220000, gstRate: 18 }, { qty: 2, unitRate: 145000, gstRate: 18 }];
  const inv3 = invTotals(inv3Items);
  const [i3] = await db.insert(customerPaymentsTable).values({
    invoiceNo: "INV-2026-003", customerName: "National Hospital Supply",
    invoiceDate: "2026-06-15", dueDate: "2026-07-25",
    subTotal: String(inv3.sub), gstTotal: String(inv3.gst), totalAmount: String(inv3.total),
    amtReceived: "400000", balanceDue: String(inv3.total - 400000), paymentStatus: "Partial", remarks: null,
  }).returning();
  await db.insert(invoiceItemsTable).values([
    { invoiceId: i3.id, item: "SND100", qty: "3", unitRate: "220000", price: String(inv3.lines[0].price), gstRate: "18", gstAmount: String(inv3.lines[0].gstAmt), total: String(inv3.lines[0].total) },
    { invoiceId: i3.id, item: "SND50", qty: "2", unitRate: "145000", price: String(inv3.lines[1].price), gstRate: "18", gstAmount: String(inv3.lines[1].gstAmt), total: String(inv3.lines[1].total) },
  ]);

  const inv4Items = [{ qty: 2, unitRate: 85000, gstRate: 18 }];
  const inv4 = invTotals(inv4Items);
  const [i4] = await db.insert(customerPaymentsTable).values({
    invoiceNo: "INV-2026-004", customerName: "Green Valley Hospital",
    invoiceDate: "2026-06-01", dueDate: "2026-06-30",
    subTotal: String(inv4.sub), gstTotal: String(inv4.gst), totalAmount: String(inv4.total),
    amtReceived: String(inv4.total), balanceDue: "0", paymentStatus: "Paid", remarks: null,
  }).returning();
  await db.insert(invoiceItemsTable).values([
    { invoiceId: i4.id, item: "Napkin Machine", qty: "2", unitRate: "85000", price: String(inv4.lines[0].price), gstRate: "18", gstAmount: String(inv4.lines[0].gstAmt), total: String(inv4.lines[0].total) },
  ]);

  // Expenses
  await db.insert(expensesTable).values([
    { date: "2026-06-01", category: "Raw Material", company: "Maa Vaishno Trading Co.", invNo: "MV-101", description: "Steel sheets 10mm", amount: "85000", paidBy: "RTGS" },
    { date: "2026-06-05", category: "Raw Material", company: "Dishank Asso", invNo: "DA-228", description: "Aluminum rods", amount: "42000", paidBy: "Cheque" },
    { date: "2026-06-08", category: "Labour", description: "Weekly wages - Cutting dept", amount: "35000", paidBy: "Cash" },
    { date: "2026-06-10", category: "Transport", company: "Gati Logistics", invNo: "GL-554", description: "Raw material freight", amount: "8500", paidBy: "RTGS" },
    { date: "2026-06-12", category: "Utilities", company: "MSEB", invNo: "MSEB-JUN", description: "Electricity bill June", amount: "22000", paidBy: "Online" },
    { date: "2026-06-15", category: "Labour", description: "Weekly wages - Fabrication", amount: "28000", paidBy: "Cash" },
    { date: "2026-06-18", category: "Raw Material", company: "Maa Vaishno Trading Co.", invNo: "MV-115", description: "Stainless steel", amount: "63000", paidBy: "RTGS" },
    { date: "2026-06-20", category: "Maintenance", company: "Tech Services", invNo: "TS-88", description: "CNC machine service", amount: "15000", paidBy: "Cheque" },
    { date: "2026-06-22", category: "Labour", description: "Weekly wages - Assembly", amount: "32000", paidBy: "Cash" },
    { date: "2026-06-25", category: "Office", description: "Stationery & admin", amount: "4500", paidBy: "Cash" },
  ]).onConflictDoNothing();

  // Vendor ledger
  await db.insert(vendorLedgerTable).values([
    { date: "2026-06-01", vendorName: "Maa Vaishno Trading Co.", billNo: "MV-101", itemPurchased: "Steel sheets 10mm", qty: "50", unit: "sheets", rate: "1700", billAmt: "85000", amtPaid: "85000", balanceDue: "0", dueDate: "2026-06-15", paymentStatus: "Paid" },
    { date: "2026-06-05", vendorName: "Dishank Asso", billNo: "DA-228", itemPurchased: "Aluminum rods", qty: "120", unit: "kg", rate: "350", billAmt: "42000", amtPaid: "20000", balanceDue: "22000", dueDate: "2026-07-05", paymentStatus: "Partial" },
    { date: "2026-06-18", vendorName: "Maa Vaishno Trading Co.", billNo: "MV-115", itemPurchased: "Stainless steel", qty: "30", unit: "sheets", rate: "2100", billAmt: "63000", amtPaid: "0", balanceDue: "63000", dueDate: "2026-07-18", paymentStatus: "Pending" },
    { date: "2026-06-10", vendorName: "Gati Logistics", billNo: "GL-554", itemPurchased: "Freight charges", billAmt: "8500", amtPaid: "8500", balanceDue: "0", dueDate: "2026-06-20", paymentStatus: "Paid" },
  ]).onConflictDoNothing();

  // GST entries
  await db.insert(gstEntriesTable).values([
    { entryType: "SALES", invoiceNo: "INV-2026-001", date: "2026-06-01", month: 6, customerVendor: "Shivani Solar System", transactionType: "Local", taxableAmount: "230000", gstRate: "18", cgst: "20700", sgst: "20700", igst: "0", totalGst: "41400", invoiceTotal: "271400" },
    { entryType: "SALES", invoiceNo: "INV-2026-002", date: "2026-06-10", month: 6, customerVendor: "Arogya Sandhan Santoshpur", transactionType: "Interstate", taxableAmount: "290000", gstRate: "18", cgst: "0", sgst: "0", igst: "52200", totalGst: "52200", invoiceTotal: "342200" },
    { entryType: "PURCHASE", invoiceNo: "MV-101", date: "2026-06-01", month: 6, customerVendor: "Maa Vaishno Trading Co.", transactionType: "Local", taxableAmount: "85000", gstRate: "18", cgst: "7650", sgst: "7650", igst: "0", totalGst: "15300", invoiceTotal: "100300" },
    { entryType: "PURCHASE", invoiceNo: "DA-228", date: "2026-06-05", month: 6, customerVendor: "Dishank Asso", transactionType: "Local", taxableAmount: "42000", gstRate: "18", cgst: "3780", sgst: "3780", igst: "0", totalGst: "7560", invoiceTotal: "49560" },
  ]).onConflictDoNothing();

  console.log("Seeding complete!");
  process.exit(0);
}

seed().catch(err => { console.error(err); process.exit(1); });
