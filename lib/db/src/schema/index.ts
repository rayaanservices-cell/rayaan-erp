import {
  pgTable,
  serial,
  text,
  integer,
  numeric,
  timestamp,
  boolean,
  date,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// ---- Users ----
export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default("production"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const insertUserSchema = createInsertSchema(usersTable).omit({ id: true, createdAt: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;

// ---- Orders (header only) ----
export const ordersTable = pgTable("orders", {
  id: serial("id").primaryKey(),
  priority: integer("priority"),
  orderNo: text("order_no"),
  customerName: text("customer_name").notNull(),
  expectedDeliveryDate: text("expected_delivery_date"),
  orderReceived: text("order_received").notNull().default("No"),
  advanceReceived: text("advance_received").notNull().default("No"),
  status: text("status").notNull().default("Pending"),
  stockDeducted: boolean("stock_deducted").notNull().default(false),
  remarks: text("remarks"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type Order = typeof ordersTable.$inferSelect;

// ---- Order Items (one per product/stage row) ----
export const orderItemsTable = pgTable("order_items", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull(),
  product: text("product").notNull(),
  machineId: integer("machine_id"),
  qty: numeric("qty", { precision: 10, scale: 2 }).notNull(),
  cutting: numeric("cutting", { precision: 10, scale: 2 }),
  fabrication: numeric("fabrication", { precision: 10, scale: 2 }),
  painting: numeric("painting", { precision: 10, scale: 2 }),
  assembly: numeric("assembly", { precision: 10, scale: 2 }),
  delivery: numeric("delivery", { precision: 10, scale: 2 }),
  remarks: text("remarks"),
});
export type OrderItem = typeof orderItemsTable.$inferSelect;

// ---- Customer Invoices (header) ----
export const customerPaymentsTable = pgTable("customer_payments", {
  id: serial("id").primaryKey(),
  invoiceNo: text("invoice_no").notNull(),
  customerName: text("customer_name").notNull(),
  gstNumber: text("gst_number"),
  invoiceDate: text("invoice_date"),
  dueDate: text("due_date"),
  subTotal: numeric("sub_total", { precision: 12, scale: 2 }).notNull().default("0"),
  gstTotal: numeric("gst_total", { precision: 12, scale: 2 }).notNull().default("0"),
  totalAmount: numeric("total_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  amtReceived: numeric("amt_received", { precision: 12, scale: 2 }).notNull().default("0"),
  balanceDue: numeric("balance_due", { precision: 12, scale: 2 }).notNull().default("0"),
  paymentStatus: text("payment_status").notNull().default("Pending"),
  remarks: text("remarks"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type CustomerPayment = typeof customerPaymentsTable.$inferSelect;

// ---- Invoice Line Items ----
export const invoiceItemsTable = pgTable("invoice_items", {
  id: serial("id").primaryKey(),
  invoiceId: integer("invoice_id").notNull(),
  item: text("item").notNull(),
  qty: numeric("qty", { precision: 10, scale: 2 }).notNull(),
  unitRate: numeric("unit_rate", { precision: 12, scale: 2 }).notNull(),
  price: numeric("price", { precision: 12, scale: 2 }).notNull().default("0"),
  gstRate: numeric("gst_rate", { precision: 5, scale: 2 }).notNull().default("18"),
  gstAmount: numeric("gst_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  total: numeric("total", { precision: 12, scale: 2 }).notNull().default("0"),
});
export type InvoiceItem = typeof invoiceItemsTable.$inferSelect;

// ---- Production Items ----
export const productionItemsTable = pgTable("production_items", {
  id: serial("id").primaryKey(),
  orderNo: text("order_no").notNull(),
  product: text("product").notNull(),
  qtyToProduce: numeric("qty_to_produce", { precision: 10, scale: 2 }).notNull(),
  productionStart: text("production_start"),
  expectedEnd: text("expected_end"),
  completionPct: numeric("completion_pct", { precision: 5, scale: 2 }).notNull().default("0"),
  status: text("status").notNull().default("NotStarted"),
  remarks: text("remarks"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type ProductionItem = typeof productionItemsTable.$inferSelect;

// ---- Dispatch Items ----
export const dispatchItemsTable = pgTable("dispatch_items", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id"),
  dispatchDate: text("dispatch_date"),
  orderNo: text("order_no").notNull(),
  customerName: text("customer_name").notNull(),
  product: text("product").notNull(),
  qtyDispatched: numeric("qty_dispatched", { precision: 10, scale: 2 }).notNull(),
  vehicleTransporter: text("vehicle_transporter"),
  lrDocketNo: text("lr_docket_no"),
  deliveryStatus: text("delivery_status").notNull().default("Pending"),
  remarks: text("remarks"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type DispatchItem = typeof dispatchItemsTable.$inferSelect;

// ---- Expenses ----
export const expensesTable = pgTable("expenses", {
  id: serial("id").primaryKey(),
  date: text("date").notNull(),
  category: text("category").notNull(),
  company: text("company"),
  invNo: text("inv_no"),
  description: text("description"),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  paidBy: text("paid_by"),
  remarks: text("remarks"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type Expense = typeof expensesTable.$inferSelect;

// ---- Vendor Ledger ----
export const vendorLedgerTable = pgTable("vendor_ledger", {
  id: serial("id").primaryKey(),
  date: text("date"),
  vendorName: text("vendor_name").notNull(),
  gstNumber: text("gst_number"),
  billNo: text("bill_no"),
  itemPurchased: text("item_purchased"),
  qty: numeric("qty", { precision: 10, scale: 2 }),
  unit: text("unit"),
  rate: numeric("rate", { precision: 12, scale: 2 }),
  billAmt: numeric("bill_amt", { precision: 12, scale: 2 }).notNull(),
  amtPaid: numeric("amt_paid", { precision: 12, scale: 2 }).notNull().default("0"),
  balanceDue: numeric("balance_due", { precision: 12, scale: 2 }).notNull().default("0"),
  dueDate: text("due_date"),
  daysOverdue: integer("days_overdue"),
  paymentStatus: text("payment_status").notNull().default("Pending"),
  gstRate: numeric("gst_rate", { precision: 5, scale: 2 }),
  gstAmount: numeric("gst_amount", { precision: 12, scale: 2 }),
  transactionType: text("transaction_type").notNull().default("Local"),
  remarks: text("remarks"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type VendorLedger = typeof vendorLedgerTable.$inferSelect;

// ---- GST Register ----
export const gstEntriesTable = pgTable("gst_entries", {
  id: serial("id").primaryKey(),
  entryType: text("entry_type").notNull(),
  invoiceNo: text("invoice_no").notNull(),
  date: text("date"),
  month: integer("month"),
  customerVendor: text("customer_vendor").notNull(),
  transactionType: text("transaction_type").notNull().default("Local"),
  taxableAmount: numeric("taxable_amount", { precision: 12, scale: 2 }).notNull(),
  gstRate: numeric("gst_rate", { precision: 5, scale: 2 }).notNull().default("0"),
  cgst: numeric("cgst", { precision: 12, scale: 2 }).notNull().default("0"),
  sgst: numeric("sgst", { precision: 12, scale: 2 }).notNull().default("0"),
  igst: numeric("igst", { precision: 12, scale: 2 }).notNull().default("0"),
  totalGst: numeric("total_gst", { precision: 12, scale: 2 }).notNull().default("0"),
  invoiceTotal: numeric("invoice_total", { precision: 12, scale: 2 }).notNull().default("0"),
  remarks: text("remarks"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type GstEntry = typeof gstEntriesTable.$inferSelect;

// ---- Spare Parts ----
export const sparePartsTable = pgTable("spare_parts", {
  id: serial("id").primaryKey(),
  partName: text("part_name").notNull(),
  category: text("category").notNull(),
  inStock: numeric("in_stock", { precision: 10, scale: 2 }).notNull().default("0"),
  unit: text("unit").notNull().default("pcs"),
  alertAt: numeric("alert_at", { precision: 10, scale: 2 }).notNull().default("5"),
  supplier: text("supplier"),
  rate: numeric("rate", { precision: 12, scale: 2 }).notNull().default("0"),
  gstPercent: numeric("gst_percent", { precision: 5, scale: 2 }).notNull().default("18"),
  remarks: text("remarks"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ---- CSV Import Logs ----
export const csvImportLogsTable = pgTable("csv_import_logs", {
  id: serial("id").primaryKey(),
  importedAt: timestamp("imported_at").defaultNow().notNull(),
  rows: integer("rows").notNull().default(0),
  newCount: integer("new_count").notNull().default(0),
  updatedCount: integer("updated_count").notNull().default(0),
  note: text("note"),
});
export type SparePart = typeof sparePartsTable.$inferSelect;

// ---- Machines ----
export const machinesTable = pgTable("machines", {
  id: serial("id").primaryKey(),
  machineName: text("machine_name").notNull(),
  machineType: text("machine_type"),
  model: text("model"),
  description: text("description"),
  status: text("status").notNull().default("Active"),
  notes: text("notes"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type Machine = typeof machinesTable.$inferSelect;

// ---- Machine BOM (Bill of Materials) ----
export const machineBomTable = pgTable("machine_bom", {
  id: serial("id").primaryKey(),
  machineId: integer("machine_id").notNull(),
  sparePartId: integer("spare_part_id").notNull(),
  qty: numeric("qty", { precision: 10, scale: 4 }).notNull().default("1"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type MachineBom = typeof machineBomTable.$inferSelect;

// ---- Machine Additional Expenses (per unit) ----
export const machineExpensesTable = pgTable("machine_expenses", {
  id: serial("id").primaryKey(),
  machineId: integer("machine_id").notNull(),
  name: text("name").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull().default("0"),
});
export type MachineExpense = typeof machineExpensesTable.$inferSelect;

// ---- Stock Activity ----
export const stockActivityTable = pgTable("stock_activity", {
  id: serial("id").primaryKey(),
  actionType: text("action_type").notNull(),
  partId: integer("part_id"),
  partName: text("part_name").notNull(),
  quantity: numeric("quantity", { precision: 10, scale: 2 }).notNull().default("0"),
  previousStock: numeric("previous_stock", { precision: 10, scale: 2 }).notNull().default("0"),
  newStock: numeric("new_stock", { precision: 10, scale: 2 }).notNull().default("0"),
  performedBy: text("performed_by"),
  remarks: text("remarks"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type StockActivity = typeof stockActivityTable.$inferSelect;

// ---- Role Permissions ----
// Each row = (role, moduleId) pair meaning that role can access that module.
// Table is seeded from defaults on first API call if empty.
export const rolePermissionsTable = pgTable("role_permissions", {
  id: serial("id").primaryKey(),
  role: text("role").notNull(),
  moduleId: text("module_id").notNull(),
});
export type RolePermission = typeof rolePermissionsTable.$inferSelect;

// ---- CRM Customers ----
export const crmCustomersTable = pgTable("crm_customers", {
  id: serial("id").primaryKey(),
  companyName: text("company_name").notNull(),
  contact1Name: text("contact1_name"),
  contact1Phone: text("contact1_phone"),
  contact2Name: text("contact2_name"),
  contact2Phone: text("contact2_phone"),
  location: text("location"),
  address: text("address"),
  requirements: text("requirements"),
  status: text("status").notNull().default("Cold"), // Hot | Warm | Current | Cold | Lost
  followUpDate: text("follow_up_date"), // ISO date string e.g. "2024-08-15", nullable
  noFollowUp: boolean("no_follow_up").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export type CrmCustomer = typeof crmCustomersTable.$inferSelect;

// ---- CRM Communications ----
export const crmCommunicationsTable = pgTable("crm_communications", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id").notNull(),
  date: text("date").notNull(), // ISO date string e.g. "2024-07-30"
  notes: text("notes").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type CrmCommunication = typeof crmCommunicationsTable.$inferSelect;

// ---- HR: Employee master data ----
export const hrEmployeesTable = pgTable("hr_employees", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone"),
  monthlySalary: numeric("monthly_salary", { precision: 12, scale: 2 }).notNull(),
  dateOfJoining: date("date_of_joining", { mode: "string" }),
  lastWorkingDay: date("last_working_day", { mode: "string" }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertHrEmployeeSchema = createInsertSchema(hrEmployeesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertHrEmployee = z.infer<typeof insertHrEmployeeSchema>;
export type HrEmployee = typeof hrEmployeesTable.$inferSelect;

// ---- HR: Effective-dated salary increments ----
export const hrSalaryIncrementsTable = pgTable(
  "hr_salary_increments",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => hrEmployeesTable.id, { onDelete: "restrict" }),
    effectiveDate: date("effective_date", { mode: "string" }).notNull(),
    monthlySalary: numeric("monthly_salary", { precision: 12, scale: 2 }).notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    employeeEffectiveDateUnique: uniqueIndex("hr_salary_increments_employee_date_unique").on(
      table.employeeId,
      table.effectiveDate,
    ),
    effectiveDateIndex: index("hr_salary_increments_effective_date_idx").on(table.effectiveDate),
  }),
);

// ---- HR: Per-employee monthly absence and overtime settings ----
export const hrPayrollTable = pgTable(
  "hr_payroll",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => hrEmployeesTable.id, { onDelete: "restrict" }),
    month: date("month", { mode: "string" }).notNull(),
    monthlySalarySnapshot: numeric("monthly_salary_snapshot", { precision: 12, scale: 2 }),
    proratedSalarySnapshot: numeric("prorated_salary_snapshot", { precision: 12, scale: 2 }),
    absentDays: integer("absent_days").notNull().default(0),
    overtimeHours: numeric("overtime_hours", { precision: 8, scale: 2 })
      .notNull()
      .default("0"),
    otherExpenses: numeric("other_expenses", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    employeeMonthUnique: uniqueIndex("hr_payroll_employee_month_unique").on(
      table.employeeId,
      table.month,
    ),
    monthIndex: index("hr_payroll_month_idx").on(table.month),
  }),
);
export const insertHrPayrollSchema = createInsertSchema(hrPayrollTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertHrPayroll = z.infer<typeof insertHrPayrollSchema>;
export type HrPayroll = typeof hrPayrollTable.$inferSelect;

// ---- HR: Dated advance, partial, and salary payments ----
export const hrSalaryPaymentsTable = pgTable(
  "hr_salary_payments",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => hrEmployeesTable.id, { onDelete: "restrict" }),
    month: date("month", { mode: "string" }).notNull(),
    paymentDate: date("payment_date", { mode: "string" }).notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    paymentType: text("payment_type").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    employeeMonthIndex: index("hr_salary_payments_employee_month_idx").on(
      table.employeeId,
      table.month,
    ),
  }),
);
export const insertHrSalaryPaymentSchema = createInsertSchema(hrSalaryPaymentsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertHrSalaryPayment = z.infer<typeof insertHrSalaryPaymentSchema>;
export type HrSalaryPayment = typeof hrSalaryPaymentsTable.$inferSelect;

// ---- Sessions ----
export const sessionsTable = pgTable("sessions", {
  sid: text("sid").primaryKey(),
  sess: text("sess").notNull(),
  expire: timestamp("expire").notNull(),
});
