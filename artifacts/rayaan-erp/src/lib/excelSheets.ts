import * as XLSX from 'xlsx';

// ─── types ────────────────────────────────────────────────────────────────────

export interface SheetDef {
  name: string;
  headers: string[];
  aliases: Record<string, string>;
  sample?: Record<string, unknown>;
  /** Build display rows from API records */
  toRows: (data: any[]) => Record<string, unknown>[];
}

// ─── formatting helpers ───────────────────────────────────────────────────────

export function str(v: unknown): string {
  return v == null ? '' : String(v);
}

export function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function isoDate(v: unknown): string {
  if (v == null || v === '') return '';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  try {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return s;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  } catch {
    return s;
  }
}

export function normHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// ─── workbook helpers ─────────────────────────────────────────────────────────

export function makeSheet(headers: string[], rows: Record<string, unknown>[]): XLSX.WorkSheet {
  const aoa = [headers, ...rows.map(r => headers.map(h => r[h] ?? ''))];
  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Bold header cells (best-effort; SheetJS CE preserves basic style object)
  for (let c = 0; c < headers.length; c++) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    if (ws[addr]) ws[addr].s = { font: { bold: true } };
  }

  ws['!cols'] = headers.map(h => {
    let max = h.length;
    for (const r of rows) {
      const len = r[h] == null ? 0 : String(r[h]).length;
      if (len > max) max = len;
    }
    return { wch: Math.min(Math.max(max + 2, 10), 48) };
  });

  return ws;
}

export function downloadWorkbook(
  filename: string,
  sheets: { name: string; headers: string[]; rows: Record<string, unknown>[] }[],
): void {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    // Excel sheet names max 31 chars, no \ / ? * [ ] :
    const safeName = s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || 'Sheet';
    XLSX.utils.book_append_sheet(wb, makeSheet(s.headers, s.rows), safeName);
  }
  XLSX.writeFile(wb, filename);
}

export function downloadTemplate(
  filename: string,
  defs: SheetDef[],
): void {
  downloadWorkbook(
    filename,
    defs.map(d => ({
      name: d.name,
      headers: d.headers,
      rows: d.sample ? [d.sample] : [],
    })),
  );
}

export async function parseWorkbookFile(file: File): Promise<{
  sheetNames: string[];
  sheets: Record<string, Record<string, unknown>[]>;
}> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  const sheets: Record<string, Record<string, unknown>[]> = {};
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
      defval: '',
      raw: true,
    });
    sheets[name] = raw.filter(row =>
      Object.values(row).some(v => v !== '' && v != null),
    );
  }
  return { sheetNames: wb.SheetNames, sheets };
}

export function mapSheetRows(
  rawRows: Record<string, unknown>[],
  aliases: Record<string, string>,
): Record<string, unknown>[] {
  const normAliases: Record<string, string> = {};
  for (const [k, v] of Object.entries(aliases)) {
    normAliases[normHeader(k)] = v;
  }
  return rawRows
    .map(raw => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(raw)) {
        const canon = normAliases[normHeader(k)];
        if (canon) out[canon] = v;
      }
      return out;
    })
    .filter(r => Object.values(r).some(v => v !== '' && v != null));
}

export function findSheet(
  sheets: Record<string, Record<string, unknown>[]>,
  candidates: string[],
): string | undefined {
  const names = Object.keys(sheets);
  for (const c of candidates) {
    const nc = normHeader(c);
    const exact = names.find(n => normHeader(n) === nc);
    if (exact) return exact;
  }
  for (const c of candidates) {
    const nc = normHeader(c);
    const partial = names.find(n => normHeader(n).includes(nc));
    if (partial) return partial;
  }
  return undefined;
}

export function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

// ─── sheet definitions (single source of truth for export, template & import) ─

export const SPARE_PARTS_SHEET: SheetDef = {
  name: 'Spare Parts',
  headers: ['Part Name', 'Category', 'Stock', 'Unit', 'Alert Qty', 'Supplier', 'Rate', 'GST %', 'Total/Unit', 'Status', 'Remarks'],
  aliases: {
    'Part Name': 'partName', 'part': 'partName', 'name': 'partName',
    'Category': 'category', 'cat': 'category',
    'Stock': 'inStock', 'In Stock': 'inStock', 'Quantity': 'inStock', 'Qty': 'inStock', 'Opening Stock': 'inStock',
    'Unit': 'unit',
    'Alert Qty': 'alertAt', 'Alert': 'alertAt', 'Low Stock Alert': 'alertAt', 'Alert Below': 'alertAt', 'Buffer': 'alertAt',
    'Supplier': 'supplier',
    'Rate': 'rate', 'Rate (₹)': 'rate', 'Rate per unit': 'rate',
    'GST %': 'gstPercent', 'GST': 'gstPercent', 'GST Percent': 'gstPercent',
    'Remarks': 'remarks', 'Remark': 'remarks',
  },
  sample: {
    'Part Name': 'VND-01 - ACRYLIC GLASS',
    'Category': 'VND',
    'Stock': 10,
    'Unit': 'pcs',
    'Alert Qty': 5,
    'Supplier': 'Sample Supplier',
    'Rate': 120,
    'GST %': 18,
    'Total/Unit': 141.6,
    'Status': 'OK',
    'Remarks': 'Opening stock',
  },
  toRows: data => data.map(p => ({
    'Part Name': str(p.partName),
    'Category': str(p.category),
    'Stock': num(p.inStock),
    'Unit': str(p.unit),
    'Alert Qty': num(p.alertAt),
    'Supplier': str(p.supplier),
    'Rate': num(p.rate),
    'GST %': num(p.gstPercent),
    'Total/Unit': num(p.totalPerUnit ?? num(p.rate) * (1 + num(p.gstPercent) / 100)),
    'Status': str(p.status),
    'Remarks': str(p.remarks),
  })),
};

