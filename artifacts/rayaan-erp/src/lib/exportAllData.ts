import * as XLSX from 'xlsx';
import { toast } from 'sonner';

// ─── helpers ──────────────────────────────────────────────────────────────────

function fmt(date: string | null | undefined): string {
  if (!date) return '';
  try {
    return new Date(date).toLocaleDateString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
    });
  } catch {
    return date;
  }
}

function num(v: unknown): number {
  const n = Number(v);
  return isNaN(n) ? 0 : n;
}

function str(v: unknown): string {
  return v == null ? '' : String(v);
}

async function safeFetch<T>(url: string): Promise<{ data: T | null; error: string | null }> {
  try {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: T = await res.json();
    return { data, error: null };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : String(e) };
  }
}

// Bold header + auto column width
function makeSheet(headers: string[], rows: Record<string, unknown>[]): XLSX.WorkSheet {
  const data = [headers, ...rows.map(r => headers.map(h => r[h] ?? ''))];
  const ws = XLSX.utils.aoa_to_sheet(data);

  // Bold header row
  for (let c = 0; c < headers.length; c++) {
    const cell = XLSX.utils.encode_cell({ r: 0, c });
    if (!ws[cell]) continue;
    ws[cell].s = { font: { bold: true } };
  }

  // Auto column widths
  const colWidths = headers.map((h, ci) => {
    let max = h.length;
    for (const row of rows) {
      const val = row[h];
      const len = val == null ? 0 : String(val).length;
      if (len > max) max = len;
    }
    return { wch: Math.min(max + 2, 50) };
  });
  ws['!cols'] = colWidths;

  return ws;
}

// ─── sheet builders ───────────────────────────────────────────────────────────

function buildOrders(data: any[]): XLSX.WorkSheet {
  const headers = ['Priority', 'Order No', 'Customer', 'Items Count', 'Expected Delivery', 'Advance', 'Status'];
  const rows = data.map(o => ({
    'Priority': str(o.priority),
    'Order No': str(o.orderNo),
    'Customer': str(o.customerName),
    'Items Count': num(o.items?.length),
    'Expected Delivery': fmt(o.expectedDeliveryDate),
    'Advance': num(o.advanceReceived),
    'Status': str(o.status),
  }));
  return makeSheet(headers, rows);
}

function buildProduction(data: any[]): XLSX.WorkSheet {
  const headers = ['Order No', 'Product', 'Qty', 'Start Date', 'Expected End', 'Completion %', 'Status'];
  const rows = data.map(p => ({
    'Order No': str(p.orderNo),
    'Product': str(p.product),
    'Qty': num(p.qtyToProduce),
    'Start Date': fmt(p.productionStart),
    'Expected End': fmt(p.expectedEnd),
    'Completion %': num(p.completionPct),
    'Status': str(p.status),
  }));
  return makeSheet(headers, rows);
}

function buildDispatch(data: any[]): XLSX.WorkSheet {
  const headers = ['Order No', 'Customer', 'Product/Machine', 'Qty', 'Dispatch Date', 'Transporter', 'LR/Docket No', 'Status'];
  const rows = data.map(d => ({
    'Order No': str(d.orderNo),
    'Customer': str(d.customerName),
    'Product/Machine': str(d.product),
    'Qty': num(d.qtyDispatched),
    'Dispatch Date': fmt(d.dispatchDate),
    'Transporter': str(d.vehicleTransporter),
    'LR/Docket No': str(d.lrDocketNo),
    'Status': str(d.deliveryStatus),
  }));
  return makeSheet(headers, rows);
}

function buildCustomerPayments(data: any[]): XLSX.WorkSheet {
  const headers = ['Invoice No', 'Customer', 'GST No', 'Items', 'Sub Total', 'GST', 'Total', 'Received', 'Balance Due', 'Due Date', 'Status'];
  const rows = data.map(p => ({
    'Invoice No': str(p.invoiceNo),
    'Customer': str(p.customerName),
    'GST No': str(p.gstNumber),
    'Items': (p.items ?? []).map((i: any) => `${i.item} ×${i.qty}`).join(', '),
    'Sub Total': num(p.subTotal),
    'GST': num(p.gstTotal),
    'Total': num(p.totalAmount),
    'Received': num(p.amtReceived),
    'Balance Due': num(p.balanceDue),
    'Due Date': fmt(p.dueDate),
    'Status': str(p.paymentStatus),
  }));
  return makeSheet(headers, rows);
}

function buildVendorLedger(data: any[]): XLSX.WorkSheet {
  const headers = ['Date', 'Vendor', 'GST No', 'Bill No', 'Item', 'Bill Amt', 'GST', 'Amt Paid', 'Balance', 'Due Date', 'Status'];
  const rows = data.map(v => ({
    'Date': fmt(v.date),
    'Vendor': str(v.vendorName),
    'GST No': str(v.gstNumber),
    'Bill No': str(v.billNo),
    'Item': str(v.itemPurchased),
    'Bill Amt': num(v.billAmt),
    'GST': num(v.gstAmount),
    'Amt Paid': num(v.amtPaid),
    'Balance': num(v.balanceDue),
    'Due Date': fmt(v.dueDate),
    'Status': str(v.paymentStatus),
  }));
  return makeSheet(headers, rows);
}

function buildGst(data: any[]): XLSX.WorkSheet {
  const headers = ['Date', 'Invoice No', 'Party', 'Taxable Amt', 'CGST', 'SGST', 'IGST', 'Total GST', 'Invoice Total'];
  const rows = data.map(g => ({
    'Date': fmt(g.date),
    'Invoice No': str(g.invoiceNo),
    'Party': str(g.customerVendor),
    'Taxable Amt': num(g.taxableAmount),
    'CGST': num(g.cgst),
    'SGST': num(g.sgst),
    'IGST': num(g.igst),
    'Total GST': num(g.totalGst),
    'Invoice Total': num(g.invoiceTotal),
  }));
  return makeSheet(headers, rows);
}

