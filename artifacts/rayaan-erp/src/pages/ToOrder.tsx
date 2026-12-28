import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useGetMe } from '@workspace/api-client-react';
import { AlertTriangle, RefreshCw, Printer, PackageSearch, Building2, ShoppingCart } from 'lucide-react';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import { cn } from '../components/ui';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import { TO_ORDER_SHEET, findSheet, mapSheetRows } from '../lib/excelSheets';

type ToOrderRow = {
  date: string;
  orderNo: string;
  customerName: string;
  machineName: string;
  orderQty: number;
  partId: number;
  partName: string;
  supplier: string;
  unit: string;
  currentStock: number;
  alertAt: number;
  orderDemand: number;
  totalPendingDemand: number;
  netStock: number;
  toOrderQty: number;
  rate: number;
  gstPercent: number;
  subTotal: number;
  gstAmount: number;
  totalAmount: number;
};

function fetchToOrder(): Promise<ToOrderRow[]> {
  return fetch('/api/to-order', { credentials: 'include' }).then(r => {
    if (!r.ok) throw new Error('Failed to load To Order data');
    return r.json();
  });
}

// ─── Status badge per row ───────────────────────────────────────────────────
function StockBadge({ netStock, alertAt }: { netStock: number; alertAt: number }) {
  if (netStock < 0) return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700 whitespace-nowrap">
      <AlertTriangle className="w-3 h-3" /> Deficit
    </span>
  );
  if (netStock <= alertAt) return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-700 whitespace-nowrap">
      Low Stock
    </span>
  );
  return null;
}

// ─── Summary card ─────────────────────────────────────────────────────────────
function SummaryCard({ icon: Icon, label, value, color }: {
  icon: React.ElementType; label: string; value: number | string; color: string;
}) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 flex items-center gap-4 shadow-sm">
      <div className={cn("w-11 h-11 rounded-lg flex items-center justify-center shrink-0", color)}>
        <Icon className="w-5 h-5 text-white" />
      </div>
      <div>
        <p className="text-2xl font-bold text-slate-800 leading-tight">{value}</p>
        <p className="text-xs text-slate-500 mt-0.5">{label}</p>
      </div>
    </div>
  );
}

function downloadExcel(rows: ToOrderRow[], supplierFilter: string) {
  // Build flat rows for the sheet
  const sheetRows = rows.map(r => ({
    'Date':             r.date,
    'Order No':         r.orderNo,
    'Customer':         r.customerName,
    'Machine':          r.machineName,
    'Spare Part':       r.partName,
    'Supplier':         r.supplier,
    'Unit':             r.unit,
    'Buffer Qty':       r.alertAt,
    'In Stock':         r.currentStock,
    'Net Stock':        r.netStock,
    'To Order Qty':     r.toOrderQty,
    'Rate (₹)':         r.rate,
    'GST %':            r.gstPercent,
    'Sub Total (₹)':    r.subTotal,
    'GST Amount (₹)':   r.gstAmount,
    'Total (₹)':        r.totalAmount,
    'Status':           r.netStock < 0 ? 'Deficit' : r.netStock <= r.alertAt ? 'Low Stock' : 'OK',
  }));

  // Append grand-total row
  const grandSubTotal = rows.reduce((s, r) => s + r.subTotal, 0);
  const grandGst      = rows.reduce((s, r) => s + r.gstAmount, 0);
  const grandTotal    = rows.reduce((s, r) => s + r.totalAmount, 0);
  sheetRows.push({
    'Date': '', 'Order No': '', 'Customer': '', 'Machine': '',
    'Spare Part': 'GRAND TOTAL', 'Supplier': '', 'Unit': '',
    'Buffer Qty': 0, 'In Stock': 0, 'Net Stock': 0, 'To Order Qty': 0,
    'Rate (₹)': 0, 'GST %': 0,
    'Sub Total (₹)': grandSubTotal,
    'GST Amount (₹)': grandGst,
    'Total (₹)': grandTotal,
    'Status': '',
  });

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'To Order');

  const suffix = supplierFilter === 'All' ? 'All' : supplierFilter.replace(/\s+/g, '_');
  const date   = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `ToOrder_${suffix}_${date}.xlsx`);
}