export const MACHINES_SHEET: SheetDef = {
  name: 'Machines',
  headers: ['Machine Name', 'Type', 'Model', 'Description', 'Status', 'Notes'],
  aliases: {
    'Machine Name': 'machineName', 'Name': 'machineName', 'Machine': 'machineName',
    'Type': 'machineType', 'Machine Type': 'machineType', 'Category': 'machineType', 'Type / Category': 'machineType',
    'Model': 'model', 'Variant': 'model', 'Model / Variant': 'model',
    'Description': 'description',
    'Status': 'status',
    'Notes': 'notes', 'Remarks': 'notes',
  },
  sample: {
    'Machine Name': 'Auto NVM 50',
    'Type': 'Auto Sanitary NVM',
    'Model': 'AVND50C',
    'Description': '50-pad automatic vending machine',
    'Status': 'Active',
    'Notes': '',
  },
  toRows: data => data.map(m => ({
    'Machine Name': str(m.machineName),
    'Type': str(m.machineType),
    'Model': str(m.model),
    'Description': str(m.description),
    'Status': str(m.status || 'Active'),
    'Notes': str(m.notes),
  })),
};

export const MACHINE_BOM_SHEET: SheetDef = {
  name: 'Machine BOM',
  headers: ['Machine Name', 'Part Name', 'Qty', 'Unit', 'Rate', 'GST %', 'Line Cost'],
  aliases: {
    'Machine Name': 'machineName', 'Machine': 'machineName',
    'Part Name': 'partName', 'Spare Part': 'partName', 'Part': 'partName',
    'Qty': 'qty', 'Quantity': 'qty',
    'Unit': 'unit',
    'Rate': 'rate',
    'GST %': 'gstPercent',
    'Line Cost': 'lineCost',
  },
  sample: {
    'Machine Name': 'Auto NVM 50',
    'Part Name': 'VND-01 - ACRYLIC GLASS',
    'Qty': 1,
    'Unit': 'pcs',
    'Rate': 120,
    'GST %': 18,
    'Line Cost': 141.6,
  },
  toRows: data => data.map(b => ({
    'Machine Name': str(b.machineName),
    'Part Name': str(b.partName),
    'Qty': num(b.qty),
    'Unit': str(b.unit),
    'Rate': num(b.rate),
    'GST %': num(b.gstPercent),
    'Line Cost': num(b.lineCost),
  })),
};

export const MACHINE_EXPENSES_SHEET: SheetDef = {
  name: 'Machine Expenses',
  headers: ['Machine Name', 'Expense Name', 'Amount'],
  aliases: {
    'Machine Name': 'machineName', 'Machine': 'machineName',
    'Expense Name': 'name', 'Name': 'name', 'Expense': 'name',
    'Amount': 'amount', 'Cost': 'amount',
  },
  sample: {
    'Machine Name': 'Auto NVM 50',
    'Expense Name': 'Powder Coating',
    'Amount': 450,
  },
  toRows: data => data.map(e => ({
    'Machine Name': str(e.machineName),
    'Expense Name': str(e.name),
    'Amount': num(e.amount),
  })),
};

export const ORDERS_SHEET: SheetDef = {
  name: 'Orders',
  headers: ['Priority', 'Order No', 'Customer', 'Items Count', 'Expected Delivery', 'Order Received', 'Advance', 'Status', 'Remarks'],
  aliases: {
    'Priority': 'priority', 'Pri': 'priority',
    'Order No': 'orderNo', 'Order Number': 'orderNo',
    'Customer': 'customerName', 'Customer Name': 'customerName',
    'Expected Delivery': 'expectedDeliveryDate', 'Expected Delivery Date': 'expectedDeliveryDate', 'Delivery Date': 'expectedDeliveryDate',
    'Order Received': 'orderReceived',
    'Advance': 'advanceReceived', 'Advance Received': 'advanceReceived',
    'Status': 'status',
    'Remarks': 'remarks', 'Notes': 'remarks',
    // Optional flat single-item support
    'Product': 'product', 'Qty': 'qty',
  },
  sample: {
    'Priority': 1,
    'Order No': 'ORD-101',
    'Customer': 'ABC Enterprises',
    'Items Count': 1,
    'Expected Delivery': todayStamp(),
    'Order Received': 'Yes',
    'Advance': 'No',
    'Status': 'Pending',
    'Remarks': '',
  },
  toRows: data => data.map(o => ({
    'Priority': o.priority ?? '',
    'Order No': str(o.orderNo),
    'Customer': str(o.customerName),
    'Items Count': num(o.items?.length),
    'Expected Delivery': isoDate(o.expectedDeliveryDate),
    'Order Received': str(o.orderReceived || 'No'),
    'Advance': str(o.advanceReceived || 'No'),
    'Status': str(o.status || 'Pending'),
    'Remarks': str(o.remarks),
  })),
};

