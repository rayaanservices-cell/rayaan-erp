import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import {
  db,
  waitForDb,
  isEmbeddedDb,
  usersTable,
  rolePermissionsTable,
  ordersTable,
  orderItemsTable,
  productionItemsTable,
  dispatchItemsTable,
  customerPaymentsTable,
  invoiceItemsTable,
  expensesTable,
  vendorLedgerTable,
  gstEntriesTable,
} from "@workspace/db";
import { logger } from "./lib/logger";

const DEFAULT_PERMISSIONS: { role: string; moduleId: string }[] = [
  { role: "admin",      moduleId: "dashboard" },
  { role: "accounts",   moduleId: "dashboard" },
  { role: "admin",      moduleId: "spare-parts" },
  { role: "production", moduleId: "spare-parts" },
  { role: "accounts",   moduleId: "spare-parts" },
  { role: "admin",      moduleId: "machines" },
  { role: "production", moduleId: "machines" },
  { role: "sales",      moduleId: "machines" },
  { role: "accounts",   moduleId: "machines" },
  { role: "admin",      moduleId: "orders" },
  { role: "production", moduleId: "orders" },
  { role: "sales",      moduleId: "orders" },
  { role: "admin",      moduleId: "customer-payments" },
  { role: "accounts",   moduleId: "customer-payments" },
  { role: "sales",      moduleId: "customer-payments" },
  { role: "admin",      moduleId: "production" },
  { role: "production", moduleId: "production" },
  { role: "admin",      moduleId: "dispatch" },
  { role: "production", moduleId: "dispatch" },
  { role: "admin",      moduleId: "expenses" },
  { role: "accounts",   moduleId: "expenses" },
  { role: "admin",      moduleId: "vendor-ledger" },
  { role: "accounts",   moduleId: "vendor-ledger" },
  { role: "admin",      moduleId: "gst-register" },
  { role: "accounts",   moduleId: "gst-register" },
  { role: "admin",      moduleId: "to-order" },
  { role: "accounts",   moduleId: "to-order" },
  { role: "production", moduleId: "to-order" },
  { role: "admin",      moduleId: "stock-activity" },
  { role: "production", moduleId: "stock-activity" },
  { role: "accounts",   moduleId: "stock-activity" },
  { role: "admin",      moduleId: "crm" },
  { role: "sales",      moduleId: "crm" },
  { role: "admin",      moduleId: "admin" },
];

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'production',
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    priority INTEGER,
    order_no TEXT,
    customer_name TEXT NOT NULL,
    expected_delivery_date TEXT,
    order_received TEXT NOT NULL DEFAULT 'No',
    advance_received TEXT NOT NULL DEFAULT 'No',
    status TEXT NOT NULL DEFAULT 'Pending',
    stock_deducted BOOLEAN NOT NULL DEFAULT false,
    remarks TEXT,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS order_items (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL,
    product TEXT NOT NULL,
    machine_id INTEGER,
    qty NUMERIC(10,2) NOT NULL,
    cutting NUMERIC(10,2),
    fabrication NUMERIC(10,2),
    painting NUMERIC(10,2),
    assembly NUMERIC(10,2),
    delivery NUMERIC(10,2),
    remarks TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS customer_payments (
    id SERIAL PRIMARY KEY,
    invoice_no TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    gst_number TEXT,
    invoice_date TEXT,
    due_date TEXT,
    sub_total NUMERIC(12,2) NOT NULL DEFAULT 0,
    gst_total NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    amt_received NUMERIC(12,2) NOT NULL DEFAULT 0,
    balance_due NUMERIC(12,2) NOT NULL DEFAULT 0,
    payment_status TEXT NOT NULL DEFAULT 'Pending',
    remarks TEXT,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS invoice_items (
    id SERIAL PRIMARY KEY,
    invoice_id INTEGER NOT NULL,
    item TEXT NOT NULL,
    qty NUMERIC(10,2) NOT NULL,
    unit_rate NUMERIC(12,2) NOT NULL,
    price NUMERIC(12,2) NOT NULL DEFAULT 0,
    gst_rate NUMERIC(5,2) NOT NULL DEFAULT 18,
    gst_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    total NUMERIC(12,2) NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS production_items (
    id SERIAL PRIMARY KEY,
    order_no TEXT NOT NULL,
    product TEXT NOT NULL,
    qty_to_produce NUMERIC(10,2) NOT NULL,
    production_start TEXT,
    expected_end TEXT,
    completion_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'NotStarted',
    remarks TEXT,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS dispatch_items (
    id SERIAL PRIMARY KEY,
    order_id INTEGER,
    dispatch_date TEXT,
    order_no TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    product TEXT NOT NULL,
    qty_dispatched NUMERIC(10,2) NOT NULL,
    vehicle_transporter TEXT,
    lr_docket_no TEXT,
    delivery_status TEXT NOT NULL DEFAULT 'Pending',
    remarks TEXT,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id SERIAL PRIMARY KEY,
    date TEXT NOT NULL,
    category TEXT NOT NULL,
    company TEXT,
    inv_no TEXT,
    description TEXT,
    amount NUMERIC(12,2) NOT NULL,
    paid_by TEXT,
    remarks TEXT,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS vendor_ledger (
    id SERIAL PRIMARY KEY,
    date TEXT,
    vendor_name TEXT NOT NULL,
    gst_number TEXT,
    bill_no TEXT,
    item_purchased TEXT,
    qty NUMERIC(10,2),
    unit TEXT,
    rate NUMERIC(12,2),
    bill_amt NUMERIC(12,2) NOT NULL,
    amt_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
    balance_due NUMERIC(12,2) NOT NULL DEFAULT 0,
    due_date TEXT,
    days_overdue INTEGER,
    payment_status TEXT NOT NULL DEFAULT 'Pending',
    gst_rate NUMERIC(5,2),
    gst_amount NUMERIC(12,2),
    transaction_type TEXT NOT NULL DEFAULT 'Local',
    remarks TEXT,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS gst_entries (
    id SERIAL PRIMARY KEY,
    entry_type TEXT NOT NULL,
    invoice_no TEXT NOT NULL,
    date TEXT,
    month INTEGER,
    customer_vendor TEXT NOT NULL,
    transaction_type TEXT NOT NULL DEFAULT 'Local',
    taxable_amount NUMERIC(12,2) NOT NULL,
    gst_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
    cgst NUMERIC(12,2) NOT NULL DEFAULT 0,
    sgst NUMERIC(12,2) NOT NULL DEFAULT 0,
    igst NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_gst NUMERIC(12,2) NOT NULL DEFAULT 0,
    invoice_total NUMERIC(12,2) NOT NULL DEFAULT 0,
    remarks TEXT,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS spare_parts (
    id SERIAL PRIMARY KEY,
    part_name TEXT NOT NULL,
    category TEXT NOT NULL,
    in_stock NUMERIC(10,2) NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT 'pcs',
    alert_at NUMERIC(10,2) NOT NULL DEFAULT 5,
    supplier TEXT,
    rate NUMERIC(12,2) NOT NULL DEFAULT 0,
    gst_percent NUMERIC(5,2) NOT NULL DEFAULT 18,
    remarks TEXT,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS csv_import_logs (
    id SERIAL PRIMARY KEY,
    imported_at TIMESTAMP DEFAULT NOW() NOT NULL,
    rows INTEGER NOT NULL DEFAULT 0,
    new_count INTEGER NOT NULL DEFAULT 0,
    updated_count INTEGER NOT NULL DEFAULT 0,
    note TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS machines (
    id SERIAL PRIMARY KEY,
    machine_name TEXT NOT NULL,
    machine_type TEXT,
    model TEXT,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'Active',
    notes TEXT,
    created_by TEXT,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS machine_bom (
    id SERIAL PRIMARY KEY,
    machine_id INTEGER NOT NULL,
    spare_part_id INTEGER NOT NULL,
    qty NUMERIC(10,4) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS machine_expenses (
    id SERIAL PRIMARY KEY,
    machine_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    amount NUMERIC(12,2) NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS stock_activity (
    id SERIAL PRIMARY KEY,
    action_type TEXT NOT NULL,
    part_id INTEGER,
    part_name TEXT NOT NULL,
    quantity NUMERIC(10,2) NOT NULL DEFAULT 0,
    previous_stock NUMERIC(10,2) NOT NULL DEFAULT 0,
    new_stock NUMERIC(10,2) NOT NULL DEFAULT 0,
    performed_by TEXT,
    remarks TEXT,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS role_permissions (
    id SERIAL PRIMARY KEY,
    role TEXT NOT NULL,
    module_id TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS crm_customers (
    id SERIAL PRIMARY KEY,
    company_name TEXT NOT NULL,
    contact1_name TEXT,
    contact1_phone TEXT,
    contact2_name TEXT,
    contact2_phone TEXT,
    location TEXT,
    address TEXT,
    requirements TEXT,
    status TEXT NOT NULL DEFAULT 'Cold',
    follow_up_date TEXT,
    no_follow_up BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS crm_communications (
    id SERIAL PRIMARY KEY,
    customer_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    notes TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS hr_employees (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT,
    monthly_salary NUMERIC(12,2) NOT NULL,
    date_of_joining DATE,
    last_working_day DATE,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS hr_salary_increments (
    id SERIAL PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE RESTRICT,
    effective_date DATE NOT NULL,
    monthly_salary NUMERIC(12,2) NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS hr_salary_increments_employee_date_unique ON hr_salary_increments (employee_id, effective_date)`,
  `CREATE INDEX IF NOT EXISTS hr_salary_increments_effective_date_idx ON hr_salary_increments (effective_date)`,
  `CREATE TABLE IF NOT EXISTS hr_payroll (
    id SERIAL PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE RESTRICT,
    month DATE NOT NULL,
    monthly_salary_snapshot NUMERIC(12,2),
    prorated_salary_snapshot NUMERIC(12,2),
    absent_days INTEGER NOT NULL DEFAULT 0,
    overtime_hours NUMERIC(8,2) NOT NULL DEFAULT 0,
    other_expenses NUMERIC(12,2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS hr_payroll_employee_month_unique ON hr_payroll (employee_id, month)`,
  `CREATE INDEX IF NOT EXISTS hr_payroll_month_idx ON hr_payroll (month)`,
  `CREATE TABLE IF NOT EXISTS hr_salary_payments (
    id SERIAL PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE RESTRICT,
    month DATE NOT NULL,
    payment_date DATE NOT NULL,
    amount NUMERIC(12,2) NOT NULL,
    payment_type TEXT NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS hr_salary_payments_employee_month_idx ON hr_salary_payments (employee_id, month)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    sess TEXT NOT NULL,
    expire TIMESTAMP NOT NULL
  )`,
];

async function seedSampleData() {
  function invTotals(items: Array<{ qty: number; unitRate: number; gstRate: number }>) {
    let sub = 0;
    let gst = 0;
    const lines = items.map((it) => {
      const price = it.qty * it.unitRate;
      const gstAmt = (price * it.gstRate) / 100;
      sub += price;
      gst += gstAmt;
      return { price, gstAmt, total: price + gstAmt };
    });
    return { sub, gst, total: sub + gst, lines };
  }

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

  await db.insert(productionItemsTable).values([
    { orderNo: "EST-000152", product: "AVND50", qtyToProduce: "1", productionStart: "2026-06-25", expectedEnd: "2026-07-05", completionPct: "40", status: "InProgress", remarks: null },
    { orderNo: "EST-000153", product: "SND50", qtyToProduce: "2", productionStart: "2026-06-28", expectedEnd: "2026-07-10", completionPct: "25", status: "InProgress", remarks: null },
    { orderNo: "EST-000155", product: "SND100", qtyToProduce: "3", productionStart: "2026-06-20", expectedEnd: "2026-07-20", completionPct: "60", status: "InProgress", remarks: "Assembly in progress" },
    { orderNo: "EST-000150", product: "Napkin Machine", qtyToProduce: "2", productionStart: "2026-06-10", expectedEnd: "2026-06-30", completionPct: "100", status: "Completed", remarks: null },
  ]);

  await db.insert(dispatchItemsTable).values([
    { dispatchDate: "2026-06-30", orderNo: "EST-000150", customerName: "Green Valley Hospital", product: "Napkin Machine", qtyDispatched: "2", vehicleTransporter: "Gati Logistics", lrDocketNo: "LR-2026-0087", deliveryStatus: "Delivered", remarks: null },
  ]);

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
  ]);

  await db.insert(vendorLedgerTable).values([
    { date: "2026-06-01", vendorName: "Maa Vaishno Trading Co.", billNo: "MV-101", itemPurchased: "Steel sheets 10mm", qty: "50", unit: "sheets", rate: "1700", billAmt: "85000", amtPaid: "85000", balanceDue: "0", dueDate: "2026-06-15", paymentStatus: "Paid" },
    { date: "2026-06-05", vendorName: "Dishank Asso", billNo: "DA-228", itemPurchased: "Aluminum rods", qty: "120", unit: "kg", rate: "350", billAmt: "42000", amtPaid: "20000", balanceDue: "22000", dueDate: "2026-07-05", paymentStatus: "Partial" },
    { date: "2026-06-18", vendorName: "Maa Vaishno Trading Co.", billNo: "MV-115", itemPurchased: "Stainless steel", qty: "30", unit: "sheets", rate: "2100", billAmt: "63000", amtPaid: "0", balanceDue: "63000", dueDate: "2026-07-18", paymentStatus: "Pending" },
    { date: "2026-06-10", vendorName: "Gati Logistics", billNo: "GL-554", itemPurchased: "Freight charges", billAmt: "8500", amtPaid: "8500", balanceDue: "0", dueDate: "2026-06-20", paymentStatus: "Paid" },
  ]);

  await db.insert(gstEntriesTable).values([
    { entryType: "SALES", invoiceNo: "INV-2026-001", date: "2026-06-01", month: 6, customerVendor: "Shivani Solar System", transactionType: "Local", taxableAmount: "230000", gstRate: "18", cgst: "20700", sgst: "20700", igst: "0", totalGst: "41400", invoiceTotal: "271400" },
    { entryType: "SALES", invoiceNo: "INV-2026-002", date: "2026-06-10", month: 6, customerVendor: "Arogya Sandhan Santoshpur", transactionType: "Interstate", taxableAmount: "290000", gstRate: "18", cgst: "0", sgst: "0", igst: "52200", totalGst: "52200", invoiceTotal: "342200" },
    { entryType: "PURCHASE", invoiceNo: "MV-101", date: "2026-06-01", month: 6, customerVendor: "Maa Vaishno Trading Co.", transactionType: "Local", taxableAmount: "85000", gstRate: "18", cgst: "7650", sgst: "7650", igst: "0", totalGst: "15300", invoiceTotal: "100300" },
    { entryType: "PURCHASE", invoiceNo: "DA-228", date: "2026-06-05", month: 6, customerVendor: "Dishank Asso", transactionType: "Local", taxableAmount: "42000", gstRate: "18", cgst: "3780", sgst: "3780", igst: "0", totalGst: "7560", invoiceTotal: "49560" },
  ]);
}

export async function bootstrapDatabase(): Promise<void> {
  await waitForDb();
  logger.info(
    { mode: isEmbeddedDb ? "embedded-pglite" : "postgres" },
    "Initializing database schema...",
  );

  for (const stmt of SCHEMA_STATEMENTS) {
    await db.execute(sql.raw(stmt));
  }

  // Seed default users only if users table is empty
  const existingUsers = await db.select({ id: usersTable.id }).from(usersTable).limit(1);
  if (existingUsers.length === 0) {
    await db.insert(usersTable).values([
      { username: "admin", passwordHash: await bcrypt.hash("admin123", 10), name: "Admin User", role: "admin" },
      { username: "accounts", passwordHash: await bcrypt.hash("accounts123", 10), name: "Accounts Team", role: "accounts" },
      { username: "production", passwordHash: await bcrypt.hash("production123", 10), name: "Production Team", role: "production" },
      { username: "sales", passwordHash: await bcrypt.hash("sales123", 10), name: "Sales Team", role: "sales" },
    ]).onConflictDoNothing();
    logger.info("Seeded default team accounts (admin, accounts, production, sales)");
  }

  // Seed default role permissions only if table is empty
  const existingPerms = await db.select({ id: rolePermissionsTable.id }).from(rolePermissionsTable).limit(1);
  if (existingPerms.length === 0) {
    await db.insert(rolePermissionsTable).values(DEFAULT_PERMISSIONS);
    logger.info("Seeded default role permissions");
  }

  // Seed sample ERP records on brand-new database unless explicitly disabled
  if (process.env.SEED_SAMPLE_DATA !== "false") {
    const existingOrders = await db.select({ id: ordersTable.id }).from(ordersTable).limit(1);
    if (existingOrders.length === 0) {
      await seedSampleData();
      logger.info("Seeded initial ERP sample data");
    }
  }

  logger.info("Database ready");
}
