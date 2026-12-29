import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import {
  db,
  ordersTable,
  orderItemsTable,
  productionItemsTable,
  dispatchItemsTable,
  customerPaymentsTable,
  invoiceItemsTable,
  expensesTable,
  vendorLedgerTable,
  gstEntriesTable,
  sparePartsTable,
  machinesTable,
  machineBomTable,
  machineExpensesTable,
  stockActivityTable,
  crmCustomersTable,
  crmCommunicationsTable,
  hrEmployeesTable,
  hrSalaryIncrementsTable,
  hrPayrollTable,
  hrSalaryPaymentsTable,
  rolePermissionsTable,
} from "@workspace/db";
import { requireAdmin } from "../middlewares/auth";
import { broadcastChange } from "../lib/realtime";

const router: IRouter = Router();

// ─── coercion helpers ─────────────────────────────────────────────────────────

function optStr(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  return String(v);
}

function reqStr(v: unknown, fallback = ""): string {
  if (v === undefined || v === null) return fallback;
  return String(v);
}

function numStr(v: unknown, fallback = "0"): string {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : fallback;
}

function optNumStr(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : null;
}

function optInt(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function reqInt(v: unknown, fallback = 0): number {
  const n = optInt(v);
  return n ?? fallback;
}

function boolVal(v: unknown, fallback = false): boolean {
  if (typeof v === "boolean") return v;
  if (v === undefined || v === null || v === "") return fallback;
  const s = String(v).trim().toLowerCase();
  return s === "true" || s === "1" || s === "yes";
}

function tsDate(v: unknown): Date {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v;
  if (v !== undefined && v !== null && v !== "") {
    const d = new Date(String(v));
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

async function insertChunked<T>(
  tx: any,
  table: any,
  rows: T[],
  chunkSize = 100,
): Promise<void> {
  for (let i = 0; i < rows.length; i += chunkSize) {
    await tx.insert(table).values(rows.slice(i, i + chunkSize));
  }
}

const SEQUENCE_TABLES = [
  "orders",
  "order_items",
  "production_items",
  "dispatch_items",
  "customer_payments",
  "invoice_items",
  "expenses",
  "vendor_ledger",
  "gst_entries",
  "spare_parts",
  "machines",
  "machine_bom",
  "machine_expenses",
  "stock_activity",
  "crm_customers",
  "crm_communications",
  "hr_employees",
  "hr_salary_increments",
  "hr_payroll",
  "hr_salary_payments",
  "role_permissions",
];

function arr(body: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const v = body[key];
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
}

/**
 * POST /api/restore-workbook
 * Admin-only atomic restore of all operational tables from a full Rayaan ERP
 * workbook (e.g. Replit export `Rayaan-ERP-All-Data-*.xlsx`). Preserves exact
 * IDs, foreign keys, timestamps, and resets all SERIAL sequences.
 * Existing `users` accounts and passwords are left untouched.
 */
router.post("/restore-workbook", requireAdmin, async (req, res): Promise<void> => {
  const body = (req.body ?? {}) as Record<string, unknown>;

  const orders = arr(body, "orders");
  const orderItems = arr(body, "orderItems");
  const production = arr(body, "production");
  const dispatch = arr(body, "dispatch");
  const customerPayments = arr(body, "customerPayments");
  const invoiceItems = arr(body, "invoiceItems");
  const expenses = arr(body, "expenses");
  const vendorLedger = arr(body, "vendorLedger");
  const gstEntries = arr(body, "gstEntries");
  const spareParts = arr(body, "spareParts");
  const machines = arr(body, "machines");
  const machineBom = arr(body, "machineBom");
  const machineExpenses = arr(body, "machineExpenses");
  const stockActivity = arr(body, "stockActivity");
  const crmCustomers = arr(body, "crmCustomers");
  const crmComms = arr(body, "crmCommunications");
  const hrEmployees = arr(body, "hrEmployees");
  const hrIncrements = arr(body, "hrSalaryIncrements");
  const hrPayroll = arr(body, "hrPayroll");
  const hrPayments = arr(body, "hrSalaryPayments");
  const rolePermissions = arr(body, "rolePermissions");

  const totalIncoming =
    orders.length +
    orderItems.length +
    production.length +
    dispatch.length +
    customerPayments.length +
    invoiceItems.length +
    expenses.length +
    vendorLedger.length +
    gstEntries.length +
    spareParts.length +
    machines.length +
    machineBom.length +
    machineExpenses.length +
    stockActivity.length +
    crmCustomers.length +
    crmComms.length +
    hrEmployees.length +
    hrIncrements.length +
    hrPayroll.length +
    hrPayments.length +
    rolePermissions.length;

  if (totalIncoming === 0) {
    res.status(400).json({ error: "Workbook contains no recognized operational rows." });
    return;
  }

  try {
    await db.transaction(async (tx) => {
      // Delete child tables before parent tables (respecting HR foreign keys)
      await tx.delete(hrSalaryPaymentsTable);
      await tx.delete(hrPayrollTable);
      await tx.delete(hrSalaryIncrementsTable);
      await tx.delete(hrEmployeesTable);
      await tx.delete(crmCommunicationsTable);
      await tx.delete(crmCustomersTable);
      await tx.delete(stockActivityTable);
      await tx.delete(machineExpensesTable);
      await tx.delete(machineBomTable);
      await tx.delete(machinesTable);
      await tx.delete(sparePartsTable);
      await tx.delete(gstEntriesTable);
      await tx.delete(vendorLedgerTable);
      await tx.delete(expensesTable);
      await tx.delete(invoiceItemsTable);
      await tx.delete(customerPaymentsTable);
      await tx.delete(dispatchItemsTable);
      await tx.delete(productionItemsTable);
      await tx.delete(orderItemsTable);
      await tx.delete(ordersTable);
      if (rolePermissions.length > 0) {
        await tx.delete(rolePermissionsTable);
      }

      if (orders.length > 0) {
        await insertChunked(
          tx,
          ordersTable,
          orders.map((r) => ({
            id: reqInt(r.id),
            priority: optInt(r.priority),
            orderNo: optStr(r.orderNo),
            customerName: reqStr(r.customerName),
            expectedDeliveryDate: optStr(r.expectedDeliveryDate),
            orderReceived: reqStr(r.orderReceived, "No"),
            advanceReceived: reqStr(r.advanceReceived, "No"),
            status: reqStr(r.status, "Pending"),
            stockDeducted: boolVal(r.stockDeducted, false),
            remarks: optStr(r.remarks),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (orderItems.length > 0) {
        await insertChunked(
          tx,
          orderItemsTable,
          orderItems.map((r) => ({
            id: reqInt(r.id),
            orderId: reqInt(r.orderId),
            product: reqStr(r.product),
            machineId: optInt(r.machineId),
            qty: numStr(r.qty, "0"),
            cutting: optNumStr(r.cutting),
            fabrication: optNumStr(r.fabrication),
            painting: optNumStr(r.painting),
            assembly: optNumStr(r.assembly),
            delivery: optNumStr(r.delivery),
            remarks: optStr(r.remarks),
          })),
        );
      }

      if (production.length > 0) {
        await insertChunked(
          tx,
          productionItemsTable,
          production.map((r) => ({
            id: reqInt(r.id),
            orderNo: reqStr(r.orderNo),
            product: reqStr(r.product),
            qtyToProduce: numStr(r.qtyToProduce, "0"),
            productionStart: optStr(r.productionStart),
            expectedEnd: optStr(r.expectedEnd),
            completionPct: numStr(r.completionPct, "0"),
            status: reqStr(r.status, "NotStarted"),
            remarks: optStr(r.remarks),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (dispatch.length > 0) {
        await insertChunked(
          tx,
          dispatchItemsTable,
          dispatch.map((r) => ({
            id: reqInt(r.id),
            orderId: optInt(r.orderId),
            dispatchDate: optStr(r.dispatchDate),
            orderNo: reqStr(r.orderNo),
            customerName: reqStr(r.customerName),
            product: reqStr(r.product),
            qtyDispatched: numStr(r.qtyDispatched, "0"),
            vehicleTransporter: optStr(r.vehicleTransporter),
            lrDocketNo: optStr(r.lrDocketNo),
            deliveryStatus: reqStr(r.deliveryStatus, "Pending"),
            remarks: optStr(r.remarks),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (customerPayments.length > 0) {
        await insertChunked(
          tx,
          customerPaymentsTable,
          customerPayments.map((r) => ({
            id: reqInt(r.id),
            invoiceNo: reqStr(r.invoiceNo),
            customerName: reqStr(r.customerName),
            gstNumber: optStr(r.gstNumber),
            invoiceDate: optStr(r.invoiceDate),
            dueDate: optStr(r.dueDate),
            subTotal: numStr(r.subTotal, "0"),
            gstTotal: numStr(r.gstTotal, "0"),
            totalAmount: numStr(r.totalAmount, "0"),
            amtReceived: numStr(r.amtReceived, "0"),
            balanceDue: numStr(r.balanceDue, "0"),
            paymentStatus: reqStr(r.paymentStatus, "Pending"),
            remarks: optStr(r.remarks),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (invoiceItems.length > 0) {
        await insertChunked(
          tx,
          invoiceItemsTable,
          invoiceItems.map((r) => ({
            id: reqInt(r.id),
            invoiceId: reqInt(r.invoiceId),
            item: reqStr(r.item),
            qty: numStr(r.qty, "0"),
            unitRate: numStr(r.unitRate, "0"),
            price: numStr(r.price, "0"),
            gstRate: numStr(r.gstRate, "18"),
            gstAmount: numStr(r.gstAmount, "0"),
            total: numStr(r.total, "0"),
          })),
        );
      }

      if (expenses.length > 0) {
        await insertChunked(
          tx,
          expensesTable,
          expenses.map((r) => ({
            id: reqInt(r.id),
            date: reqStr(r.date),
            category: reqStr(r.category),
            company: optStr(r.company),
            invNo: optStr(r.invNo),
            description: optStr(r.description),
            amount: numStr(r.amount, "0"),
            paidBy: optStr(r.paidBy),
            remarks: optStr(r.remarks),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (vendorLedger.length > 0) {
        await insertChunked(
          tx,
          vendorLedgerTable,
          vendorLedger.map((r) => ({
            id: reqInt(r.id),
            date: optStr(r.date),
            vendorName: reqStr(r.vendorName),
            gstNumber: optStr(r.gstNumber),
            billNo: optStr(r.billNo),
            itemPurchased: optStr(r.itemPurchased),
            qty: optNumStr(r.qty),
            unit: optStr(r.unit),
            rate: optNumStr(r.rate),
            billAmt: numStr(r.billAmt, "0"),
            amtPaid: numStr(r.amtPaid, "0"),
            balanceDue: numStr(r.balanceDue, "0"),
            dueDate: optStr(r.dueDate),
            daysOverdue: optInt(r.daysOverdue),
            paymentStatus: reqStr(r.paymentStatus, "Pending"),
            gstRate: optNumStr(r.gstRate),
            gstAmount: optNumStr(r.gstAmount),
            transactionType: reqStr(r.transactionType, "Local"),
            remarks: optStr(r.remarks),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (gstEntries.length > 0) {
        await insertChunked(
          tx,
          gstEntriesTable,
          gstEntries.map((r) => ({
            id: reqInt(r.id),
            entryType: reqStr(r.entryType, "SALES"),
            invoiceNo: reqStr(r.invoiceNo),
            date: optStr(r.date),
            month: optInt(r.month),
            customerVendor: reqStr(r.customerVendor),
            transactionType: reqStr(r.transactionType, "Local"),
            taxableAmount: numStr(r.taxableAmount, "0"),
            gstRate: numStr(r.gstRate, "0"),
            cgst: numStr(r.cgst, "0"),
            sgst: numStr(r.sgst, "0"),
            igst: numStr(r.igst, "0"),
            totalGst: numStr(r.totalGst, "0"),
            invoiceTotal: numStr(r.invoiceTotal, "0"),
            remarks: optStr(r.remarks),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (spareParts.length > 0) {
        await insertChunked(
          tx,
          sparePartsTable,
          spareParts.map((r) => ({
            id: reqInt(r.id),
            partName: reqStr(r.partName),
            category: reqStr(r.category, "Other"),
            inStock: numStr(r.inStock, "0"),
            unit: reqStr(r.unit, "pcs"),
            alertAt: numStr(r.alertAt, "5"),
            supplier: optStr(r.supplier),
            rate: numStr(r.rate, "0"),
            gstPercent: numStr(r.gstPercent, "18"),
            remarks: optStr(r.remarks),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (machines.length > 0) {
        await insertChunked(
          tx,
          machinesTable,
          machines.map((r) => ({
            id: reqInt(r.id),
            machineName: reqStr(r.machineName),
            machineType: optStr(r.machineType),
            model: optStr(r.model),
            description: optStr(r.description),
            status: reqStr(r.status, "Active"),
            notes: optStr(r.notes),
            createdBy: optStr(r.createdBy),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (machineBom.length > 0) {
        await insertChunked(
          tx,
          machineBomTable,
          machineBom.map((r) => ({
            id: reqInt(r.id),
            machineId: reqInt(r.machineId),
            sparePartId: reqInt(r.sparePartId),
            qty: numStr(r.qty, "1"),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (machineExpenses.length > 0) {
        await insertChunked(
          tx,
          machineExpensesTable,
          machineExpenses.map((r) => ({
            id: reqInt(r.id),
            machineId: reqInt(r.machineId),
            name: reqStr(r.name),
            amount: numStr(r.amount, "0"),
          })),
        );
      }

      if (stockActivity.length > 0) {
        await insertChunked(
          tx,
          stockActivityTable,
          stockActivity.map((r) => ({
            id: reqInt(r.id),
            actionType: reqStr(r.actionType),
            partId: optInt(r.partId),
            partName: reqStr(r.partName),
            quantity: numStr(r.quantity, "0"),
            previousStock: numStr(r.previousStock, "0"),
            newStock: numStr(r.newStock, "0"),
            performedBy: optStr(r.performedBy),
            remarks: optStr(r.remarks),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (crmCustomers.length > 0) {
        await insertChunked(
          tx,
          crmCustomersTable,
          crmCustomers.map((r) => ({
            id: reqInt(r.id),
            companyName: reqStr(r.companyName),
            contact1Name: optStr(r.contact1Name),
            contact1Phone: optStr(r.contact1Phone),
            contact2Name: optStr(r.contact2Name),
            contact2Phone: optStr(r.contact2Phone),
            location: optStr(r.location),
            address: optStr(r.address),
            requirements: optStr(r.requirements),
            status: reqStr(r.status, "Cold"),
            followUpDate: optStr(r.followUpDate),
            noFollowUp: boolVal(r.noFollowUp, false),
            createdAt: tsDate(r.createdAt),
            updatedAt: tsDate(r.updatedAt),
          })),
        );
      }

      if (crmComms.length > 0) {
        await insertChunked(
          tx,
          crmCommunicationsTable,
          crmComms.map((r) => ({
            id: reqInt(r.id),
            customerId: reqInt(r.customerId),
            date: reqStr(r.date),
            notes: reqStr(r.notes),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (hrEmployees.length > 0) {
        await insertChunked(
          tx,
          hrEmployeesTable,
          hrEmployees.map((r) => ({
            id: reqInt(r.id),
            name: reqStr(r.name),
            phone: optStr(r.phone),
            monthlySalary: numStr(r.monthlySalary, "0"),
            dateOfJoining: optStr(r.dateOfJoining),
            lastWorkingDay: optStr(r.lastWorkingDay),
            isActive: boolVal(r.isActive, true),
            createdAt: tsDate(r.createdAt),
            updatedAt: tsDate(r.updatedAt),
          })),
        );
      }

      if (hrIncrements.length > 0) {
        await insertChunked(
          tx,
          hrSalaryIncrementsTable,
          hrIncrements.map((r) => ({
            id: reqInt(r.id),
            employeeId: reqInt(r.employeeId),
            effectiveDate: reqStr(r.effectiveDate),
            monthlySalary: numStr(r.monthlySalary, "0"),
            note: optStr(r.note),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (hrPayroll.length > 0) {
        await insertChunked(
          tx,
          hrPayrollTable,
          hrPayroll.map((r) => ({
            id: reqInt(r.id),
            employeeId: reqInt(r.employeeId),
            month: reqStr(r.month),
            monthlySalarySnapshot: optNumStr(r.monthlySalarySnapshot),
            proratedSalarySnapshot: optNumStr(r.proratedSalarySnapshot),
            absentDays: reqInt(r.absentDays, 0),
            overtimeHours: numStr(r.overtimeHours, "0"),
            otherExpenses: numStr(r.otherExpenses, "0"),
            createdAt: tsDate(r.createdAt),
            updatedAt: tsDate(r.updatedAt),
          })),
        );
      }

      if (hrPayments.length > 0) {
        await insertChunked(
          tx,
          hrSalaryPaymentsTable,
          hrPayments.map((r) => ({
            id: reqInt(r.id),
            employeeId: reqInt(r.employeeId),
            month: reqStr(r.month),
            paymentDate: reqStr(r.paymentDate),
            amount: numStr(r.amount, "0"),
            paymentType: reqStr(r.paymentType, "salary"),
            note: optStr(r.note),
            createdAt: tsDate(r.createdAt),
          })),
        );
      }

      if (rolePermissions.length > 0) {
        const permRows = rolePermissions.map((r) => ({
          id: reqInt(r.id),
          role: reqStr(r.role),
          moduleId: reqStr(r.moduleId),
        }));
        const hasAdminPanel = permRows.some((p) => p.role === "admin" && p.moduleId === "admin");
        if (!hasAdminPanel) {
          const nextId = permRows.reduce((m, p) => Math.max(m, p.id), 0) + 1;
          permRows.push({ id: nextId, role: "admin", moduleId: "admin" });
        }
        await insertChunked(tx, rolePermissionsTable, permRows);
      }

      // Reset SERIAL sequences so future inserts never collide with restored IDs
      for (const tableName of SEQUENCE_TABLES) {
        await tx.execute(
          sql.raw(
            `SELECT setval(pg_get_serial_sequence('${tableName}', 'id'), COALESCE((SELECT MAX(id) FROM "${tableName}"), 0) + 1, false)`,
          ),
        );
      }
    });

    const counts = {
      orders: orders.length,
      orderItems: orderItems.length,
      production: production.length,
      dispatch: dispatch.length,
      customerPayments: customerPayments.length,
      invoiceItems: invoiceItems.length,
      expenses: expenses.length,
      vendorLedger: vendorLedger.length,
      gstEntries: gstEntries.length,
      spareParts: spareParts.length,
      machines: machines.length,
      machineBom: machineBom.length,
      machineExpenses: machineExpenses.length,
      stockActivity: stockActivity.length,
      crmCustomers: crmCustomers.length,
      crmCommunications: crmComms.length,
      hrEmployees: hrEmployees.length,
      hrSalaryIncrements: hrIncrements.length,
      hrPayroll: hrPayroll.length,
      hrSalaryPayments: hrPayments.length,
      rolePermissions: rolePermissions.length,
    };

    broadcastChange({
      entity: "restore-workbook",
      label: "Workbook Restore",
      action: "updated",
      method: "POST",
      path: "/api/restore-workbook",
      queryKeys: [
        "/api/dashboard",
        "/api/orders",
        "/api/production",
        "/api/dispatch",
        "/api/customer-payments",
        "/api/expenses",
        "/api/vendor-ledger",
        "/api/gst-entries",
        "/api/spare-parts",
        "/api/machines",
        "machine-bom",
        "machine-expenses",
        "to-order",
        "/api/stock-activity",
        "crm-customers",
        "crm-comms",
        "/api/hr/employees",
        "/api/hr/payroll",
        "/api/hr/salary-increments",
        "role-permissions",
      ],
      actorId: req.session?.userId ?? null,
      actorName: "Admin",
      actorRole: req.session?.role ?? "admin",
      timestamp: new Date().toISOString(),
    });

    res.json({ ok: true, counts });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to restore workbook",
    });
  }
});

export default router;