export const ORDER_ITEMS_SHEET: SheetDef = {
  name: 'Order Items',
  headers: ['Order No', 'Product', 'Qty', 'Cutting', 'Fabrication', 'Painting', 'Assembly', 'Delivery', 'Remarks'],
  aliases: {
    'Order No': 'orderNo',
    'Product': 'product', 'Product / Machine': 'product', 'Machine': 'product',
    'Qty': 'qty', 'Quantity': 'qty',
    'Cutting': 'cutting',
    'Fabrication': 'fabrication',
    'Painting': 'painting',
    'Assembly': 'assembly',
    'Delivery': 'delivery',
    'Remarks': 'remarks',
  },
  sample: {
    'Order No': 'ORD-101',
    'Product': 'Auto NVM 50',
    'Qty': 2,
    'Cutting': '',
    'Fabrication': '',
    'Painting': '',
    'Assembly': '',
    'Delivery': '',
    'Remarks': '',
  },
  toRows: orders => {
    const out: Record<string, unknown>[] = [];
    for (const o of orders) {
      for (const it of o.items ?? []) {
        out.push({
          'Order No': str(o.orderNo),
          'Product': str(it.product),
          'Qty': num(it.qty),
          'Cutting': it.cutting ?? '',
          'Fabrication': it.fabrication ?? '',
          'Painting': it.painting ?? '',
          'Assembly': it.assembly ?? '',
          'Delivery': it.delivery ?? '',
          'Remarks': str(it.remarks),
        });
      }
    }
    return out;
  },
};

export const PRODUCTION_SHEET: SheetDef = {
  name: 'Production',
  headers: ['Order No', 'Product', 'Qty', 'Start Date', 'Expected End', 'Completion %', 'Status', 'Remarks'],
  aliases: {
    'Order No': 'orderNo',
    'Product': 'product',
    'Qty': 'qtyToProduce', 'Qty to Produce': 'qtyToProduce', 'Quantity': 'qtyToProduce',
    'Start Date': 'productionStart', 'Production Start': 'productionStart',
    'Expected End': 'expectedEnd', 'Expected End Date': 'expectedEnd',
    'Completion %': 'completionPct', 'Completion': 'completionPct',
    'Status': 'status',
    'Remarks': 'remarks',
  },
  sample: {
    'Order No': 'ORD-101',
    'Product': 'Auto NVM 50',
    'Qty': 2,
    'Start Date': todayStamp(),
    'Expected End': todayStamp(),
    'Completion %': 0,
    'Status': 'NotStarted',
    'Remarks': '',
  },
  toRows: data => data.map(p => ({
    'Order No': str(p.orderNo),
    'Product': str(p.product),
    'Qty': num(p.qtyToProduce),
    'Start Date': isoDate(p.productionStart),
    'Expected End': isoDate(p.expectedEnd),
    'Completion %': num(p.completionPct),
    'Status': str(p.status),
    'Remarks': str(p.remarks),
  })),
};

export const DISPATCH_SHEET: SheetDef = {
  name: 'Dispatch',
  headers: ['Order No', 'Customer', 'Product/Machine', 'Qty', 'Dispatch Date', 'Transporter', 'LR/Docket No', 'Status', 'Remarks'],
  aliases: {
    'Order No': 'orderNo',
    'Customer': 'customerName', 'Customer Name': 'customerName',
    'Product/Machine': 'product', 'Product': 'product', 'Machine': 'product',
    'Qty': 'qtyDispatched', 'Qty Dispatched': 'qtyDispatched', 'Quantity': 'qtyDispatched',
    'Dispatch Date': 'dispatchDate',
    'Transporter': 'vehicleTransporter', 'Vehicle/Transporter': 'vehicleTransporter', 'Vehicle': 'vehicleTransporter',
    'LR/Docket No': 'lrDocketNo', 'LR / Docket': 'lrDocketNo', 'Docket No': 'lrDocketNo',
    'Status': 'deliveryStatus', 'Delivery Status': 'deliveryStatus',
    'Remarks': 'remarks',
  },
  sample: {
    'Order No': 'ORD-101',
    'Customer': 'ABC Enterprises',
    'Product/Machine': 'Auto NVM 50',
    'Qty': 2,
    'Dispatch Date': todayStamp(),
    'Transporter': 'VRL Logistics',
    'LR/Docket No': 'LR-12345',
    'Status': 'Waiting',
    'Remarks': '',
  },
  toRows: data => data.map(d => ({
    'Order No': str(d.orderNo),
    'Customer': str(d.customerName),
    'Product/Machine': str(d.product),
    'Qty': num(d.qtyDispatched),
    'Dispatch Date': isoDate(d.dispatchDate),
    'Transporter': str(d.vehicleTransporter),
    'LR/Docket No': str(d.lrDocketNo),
    'Status': str(d.deliveryStatus),
    'Remarks': str(d.remarks),
  })),
};

