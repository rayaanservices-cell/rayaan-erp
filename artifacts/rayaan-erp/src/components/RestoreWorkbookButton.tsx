import React, { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Upload, X, AlertTriangle, CheckCircle2, Loader2, FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import { parseWorkbookFile } from '../lib/excelSheets';
import { Button } from './ui';

const SHEET_MAP: { key: string; sheet: string; label: string }[] = [
  { key: 'orders',             sheet: 'Orders',             label: 'Orders' },
  { key: 'orderItems',         sheet: 'Order Items',        label: 'Order Items' },
  { key: 'production',         sheet: 'Production',         label: 'Production' },
  { key: 'dispatch',           sheet: 'Dispatch',           label: 'Dispatch' },
  { key: 'customerPayments',   sheet: 'Customer Payments',  label: 'Customer Payments' },
  { key: 'invoiceItems',       sheet: 'Invoice Items',      label: 'Invoice Items' },
  { key: 'expenses',           sheet: 'Expenses',           label: 'Expenses' },
  { key: 'vendorLedger',       sheet: 'Vendor Ledger',      label: 'Vendor Ledger' },
  { key: 'gstEntries',         sheet: 'GST Register',       label: 'GST Register' },
  { key: 'spareParts',         sheet: 'Spare Parts',        label: 'Spare Parts' },
  { key: 'machines',           sheet: 'Machines',           label: 'Machines' },
  { key: 'machineBom',         sheet: 'Machine BOM',        label: 'Machine BOM' },
  { key: 'machineExpenses',    sheet: 'Machine Expenses',   label: 'Machine Expenses' },
  { key: 'stockActivity',      sheet: 'Stock Activity',     label: 'Stock Activity' },
  { key: 'crmCustomers',       sheet: 'CRM Customers',      label: 'CRM Customers' },
  { key: 'crmCommunications',  sheet: 'CRM Communications', label: 'CRM Communications' },
  { key: 'hrEmployees',        sheet: 'HR Employees',       label: 'HR Employees' },
  { key: 'hrSalaryIncrements', sheet: 'Salary Increments',  label: 'Salary Increments' },
  { key: 'hrPayroll',          sheet: 'Monthly Payroll',    label: 'Monthly Payroll' },
  { key: 'hrSalaryPayments',   sheet: 'Salary Payments',    label: 'Salary Payments' },
  { key: 'rolePermissions',    sheet: 'Role Permissions',   label: 'Role Permissions' },
];

export function RestoreWorkbookButton() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState('');
  const [payload, setPayload] = useState<Record<string, Record<string, unknown>[]> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Record<string, number> | null>(null);

  const reset = () => {
    setFileName('');
    setPayload(null);
    setError('');
    setDone(null);
  };

  const close = () => {
    if (loading) return;
    setOpen(false);
    reset();
  };

  const handleFile = async (file: File) => {
    setError('');
    setDone(null);
    try {
      const wb = await parseWorkbookFile(file);
      const next: Record<string, Record<string, unknown>[]> = {};
      let total = 0;
      for (const m of SHEET_MAP) {
        const rows = wb.sheets[m.sheet] ?? [];
        next[m.key] = rows;
        total += rows.length;
      }
      if (total === 0) {
        setError('No recognized Rayaan ERP backup sheets found in this file.');
        return;
      }
      setFileName(file.name);
      setPayload(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read Excel workbook.');
    }
  };

  const handleRestore = async () => {
    if (!payload) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/restore-workbook', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Restore failed (HTTP ${res.status})`);
      setDone(data.counts ?? {});
      qc.invalidateQueries();
      toast.success('Workbook restored successfully', {
        description: 'All operational tables have been updated.',
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Restore failed.');
    } finally {
      setLoading(false);
    }
  };

  const detectedTotal = payload
    ? Object.values(payload).reduce((sum, rows) => sum + rows.length, 0)
    : 0;

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className="text-indigo-700 border-indigo-300 hover:bg-indigo-50"
      >
        <Upload className="w-4 h-4 mr-2" />
        Restore Workbook
      </Button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={close}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-indigo-50 flex items-center justify-center">
                  <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Restore from Workbook</h3>
                  <p className="text-xs text-slate-500">Upload a Replit export (`Rayaan-ERP-All-Data-*.xlsx`) to restore all tabs at once</p>
                </div>
              </div>
              <button
                type="button"
                onClick={close}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              {done ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-6 text-center space-y-4">
                  <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                  <h4 className="text-lg font-bold text-slate-900">Restore complete!</h4>
                  <p className="text-xs text-slate-600">
                    All operational tables were replaced atomically in one transaction. Your login accounts were kept intact.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-left max-h-56 overflow-y-auto pt-2">
                    {SHEET_MAP.map(m => (
                      <div key={m.key} className="bg-white border border-emerald-100 rounded-md px-3 py-1.5 flex items-center justify-between text-xs">
                        <span className="text-slate-600 truncate mr-2">{m.label}</span>
                        <span className="font-bold text-emerald-700">{done[m.key] ?? 0}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : !payload ? (
                <div
                  onClick={() => fileRef.current?.click()}
                  className="border-2 border-dashed border-indigo-200 bg-indigo-50/40 hover:bg-indigo-50 rounded-xl p-12 text-center cursor-pointer transition-colors"
                >
                  <Upload className="w-10 h-10 text-indigo-500 mx-auto mb-3" />
                  <p className="font-semibold text-indigo-700">Click to select `Rayaan-ERP-All-Data-*.xlsx`</p>
                  <p className="text-xs text-indigo-400 mt-1">
                    Restores all 21 operational tables preserving IDs &amp; links (users/passwords are untouched)
                  </p>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".xlsx,.xls"
                    className="hidden"
                    onChange={e => {
                      const f = e.target.files?.[0];
                      if (f) void handleFile(f);
                      e.target.value = '';
                    }}
                  />
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-3.5 text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">This replaces all current operational data.</p>
                      <p className="mt-0.5">
                        Loaded <strong>{fileName}</strong> ({detectedTotal} total rows across {SHEET_MAP.filter(m => (payload[m.key]?.length ?? 0) > 0).length} sheets).
                        Existing user logins and passwords will <strong>not</strong> be changed.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {SHEET_MAP.map(m => {
                      const count = payload[m.key]?.length ?? 0;
                      return (
                        <div
                          key={m.key}
                          className={`rounded-md border px-3 py-2 flex items-center justify-between text-xs ${
                            count > 0 ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-100 text-slate-400'
                          }`}
                        >
                          <span className="truncate mr-2">{m.label}</span>
                          <span className="font-bold">{count}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg p-3">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-slate-200 bg-slate-50">
              {done ? (
                <Button onClick={close}>Done</Button>
              ) : (
                <>
                  {payload && (
                    <Button variant="outline" onClick={reset} disabled={loading}>
                      Choose another file
                    </Button>
                  )}
                  <Button variant="outline" onClick={close} disabled={loading}>
                    Cancel
                  </Button>
                  <Button
                    onClick={() => void handleRestore()}
                    disabled={!payload || loading}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white"
                  >
                    {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                    {loading ? 'Restoring…' : 'Restore All Data'}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