function buildExpenses(data: any[]): XLSX.WorkSheet {
  const headers = ['Date', 'Category', 'Description', 'Company/Vendor', 'Inv No', 'Amount'];
  const rows = data.map(e => ({
    'Date': fmt(e.date),
    'Category': str(e.category),
    'Description': str(e.description),
    'Company/Vendor': str(e.company),
    'Inv No': str(e.invNo),
    'Amount': num(e.amount),
  }));
  return makeSheet(headers, rows);
}

function buildSpareParts(data: any[]): XLSX.WorkSheet {
  const headers = ['Part Name', 'Category', 'Stock', 'Unit', 'Alert Qty', 'Supplier', 'Rate', 'GST %', 'Status'];
  const rows = data.map(p => ({
    'Part Name': str(p.partName),
    'Category': str(p.category),
    'Stock': num(p.inStock),
    'Unit': str(p.unit),
    'Alert Qty': num(p.alertAt),
    'Supplier': str(p.supplier),
    'Rate': num(p.rate),
    'GST %': num(p.gstPercent),
    'Status': str(p.status),
  }));
  return makeSheet(headers, rows);
}

function buildToOrder(data: any[]): XLSX.WorkSheet {
  const headers = [
    'Date', 'Order No', 'Customer', 'Machine', 'Spare Part', 'Supplier',
    'Unit', 'Buffer', 'In Stock', 'Net Stock', 'To Order', 'Rate',
    'GST %', 'Sub Total', 'GST Amt', 'Total', 'Status',
  ];
  const rows = data.map(r => ({
    'Date': fmt(r.date),
    'Order No': str(r.orderNo),
    'Customer': str(r.customerName),
    'Machine': str(r.machineName),
    'Spare Part': str(r.partName),
    'Supplier': str(r.supplier),
    'Unit': str(r.unit),
    'Buffer': num(r.alertAt),
    'In Stock': num(r.currentStock),
    'Net Stock': num(r.netStock),
    'To Order': num(r.toOrderQty),
    'Rate': num(r.rate),
    'GST %': num(r.gstPercent),
    'Sub Total': num(r.subTotal),
    'GST Amt': num(r.gstAmount),
    'Total': num(r.totalAmount),
    'Status': r.netStock <= 0 ? 'Out of Stock' : r.netStock <= r.alertAt ? 'Low Stock' : 'OK',
  }));
  return makeSheet(headers, rows);
}

function buildStockActivity(data: any[]): XLSX.WorkSheet {
  const headers = ['Date & Time', 'Action', 'Part', 'Qty Changed', 'Previous Stock', 'New Stock', 'By', 'Remarks'];
  const rows = data.map(s => ({
    'Date & Time': s.createdAt ? new Date(s.createdAt).toLocaleString('en-IN') : '',
    'Action': str(s.actionType),
    'Part': str(s.partName),
    'Qty Changed': num(s.quantity),
    'Previous Stock': num(s.previousStock),
    'New Stock': num(s.newStock),
    'By': str(s.performedBy),
    'Remarks': str(s.remarks),
  }));
  return makeSheet(headers, rows);
}

function buildMachines(data: any[]): XLSX.WorkSheet {
  const headers = ['Machine Name', 'Type', 'Model'];
  const rows = data.map(m => ({
    'Machine Name': str(m.machineName),
    'Type': str(m.machineType),
    'Model': str(m.model),
  }));
  return makeSheet(headers, rows);
}

// ─── main export function ─────────────────────────────────────────────────────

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
    machinesRes,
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
    safeFetch<any[]>('/api/machines'),
  ]);

  const sheets: Array<{ name: string; result: { data: any[] | null; error: string | null }; builder: (d: any[]) => XLSX.WorkSheet }> = [
    { name: 'Orders',                   result: ordersRes,           builder: buildOrders },
    { name: 'Production',               result: productionRes,       builder: buildProduction },
    { name: 'Dispatch',                 result: dispatchRes,         builder: buildDispatch },
    { name: 'Customer Payments',        result: customerPaymentsRes, builder: buildCustomerPayments },
    { name: 'Vendor Ledger',            result: vendorLedgerRes,     builder: buildVendorLedger },
    { name: 'GST Register (Sales)',     result: gstSalesRes,         builder: buildGst },
    { name: 'GST Register (Purchases)',  result: gstPurchasesRes,     builder: buildGst },
    { name: 'Expenses',                 result: expensesRes,         builder: buildExpenses },
    { name: 'Spare Parts',              result: sparePartsRes,       builder: buildSpareParts },
    { name: 'To Order',                 result: toOrderRes,          builder: buildToOrder },
    { name: 'Stock Activity',           result: stockActivityRes,    builder: buildStockActivity },
    { name: 'Machines',                 result: machinesRes,         builder: buildMachines },
  ];

  const failedSheets: string[] = [];
  const wb = XLSX.utils.book_new();

  for (const { name, result, builder } of sheets) {
    if (result.data) {
      XLSX.utils.book_append_sheet(wb, builder(result.data), name);
    } else {
      failedSheets.push(name);
    }
  }

  const date = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Rayaan-ERP-Export-${date}.xlsx`);

  if (failedSheets.length === 0) {
    toast.success('Export complete', {
      description: 'All data downloaded successfully.',
    });
  } else {
    toast.warning('Export completed with errors', {
      description: `Could not load: ${failedSheets.join(', ')}. Other sheets were exported.`,
    });
  }
}