export const CUSTOMER_PAYMENTS_SHEET: SheetDef = {
  name: 'Customer Payments',
  headers: ['Invoice No', 'Customer', 'GST No', 'Invoice Date', 'Due Date', 'Sub Total', 'GST', 'Total', 'Received', 'Balance Due', 'Status', 'Remarks'],
  aliases: {
    'Invoice No': 'invoiceNo', 'Inv No': 'invoiceNo',
    'Customer': 'customerName', 'Customer Name': 'customerName',
    'GST No': 'gstNumber', 'GST Number': 'gstNumber', 'GSTIN': 'gstNumber',
    'Invoice Date': 'invoiceDate', 'Date': 'invoiceDate',
    'Due Date': 'dueDate',
    'Sub Total': 'subTotal', 'Subtotal': 'subTotal',
    'GST': 'gstTotal', 'GST Total': 'gstTotal', 'GST Amt': 'gstTotal',
    'Total': 'totalAmount', 'Total Amount': 'totalAmount',
    'Received': 'amtReceived', 'Amt Received': 'amtReceived', 'Amount Received': 'amtReceived',
    'Balance Due': 'balanceDue', 'Balance': 'balanceDue',
    'Status': 'paymentStatus', 'Payment Status': 'paymentStatus',
    'Remarks': 'remarks',
  },
  sample: {
    'Invoice No': 'INV-001',
    'Customer': 'ABC Enterprises',
    'GST No': '27ABCDE1234F1Z5',
    'Invoice Date': todayStamp(),
    'Due Date': todayStamp(),
    'Sub Total': 10000,
    'GST': 1800,
    'Total': 11800,
    'Received': 0,
    'Balance Due': 11800,
    'Status': 'Pending',
    'Remarks': '',
  },
  toRows: data => data.map(p => ({
    'Invoice No': str(p.invoiceNo),
    'Customer': str(p.customerName),
    'GST No': str(p.gstNumber),
    'Invoice Date': isoDate(p.invoiceDate),
    'Due Date': isoDate(p.dueDate),
    'Sub Total': num(p.subTotal),
    'GST': num(p.gstTotal),
    'Total': num(p.totalAmount),
    'Received': num(p.amtReceived),
    'Balance Due': num(p.balanceDue),
    'Status': str(p.paymentStatus),
    'Remarks': str(p.remarks),
  })),
};

export const INVOICE_ITEMS_SHEET: SheetDef = {
  name: 'Invoice Items',
  headers: ['Invoice No', 'Item', 'Qty', 'Unit Rate', 'Price', 'GST %', 'GST Amt', 'Total'],
  aliases: {
    'Invoice No': 'invoiceNo',
    'Item': 'item', 'Product': 'item', 'Product / Item': 'item',
    'Qty': 'qty', 'Quantity': 'qty',
    'Unit Rate': 'unitRate', 'Rate': 'unitRate',
    'Price': 'price',
    'GST %': 'gstRate', 'GST Rate': 'gstRate',
    'GST Amt': 'gstAmount', 'GST Amount': 'gstAmount',
    'Total': 'total',
  },
  sample: {
    'Invoice No': 'INV-001',
    'Item': 'Auto NVM 50',
    'Qty': 1,
    'Unit Rate': 10000,
    'Price': 10000,
    'GST %': 18,
    'GST Amt': 1800,
    'Total': 11800,
  },
  toRows: invoices => {
    const out: Record<string, unknown>[] = [];
    for (const inv of invoices) {
      for (const li of inv.items ?? []) {
        out.push({
          'Invoice No': str(inv.invoiceNo),
          'Item': str(li.item),
          'Qty': num(li.qty),
          'Unit Rate': num(li.unitRate),
          'Price': num(li.price),
          'GST %': num(li.gstRate),
          'GST Amt': num(li.gstAmount),
          'Total': num(li.total),
        });
      }
    }
    return out;
  },
};