export default function ToOrder() {
  const queryClient = useQueryClient();
  const { data: me } = useGetMe();
  const canImport = me?.role === 'admin' || me?.role === 'production';
  const { data = [], isLoading, isError, refetch, isFetching } = useQuery<ToOrderRow[]>({
    queryKey: ['to-order'],
    queryFn: fetchToOrder,
    refetchInterval: 60_000, // auto-refresh every minute
  });

  const [supplierFilter, setSupplierFilter] = useState('All');

  // Unique suppliers for filter bar
  const suppliers = useMemo(() => {
    const s = new Set(data.map(r => r.supplier));
    return ['All', ...Array.from(s).sort()];
  }, [data]);

  const filtered = useMemo(() => {
    if (supplierFilter === 'All') return data;
    return data.filter(r => r.supplier === supplierFilter);
  }, [data, supplierFilter]);

  // Summary stats
  const uniqueParts     = new Set(data.map(r => r.partId)).size;
  const uniqueSuppliers = new Set(data.map(r => r.supplier).filter(s => s !== '—')).size;
  const deficitCount    = data.filter(r => r.netStock < 0).length;
  const grandTotal      = filtered.reduce((s, r) => s + r.totalAmount, 0);

  // Group filtered rows by supplier for banded display
  const grouped = useMemo(() => {
    const map = new Map<string, ToOrderRow[]>();
    for (const r of filtered) {
      const list = map.get(r.supplier) ?? [];
      list.push(r);
      map.set(r.supplier, list);
    }
    return map;
  }, [filtered]);

  if (isLoading) return (
    <div className="flex items-center justify-center h-64 text-slate-500">
      <RefreshCw className="w-5 h-5 animate-spin mr-2" /> Loading procurement list…
    </div>
  );

  if (isError) return (
    <div className="flex items-center justify-center h-64 text-red-500">
      <AlertTriangle className="w-5 h-5 mr-2" /> Failed to load data. Try refreshing.
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header actions */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">
          Spare parts at or below buffer qty — driven by pending orders & current stock levels.
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="flex items-center gap-1.5 px-3 py-2 text-sm border border-slate-300 rounded-md bg-white hover:bg-slate-50 text-slate-700 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", isFetching && "animate-spin")} /> Refresh
          </button>
          <ExcelImportExport
            title="To Order (Receive Stock)"
            templateFilename="To-Order"
            templateSheets={[TO_ORDER_SHEET]}
            canImport={canImport}
            importHint="Uploading a To Order sheet receives the listed quantities (To Order Qty or Received Qty) into Spare Parts stock and logs Stock In entries."
            onExport={() => {
              downloadExcel(filtered, supplierFilter);
              toast.success('To Order list exported');
            }}
            onImport={async (wb) => {
              const name = findSheet(wb.sheets, ['To Order']) ?? wb.sheetNames[0];
              const rows = mapSheetRows(wb.sheets[name] ?? [], TO_ORDER_SHEET.aliases);
              const res = await postImport('/api/to-order/import-stock', { rows });
              queryClient.invalidateQueries({ queryKey: ['to-order'] });
              queryClient.invalidateQueries({ queryKey: ['/api/spare-parts'] });
              queryClient.invalidateQueries({ queryKey: ['/api/stock-activity'] });
              return res;
            }}
          />
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-2 text-sm border border-slate-300 rounded-md bg-white hover:bg-slate-50 text-slate-700 transition-colors"
          >
            <Printer className="w-3.5 h-3.5" /> Print
          </button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-4 gap-4">
        <SummaryCard icon={PackageSearch}  label="Parts to order"      value={uniqueParts}     color="bg-blue-500" />
        <SummaryCard icon={Building2}      label="Unique suppliers"     value={uniqueSuppliers} color="bg-violet-500" />
        <SummaryCard icon={AlertTriangle}  label="In deficit (rows)"   value={deficitCount}    color={deficitCount > 0 ? "bg-red-500" : "bg-emerald-500"} />
        <SummaryCard icon={ShoppingCart}   label="Total order value"   value={`₹${grandTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`} color="bg-emerald-600" />
      </div>

      {data.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-16 flex flex-col items-center gap-3 text-slate-400">
          <ShoppingCart className="w-10 h-10 opacity-40" />
          <p className="font-medium">All parts are well-stocked</p>
          <p className="text-sm">No parts are below their buffer quantity right now.</p>
        </div>
      ) : (
        <>
          {/* Supplier filter tabs */}
          <div className="flex gap-2 flex-wrap">
            {suppliers.map(s => (
              <button
                key={s}
                onClick={() => setSupplierFilter(s)}
                className={cn(
                  "px-3 py-1.5 rounded-full text-sm font-medium border transition-colors",
                  supplierFilter === s
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-white text-slate-600 border-slate-300 hover:border-slate-400"
                )}
              >
                {s}
                {s !== 'All' && (
                  <span className="ml-1.5 opacity-60">
                    ({data.filter(r => r.supplier === s).length})
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Table — grouped by supplier */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden print:shadow-none">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs">
                  <th className="text-left px-3 py-3 font-semibold w-24">Date</th>
                  <th className="text-left px-3 py-3 font-semibold">Order No</th>
                  <th className="text-left px-3 py-3 font-semibold">Customer</th>
                  <th className="text-left px-3 py-3 font-semibold">Machine</th>
                  <th className="text-left px-3 py-3 font-semibold">Spare Part</th>
                  <th className="text-left px-3 py-3 font-semibold">Supplier</th>
                  <th className="text-right px-3 py-3 font-semibold">Unit</th>
                  <th className="text-right px-3 py-3 font-semibold">Buffer</th>
                  <th className="text-right px-3 py-3 font-semibold">In Stock</th>
                  <th className="text-right px-3 py-3 font-semibold">Net Stock</th>
                  <th className="text-right px-3 py-3 font-semibold text-blue-700">To Order</th>
                  <th className="text-right px-3 py-3 font-semibold">Rate (₹)</th>
                  <th className="text-right px-3 py-3 font-semibold">GST%</th>
                  <th className="text-right px-3 py-3 font-semibold">Sub Total</th>
                  <th className="text-right px-3 py-3 font-semibold">GST Amt</th>
                  <th className="text-right px-3 py-3 font-semibold text-emerald-700">Total (₹)</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {Array.from(grouped.entries()).map(([supplier, rows]) => {
                  const supplierTotal = rows.reduce((s, r) => s + r.totalAmount, 0);
                  return (
                  <React.Fragment key={supplier}>
                    {/* Supplier group header */}
                    <tr className="bg-violet-50 border-t border-b border-violet-100">
                      <td colSpan={17} className="px-3 py-2">
                        <span className="flex items-center gap-2 text-violet-700 font-semibold text-xs uppercase tracking-wide">
                          <Building2 className="w-3.5 h-3.5" />
                          {supplier === '—' ? 'No Supplier Assigned' : supplier}
                          <span className="font-normal text-violet-500">({rows.length} {rows.length === 1 ? 'item' : 'items'})</span>
                          <span className="ml-auto font-semibold text-violet-700">
                            Supplier total: ₹{supplierTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                          </span>
                        </span>
                      </td>
                    </tr>
                    {rows.map((row, idx) => (
                      <tr
                        key={`${row.partId}-${row.orderNo}-${idx}`}
                        className={cn(
                          "border-b border-slate-100 transition-colors hover:bg-slate-50/50 text-sm",
                          row.netStock < 0
                            ? "bg-red-50/40"
                            : row.netStock <= row.alertAt
                            ? "bg-amber-50/30"
                            : ""
                        )}
                      >
                        <td className="px-3 py-2.5 text-slate-500 text-xs font-mono">{row.date}</td>
                        <td className="px-3 py-2.5 font-semibold text-slate-700">{row.orderNo}</td>
                        <td className="px-3 py-2.5 text-slate-600">{row.customerName}</td>
                        <td className="px-3 py-2.5 text-slate-600">{row.machineName}</td>
                        <td className="px-3 py-2.5 font-medium text-slate-800">{row.partName}</td>
                        <td className="px-3 py-2.5 text-slate-600">{row.supplier}</td>
                        <td className="px-3 py-2.5 text-right text-slate-500">{row.unit}</td>
                        <td className="px-3 py-2.5 text-right text-slate-500">{row.alertAt}</td>
                        <td className="px-3 py-2.5 text-right font-medium text-slate-700">{row.currentStock}</td>
                        <td className={cn(
                          "px-3 py-2.5 text-right font-bold",
                          row.netStock < 0 ? "text-red-600" : "text-amber-600"
                        )}>
                          {row.netStock % 1 === 0 ? row.netStock : row.netStock.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <span className="font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded text-xs">
                            {row.toOrderQty} {row.unit}
                          </span>
                        </td>
                        {/* ── Money columns ── */}
                        <td className="px-3 py-2.5 text-right text-slate-600">
                          {row.rate > 0 ? `₹${row.rate.toLocaleString('en-IN')}` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-500">
                          {row.gstPercent > 0 ? `${row.gstPercent}%` : '0%'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-700">
                          {row.subTotal > 0 ? `₹${row.subTotal.toLocaleString('en-IN')}` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-500">
                          {row.gstAmount > 0 ? `₹${row.gstAmount.toLocaleString('en-IN')}` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {row.totalAmount > 0 ? (
                            <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded text-xs">
                              ₹{row.totalAmount.toLocaleString('en-IN')}
                            </span>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-2.5">
                          <StockBadge netStock={row.netStock} alertAt={row.alertAt} />
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                  );
                })}
              </tbody>
              {/* Grand total footer */}
              <tfoot>
                <tr className="bg-slate-800 text-white text-sm">
                  <td colSpan={13} className="px-3 py-3 font-semibold text-right text-slate-300">Grand Total</td>
                  <td className="px-3 py-3 text-right font-semibold">
                    ₹{filtered.reduce((s, r) => s + r.subTotal, 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold text-slate-300">
                    ₹{filtered.reduce((s, r) => s + r.gstAmount, 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </td>
                  <td className="px-3 py-3 text-right font-bold text-emerald-300 text-base">
                    ₹{grandTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </td>
                  <td className="px-3 py-3" />
                </tr>
              </tfoot>
            </table>
          </div>

          <p className="text-xs text-slate-400 text-right print:hidden">
            Showing {filtered.length} requirement{filtered.length !== 1 ? 's' : ''} · sorted by supplier then date
          </p>
        </>
      )}
    </div>
  );
}
