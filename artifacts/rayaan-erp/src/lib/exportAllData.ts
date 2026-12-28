import { toast } from 'sonner';
import {
  downloadWorkbook,
  todayStamp,
  ORDERS_SHEET,
  ORDER_ITEMS_SHEET,
  PRODUCTION_SHEET,
  DISPATCH_SHEET,
  CUSTOMER_PAYMENTS_SHEET,
  INVOICE_ITEMS_SHEET,
  VENDOR_LEDGER_SHEET,
  GST_SALES_SHEET,
  GST_PURCHASE_SHEET,
  EXPENSES_SHEET,
  SPARE_PARTS_SHEET,
  TO_ORDER_SHEET,
  STOCK_ACTIVITY_SHEET,
  MACHINES_SHEET,
  MACHINE_BOM_SHEET,
  MACHINE_EXPENSES_SHEET,
  CRM_CUSTOMERS_SHEET,
  CRM_COMMS_SHEET,
  HR_EMPLOYEES_SHEET,
  HR_INCREMENTS_SHEET,
  HR_PAYROLL_SHEET,
  HR_PAYMENTS_SHEET,
  USERS_SHEET,
  ROLE_PERMISSIONS_SHEET,
  type SheetDef,
} from './excelSheets';

async function safeFetch<T>(url: string): Promise<{ data: T | null; forbidden: boolean; error: string | null }> {
  try {
    const res = await fetch(url, { credentials: 'include' });
    if (res.status === 403 || res.status === 401) {
      return { data: null, forbidden: true, error: null };
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: T = await res.json();
    return { data, forbidden: false, error: null };
  } catch (e) {
    return { data: null, forbidden: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function exportAllData(): Promise<void> {
  const [
    ordersRes,
    productionRes,
    dispatchRes,
    customerPaymentsRes,
    vendorLedgerRes,
    gstSalesRes,
    gstPurchasesRes,
    expensesRes,
    sparePartsRes,
    toOrderRes,
    stockActivityRes,
    machinesBundleRes,
    crmBundleRes,
    hrBundleRes,
    usersRes,
    rolePermsRes,
  ] = await Promise.all([
    safeFetch<any[]>('/api/orders'),
    safeFetch<any[]>('/api/production'),
    safeFetch<any[]>('/api/dispatch'),
    safeFetch<any[]>('/api/customer-payments'),
    safeFetch<any[]>('/api/vendor-ledger'),
    safeFetch<any[]>('/api/gst-entries?type=SALES'),
    safeFetch<any[]>('/api/gst-entries?type=PURCHASE'),
    safeFetch<any[]>('/api/expenses'),
    safeFetch<any[]>('/api/spare-parts'),
    safeFetch<any[]>('/api/to-order'),
    safeFetch<any[]>('/api/stock-activity'),
    safeFetch<{ machines: any[]; bom: any[]; expenses: any[] }>('/api/machines/export-bundle'),
    safeFetch<{ customers: any[]; communications: any[] }>('/api/crm/export-bundle'),
    safeFetch<{ employees: any[]; increments: any[]; payroll: any[]; payments: any[] }>('/api/hr/export-bundle'),
    safeFetch<any[]>('/api/users'),
    safeFetch<any[]>('/api/role-permissions'),
  ]);

  const sheetsToWrite: { name: string; headers: string[]; rows: Record<string, unknown>[] }[] = [];
  const failedSheets: string[] = [];

  const pushDef = (def: SheetDef, res: { data: any[] | null; forbidden: boolean; error: string | null }) => {
    if (res.data) {
      sheetsToWrite.push({ name: def.name, headers: def.headers, rows: def.toRows(res.data) });
    } else if (!res.forbidden) {
      failedSheets.push(def.name);
    }
  };

  pushDef(ORDERS_SHEET, ordersRes);
  if (ordersRes.data) {
    sheetsToWrite.push({
      name: ORDER_ITEMS_SHEET.name,
      headers: ORDER_ITEMS_SHEET.headers,
      rows: ORDER_ITEMS_SHEET.toRows(ordersRes.data),
    });
  }
  pushDef(PRODUCTION_SHEET, productionRes);
  pushDef(DISPATCH_SHEET, dispatchRes);
  pushDef(CUSTOMER_PAYMENTS_SHEET, customerPaymentsRes);
  if (customerPaymentsRes.data) {
    sheetsToWrite.push({
      name: INVOICE_ITEMS_SHEET.name,
      headers: INVOICE_ITEMS_SHEET.headers,
      rows: INVOICE_ITEMS_SHEET.toRows(customerPaymentsRes.data),
    });
  }
  pushDef(VENDOR_LEDGER_SHEET, vendorLedgerRes);
  pushDef(GST_SALES_SHEET, gstSalesRes);
  pushDef(GST_PURCHASE_SHEET, gstPurchasesRes);
  pushDef(EXPENSES_SHEET, expensesRes);
  pushDef(SPARE_PARTS_SHEET, sparePartsRes);
  pushDef(TO_ORDER_SHEET, toOrderRes);
  pushDef(STOCK_ACTIVITY_SHEET, stockActivityRes);

  if (machinesBundleRes.data) {
    sheetsToWrite.push(
      { name: MACHINES_SHEET.name, headers: MACHINES_SHEET.headers, rows: MACHINES_SHEET.toRows(machinesBundleRes.data.machines) },
      { name: MACHINE_BOM_SHEET.name, headers: MACHINE_BOM_SHEET.headers, rows: MACHINE_BOM_SHEET.toRows(machinesBundleRes.data.bom) },
      { name: MACHINE_EXPENSES_SHEET.name, headers: MACHINE_EXPENSES_SHEET.headers, rows: MACHINE_EXPENSES_SHEET.toRows(machinesBundleRes.data.expenses) },
    );
  } else if (!machinesBundleRes.forbidden) {
    failedSheets.push('Machines');
  }

  if (crmBundleRes.data) {
    sheetsToWrite.push(
      { name: CRM_CUSTOMERS_SHEET.name, headers: CRM_CUSTOMERS_SHEET.headers, rows: CRM_CUSTOMERS_SHEET.toRows(crmBundleRes.data.customers) },
      { name: CRM_COMMS_SHEET.name, headers: CRM_COMMS_SHEET.headers, rows: CRM_COMMS_SHEET.toRows(crmBundleRes.data.communications) },
    );
  } else if (!crmBundleRes.forbidden) {
    failedSheets.push('CRM');
  }

  if (hrBundleRes.data) {
    sheetsToWrite.push(
      { name: HR_EMPLOYEES_SHEET.name, headers: HR_EMPLOYEES_SHEET.headers, rows: HR_EMPLOYEES_SHEET.toRows(hrBundleRes.data.employees) },
      { name: HR_INCREMENTS_SHEET.name, headers: HR_INCREMENTS_SHEET.headers, rows: HR_INCREMENTS_SHEET.toRows(hrBundleRes.data.increments) },
      { name: HR_PAYROLL_SHEET.name, headers: HR_PAYROLL_SHEET.headers, rows: HR_PAYROLL_SHEET.toRows(hrBundleRes.data.payroll) },
      { name: HR_PAYMENTS_SHEET.name, headers: HR_PAYMENTS_SHEET.headers, rows: HR_PAYMENTS_SHEET.toRows(hrBundleRes.data.payments) },
    );
  } else if (!hrBundleRes.forbidden) {
    failedSheets.push('HR & Payroll');
  }

  pushDef(USERS_SHEET, usersRes);
  pushDef(ROLE_PERMISSIONS_SHEET, rolePermsRes);

  if (sheetsToWrite.length === 0) {
    toast.error('Export failed', { description: 'No data could be downloaded.' });
    return;
  }

  downloadWorkbook(`Rayaan-ERP-Export-${todayStamp()}.xlsx`, sheetsToWrite);

  if (failedSheets.length === 0) {
    toast.success('Export complete', {
      description: `Downloaded ${sheetsToWrite.length} sheets into Excel.`,
    });
  } else {
    toast.warning('Export completed with errors', {
      description: `Could not load: ${failedSheets.join(', ')}. Other sheets were exported.`,
    });
  }
}