export const EXPENSES_SHEET: SheetDef = {
  name: 'Expenses',
  headers: ['Date', 'Category', 'Description', 'Company/Vendor', 'Inv No', 'Amount', 'Paid By', 'Remarks'],
  aliases: {
    'Date': 'date',
    'Category': 'category',
    'Description': 'description', 'Desc': 'description',
    'Company/Vendor': 'company', 'Company': 'company', 'Vendor': 'company',
    'Inv No': 'invNo', 'Invoice No': 'invNo',
    'Amount': 'amount',
    'Paid By': 'paidBy',
    'Remarks': 'remarks',
  },
  sample: {
    'Date': todayStamp(),
    'Category': 'Raw Materials',
    'Description': 'MS Sheet purchase',
    'Company/Vendor': 'Steel Corp',
    'Inv No': 'BILL-01',
    'Amount': 5000,
    'Paid By': 'Cash',
    'Remarks': '',
  },
  toRows: data => data.map(e => ({
    'Date': isoDate(e.date),
    'Category': str(e.category),
    'Description': str(e.description),
    'Company/Vendor': str(e.company),
    'Inv No': str(e.invNo),
    'Amount': num(e.amount),
    'Paid By': str(e.paidBy),
    'Remarks': str(e.remarks),
  })),
};

export const VENDOR_LEDGER_SHEET: SheetDef = {
  name: 'Vendor Ledger',
  headers: ['Date', 'Vendor', 'GST No', 'Bill No', 'Item', 'Qty', 'Unit', 'Rate', 'Bill Amt', 'GST %', 'GST Amt', 'Type', 'Amt Paid', 'Balance', 'Due Date', 'Status', 'Remarks'],
  aliases: {
    'Date': 'date',
    'Vendor': 'vendorName', 'Vendor Name': 'vendorName',
    'GST No': 'gstNumber', 'GST Number': 'gstNumber',
    'Bill No': 'billNo', 'Invoice No': 'billNo',
    'Item': 'itemPurchased', 'Item Purchased': 'itemPurchased',
    'Qty': 'qty',
    'Unit': 'unit',
    'Rate': 'rate',
    'Bill Amt': 'billAmt', 'Bill Amount': 'billAmt', 'Amount': 'billAmt',
    'GST %': 'gstRate', 'GST Rate': 'gstRate',
    'GST Amt': 'gstAmount', 'GST': 'gstAmount',
    'Type': 'transactionType', 'Transaction Type': 'transactionType',
    'Amt Paid': 'amtPaid', 'Paid': 'amtPaid', 'Amount Paid': 'amtPaid',
    'Balance': 'balanceDue', 'Balance Due': 'balanceDue',
    'Due Date': 'dueDate',
    'Status': 'paymentStatus', 'Payment Status': 'paymentStatus',
    'Remarks': 'remarks',
  },
  sample: {
    'Date': todayStamp(),
    'Vendor': 'Steel Corp',
    'GST No': '27ABCDE1234F1Z5',
    'Bill No': 'VB-001',
    'Item': 'MS Sheet',
    'Qty': 10,
    'Unit': 'pcs',
    'Rate': 500,
    'Bill Amt': 5900,
    'GST %': 18,
    'GST Amt': 900,
    'Type': 'Local',
    'Amt Paid': 0,
    'Balance': 5900,
    'Due Date': todayStamp(),
    'Status': 'Pending',
    'Remarks': '',
  },
  toRows: data => data.map(v => ({
    'Date': isoDate(v.date),
    'Vendor': str(v.vendorName),
    'GST No': str(v.gstNumber),
    'Bill No': str(v.billNo),
    'Item': str(v.itemPurchased),
    'Qty': v.qty ?? '',
    'Unit': str(v.unit),
    'Rate': v.rate ?? '',
    'Bill Amt': num(v.billAmt),
    'GST %': v.gstRate ?? '',
    'GST Amt': v.gstAmount ?? '',
    'Type': str(v.transactionType || 'Local'),
    'Amt Paid': num(v.amtPaid),
    'Balance': num(v.balanceDue),
    'Due Date': isoDate(v.dueDate),
    'Status': str(v.paymentStatus),
    'Remarks': str(v.remarks),
  })),
};

export function makeGstSheetDef(name: string, entryType: 'SALES' | 'PURCHASE'): SheetDef {
  return {
    name,
    headers: ['Date', 'Invoice No', 'Party', 'Transaction Type', 'GST Rate (%)', 'Taxable Amt', 'CGST', 'SGST', 'IGST', 'Total GST', 'Invoice Total', 'Remarks'],
    aliases: {
      'Date': 'date',
      'Invoice No': 'invoiceNo', 'Inv No': 'invoiceNo',
      'Party': 'customerVendor', 'Customer': 'customerVendor', 'Vendor': 'customerVendor', 'Customer/Vendor': 'customerVendor',
      'Transaction Type': 'transactionType', 'Type': 'transactionType',
      'Entry Type': 'entryType',
      'GST Rate (%)': 'gstRate', 'GST Rate': 'gstRate', 'GST %': 'gstRate',
      'Taxable Amt': 'taxableAmount', 'Taxable Amount (₹)': 'taxableAmount', 'Taxable Amount': 'taxableAmount',
      'CGST': 'cgst', 'CGST (₹)': 'cgst',
      'SGST': 'sgst', 'SGST (₹)': 'sgst',
      'IGST': 'igst', 'IGST (₹)': 'igst',
      'Total GST': 'totalGst', 'Total GST (₹)': 'totalGst',
      'Invoice Total': 'invoiceTotal', 'Invoice Total (₹)': 'invoiceTotal',
      'Remarks': 'remarks',
    },
    sample: {
      'Date': todayStamp(),
      'Invoice No': entryType === 'SALES' ? 'INV-001' : 'VB-001',
      'Party': entryType === 'SALES' ? 'ABC Enterprises' : 'Steel Corp',
      'Transaction Type': 'Local',
      'GST Rate (%)': 18,
      'Taxable Amt': 10000,
      'CGST': 900,
      'SGST': 900,
      'IGST': 0,
      'Total GST': 1800,
      'Invoice Total': 11800,
      'Remarks': '',
    },
    toRows: data => data.map(g => ({
      'Date': isoDate(g.date),
      'Invoice No': str(g.invoiceNo),
      'Party': str(g.customerVendor),
      'Transaction Type': str(g.transactionType || 'Local'),
      'GST Rate (%)': num(g.gstRate),
      'Taxable Amt': num(g.taxableAmount),
      'CGST': num(g.cgst),
      'SGST': num(g.sgst),
      'IGST': num(g.igst),
      'Total GST': num(g.totalGst),
      'Invoice Total': num(g.invoiceTotal),
      'Remarks': str(g.remarks),
    })),
  };
}

export const GST_SALES_SHEET = makeGstSheetDef('GST Register (Sales)', 'SALES');
export const GST_PURCHASE_SHEET = makeGstSheetDef('GST Register (Purchases)', 'PURCHASE');

export const TO_ORDER_SHEET: SheetDef = {
  name: 'To Order',
  headers: [
    'Date', 'Order No', 'Customer', 'Machine', 'Spare Part', 'Supplier',
    'Unit', 'Buffer', 'In Stock', 'Net Stock', 'To Order Qty', 'Rate',
    'GST %', 'Sub Total', 'GST Amt', 'Total', 'Status',
  ],
  aliases: {
    'Date': 'date',
    'Order No': 'orderNo',
    'Spare Part': 'partName', 'Part Name': 'partName', 'Part': 'partName',
    'To Order Qty': 'toOrderQty', 'To Order': 'toOrderQty', 'Received Qty': 'receivedQty', 'Qty': 'receivedQty',
  },
  sample: {
    'Date': todayStamp(),
    'Order No': 'ORD-101',
    'Customer': 'ABC Enterprises',
    'Machine': 'Auto NVM 50',
    'Spare Part': 'VND-01 - ACRYLIC GLASS',
    'Supplier': 'Sample Supplier',
    'Unit': 'pcs',
    'Buffer': 5,
    'In Stock': 2,
    'Net Stock': 0,
    'To Order Qty': 5,
    'Rate': 120,
    'GST %': 18,
    'Sub Total': 600,
    'GST Amt': 108,
    'Total': 708,
    'Status': 'Low Stock',
  },
  toRows: data => data.map(r => ({
    'Date': isoDate(r.date),
    'Order No': str(r.orderNo),
    'Customer': str(r.customerName),
    'Machine': str(r.machineName),
    'Spare Part': str(r.partName),
    'Supplier': str(r.supplier),
    'Unit': str(r.unit),
    'Buffer': num(r.alertAt),
    'In Stock': num(r.currentStock),
    'Net Stock': num(r.netStock),
    'To Order Qty': num(r.toOrderQty),
    'Rate': num(r.rate),
    'GST %': num(r.gstPercent),
    'Sub Total': num(r.subTotal),
    'GST Amt': num(r.gstAmount),
    'Total': num(r.totalAmount),
    'Status': r.netStock <= 0 ? 'Out of Stock' : r.netStock <= r.alertAt ? 'Low Stock' : 'OK',
  })),
};

export const STOCK_ACTIVITY_SHEET: SheetDef = {
  name: 'Stock Activity',
  headers: ['Date & Time', 'Action', 'Part', 'Qty Changed', 'Previous Stock', 'New Stock', 'By', 'Remarks'],
  aliases: {
    'Action': 'actionType', 'Action Type': 'actionType',
    'Part': 'partName', 'Part Name': 'partName',
    'Qty Changed': 'quantity', 'Quantity': 'quantity', 'Qty': 'quantity',
    'Previous Stock': 'previousStock', 'Previous': 'previousStock',
    'New Stock': 'newStock',
    'By': 'performedBy', 'Performed By': 'performedBy',
    'Remarks': 'remarks',
  },
  sample: {
    'Date & Time': new Date().toLocaleString('en-IN'),
    'Action': 'StockIn',
    'Part': 'VND-01 - ACRYLIC GLASS',
    'Qty Changed': 10,
    'Previous Stock': 0,
    'New Stock': 10,
    'By': 'Admin',
    'Remarks': 'Opening balance',
  },
  toRows: data => data.map(s => ({
    'Date & Time': s.createdAt ? new Date(s.createdAt).toLocaleString('en-IN') : '',
    'Action': str(s.actionType),
    'Part': str(s.partName),
    'Qty Changed': num(s.quantity),
    'Previous Stock': num(s.previousStock),
    'New Stock': num(s.newStock),
    'By': str(s.performedBy),
    'Remarks': str(s.remarks),
  })),
};

export const CRM_CUSTOMERS_SHEET: SheetDef = {
  name: 'CRM Customers',
  headers: ['Company Name', 'Contact 1 Name', 'Contact 1 Phone', 'Contact 2 Name', 'Contact 2 Phone', 'Location', 'Address', 'Requirements', 'Status', 'Follow-Up Date', 'No Follow-Up'],
  aliases: {
    'Company Name': 'companyName', 'Company': 'companyName', 'Customer': 'companyName',
    'Contact 1 Name': 'contact1Name', 'Contact 1': 'contact1Name',
    'Contact 1 Phone': 'contact1Phone', 'Phone 1': 'contact1Phone', 'Phone': 'contact1Phone',
    'Contact 2 Name': 'contact2Name', 'Contact 2': 'contact2Name',
    'Contact 2 Phone': 'contact2Phone', 'Phone 2': 'contact2Phone',
    'Location': 'location', 'City': 'location',
    'Address': 'address',
    'Requirements': 'requirements', 'Notes': 'requirements',
    'Status': 'status',
    'Follow-Up Date': 'followUpDate', 'Follow Up Date': 'followUpDate',
    'No Follow-Up': 'noFollowUp', 'No Follow Up': 'noFollowUp',
  },
  sample: {
    'Company Name': 'ABC Enterprises',
    'Contact 1 Name': 'Rajesh Kumar',
    'Contact 1 Phone': '9876543210',
    'Contact 2 Name': '',
    'Contact 2 Phone': '',
    'Location': 'Mumbai',
    'Address': 'Andheri East',
    'Requirements': 'Auto NVM 50 x 2',
    'Status': 'Warm',
    'Follow-Up Date': todayStamp(),
    'No Follow-Up': 'No',
  },
  toRows: data => data.map(c => ({
    'Company Name': str(c.companyName),
    'Contact 1 Name': str(c.contact1Name),
    'Contact 1 Phone': str(c.contact1Phone),
    'Contact 2 Name': str(c.contact2Name),
    'Contact 2 Phone': str(c.contact2Phone),
    'Location': str(c.location),
    'Address': str(c.address),
    'Requirements': str(c.requirements),
    'Status': str(c.status),
    'Follow-Up Date': isoDate(c.followUpDate),
    'No Follow-Up': c.noFollowUp ? 'Yes' : 'No',
  })),
};

export const CRM_COMMS_SHEET: SheetDef = {
  name: 'CRM Communications',
  headers: ['Company Name', 'Date', 'Notes'],
  aliases: {
    'Company Name': 'companyName', 'Company': 'companyName',
    'Date': 'date',
    'Notes': 'notes', 'Communication': 'notes',
  },
  sample: {
    'Company Name': 'ABC Enterprises',
    'Date': todayStamp(),
    'Notes': 'Sent quotation via email',
  },
  toRows: data => data.map(cm => ({
    'Company Name': str(cm.companyName),
    'Date': isoDate(cm.date),
    'Notes': str(cm.notes),
  })),
};

export const HR_EMPLOYEES_SHEET: SheetDef = {
  name: 'HR Employees',
  headers: ['Name', 'Phone', 'Monthly Salary', 'Date of Joining', 'Last Working Day', 'Active'],
  aliases: {
    'Name': 'name', 'Employee Name': 'name', 'Employee': 'name',
    'Phone': 'phone',
    'Monthly Salary': 'monthlySalary', 'Salary': 'monthlySalary',
    'Date of Joining': 'dateOfJoining', 'Joining Date': 'dateOfJoining',
    'Last Working Day': 'lastWorkingDay',
    'Active': 'isActive', 'Status': 'isActive',
  },
  sample: {
    'Name': 'Imran Khan',
    'Phone': '9876543210',
    'Monthly Salary': 18000,
    'Date of Joining': todayStamp(),
    'Last Working Day': '',
    'Active': 'Yes',
  },
  toRows: data => data.map(e => ({
    'Name': str(e.name),
    'Phone': str(e.phone),
    'Monthly Salary': num(e.monthlySalary),
    'Date of Joining': isoDate(e.dateOfJoining),
    'Last Working Day': isoDate(e.lastWorkingDay),
    'Active': e.isActive ? 'Yes' : 'No',
  })),
};

export const HR_INCREMENTS_SHEET: SheetDef = {
  name: 'HR Increments',
  headers: ['Employee Name', 'Effective Date', 'New Monthly Salary', 'Note'],
  aliases: {
    'Employee Name': 'employeeName', 'Employee': 'employeeName', 'Name': 'employeeName',
    'Effective Date': 'effectiveDate', 'Date': 'effectiveDate',
    'New Monthly Salary': 'monthlySalary', 'Monthly Salary': 'monthlySalary', 'Salary': 'monthlySalary',
    'Note': 'note', 'Remarks': 'note',
  },
  sample: {
    'Employee Name': 'Imran Khan',
    'Effective Date': todayStamp(),
    'New Monthly Salary': 20000,
    'Note': 'Annual increment',
  },
  toRows: data => data.map(i => ({
    'Employee Name': str(i.employeeName),
    'Effective Date': isoDate(i.effectiveDate),
    'New Monthly Salary': num(i.monthlySalary),
    'Note': str(i.note),
  })),
};

export const HR_PAYROLL_SHEET: SheetDef = {
  name: 'HR Payroll',
  headers: ['Month', 'Employee Name', 'Monthly Salary', 'Employment Days', 'Prorated Salary', 'Absent Days', 'Absent Deduction', 'Overtime Hours', 'Overtime Pay', 'Other Expenses', 'Total Payable', 'Paid Total', 'Balance Due', 'Status'],
  aliases: {
    'Month': 'month',
    'Employee Name': 'employeeName', 'Employee': 'employeeName', 'Name': 'employeeName',
    'Monthly Salary': 'monthlySalary',
    'Prorated Salary': 'proratedSalary',
    'Absent Days': 'absentDays',
    'Overtime Hours': 'overtimeHours',
    'Other Expenses': 'otherExpenses',
  },
  sample: {
    'Month': todayStamp().slice(0, 7),
    'Employee Name': 'Imran Khan',
    'Monthly Salary': 18000,
    'Employment Days': 30,
    'Prorated Salary': 18000,
    'Absent Days': 1,
    'Absent Deduction': 600,
    'Overtime Hours': 4,
    'Overtime Pay': 300,
    'Other Expenses': 0,
    'Total Payable': 17700,
    'Paid Total': 0,
    'Balance Due': 17700,
    'Status': 'Unpaid',
  },
  toRows: data => data.map(p => ({
    'Month': str(p.month),
    'Employee Name': str(p.employeeName),
    'Monthly Salary': num(p.monthlySalary),
    'Employment Days': num(p.employmentDays),
    'Prorated Salary': num(p.proratedSalary),
    'Absent Days': num(p.absentDays),
    'Absent Deduction': num(p.absentDeduction),
    'Overtime Hours': num(p.overtimeHours),
    'Overtime Pay': num(p.overtimePay),
    'Other Expenses': num(p.otherExpenses),
    'Total Payable': num(p.totalPayable),
    'Paid Total': num(p.paidTotal),
    'Balance Due': num(p.balanceDue),
    'Status': str(p.status),
  })),
};

export const HR_PAYMENTS_SHEET: SheetDef = {
  name: 'HR Payments',
  headers: ['Employee Name', 'Month', 'Payment Date', 'Amount', 'Payment Type', 'Note'],
  aliases: {
    'Employee Name': 'employeeName', 'Employee': 'employeeName', 'Name': 'employeeName',
    'Month': 'month',
    'Payment Date': 'paymentDate', 'Date': 'paymentDate',
    'Amount': 'amount',
    'Payment Type': 'paymentType', 'Type': 'paymentType',
    'Note': 'note', 'Remarks': 'note',
  },
  sample: {
    'Employee Name': 'Imran Khan',
    'Month': todayStamp().slice(0, 7),
    'Payment Date': todayStamp(),
    'Amount': 5000,
    'Payment Type': 'advance',
    'Note': 'Cash advance',
  },
  toRows: data => data.map(p => ({
    'Employee Name': str(p.employeeName),
    'Month': str(p.month),
    'Payment Date': isoDate(p.paymentDate),
    'Amount': num(p.amount),
    'Payment Type': str(p.paymentType),
    'Note': str(p.note),
  })),
};

export const USERS_SHEET: SheetDef = {
  name: 'Users',
  headers: ['Name', 'Username', 'Role', 'Password', 'Created At'],
  aliases: {
    'Name': 'name', 'Full Name': 'name',
    'Username': 'username',
    'Role': 'role',
    'Password': 'password',
  },
  sample: {
    'Name': 'New User',
    'Username': 'newuser',
    'Role': 'sales',
    'Password': 'ChangeMe@123',
    'Created At': '',
  },
  toRows: data => data.map(u => ({
    'Name': str(u.name),
    'Username': str(u.username),
    'Role': str(u.role),
    'Password': '',
    'Created At': isoDate(u.createdAt),
  })),
};

export const ROLE_PERMISSIONS_SHEET: SheetDef = {
  name: 'Role Permissions',
  headers: ['Role', 'Module ID', 'Allowed'],
  aliases: {
    'Role': 'role',
    'Module ID': 'moduleId', 'Module': 'moduleId',
    'Allowed': 'allowed',
  },
  sample: {
    'Role': 'sales',
    'Module ID': 'orders',
    'Allowed': 'Yes',
  },
  toRows: data => data.map(p => ({
    'Role': str(p.role),
    'Module ID': str(p.moduleId),
    'Allowed': 'Yes',
  })),
};
