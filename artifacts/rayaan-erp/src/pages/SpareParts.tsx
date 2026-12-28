import React, { useState, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetSpareParts, usePostSpareParts, usePatchSparePartsId, useDeleteSparePartsId,
  usePostSparePartsIdAdjust, getGetSparePartsQueryKey, useGetMe,
} from '@workspace/api-client-react';
import { Pencil, Trash2, Upload } from 'lucide-react';
import { useLocation } from 'wouter';
import { toast } from 'sonner';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import { SPARE_PARTS_SHEET, downloadWorkbook, findSheet, mapSheetRows, todayStamp } from '../lib/excelSheets';

type SparePart = {
  id: number; partName: string; category: string; inStock: number;
  unit: string; alertAt: number; supplier?: string | null;
  rate: number; gstPercent: number; totalPerUnit: number;
  status: string; remarks?: string | null; createdAt: string;
};

const CATEGORIES = ['Electrical', 'Bearing', 'Belt', 'Motor', 'Blade', 'Gear', 'Shaft',
  'Spring', 'Seal', 'Filter', 'Fastener', 'VND', 'SND', 'Misc', 'Other'];
const UNITS = ['pcs', 'kg', 'meters', 'liters', 'sets', 'pairs'];
const ACTIONS = [
  { label: 'Receive (+)', value: 'Receive' },
  { label: 'Issue (-)',   value: 'Issue'   },
];

function StatusBadge({ status }: { status: string }) {
  if (status === 'Out') return (
    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-600 whitespace-nowrap">Out of stock</span>
  );
  if (status === 'Low') return (
    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-700 whitespace-nowrap">Low stock</span>
  );
  return (
    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-700">OK</span>
  );
}

function GstBadge({ pct }: { pct: number }) {
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${pct === 0 ? 'bg-blue-50 text-blue-500' : 'bg-purple-50 text-purple-600'}`}>
      {pct}%
    </span>
  );
}

const inp = "w-full border border-gray-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white";
const sel = inp;

const EMPTY_ADD = { partName: '', category: 'Electrical', unit: 'pcs', inStock: '0', alertAt: '5', supplier: '', rate: '0', gstPercent: '18' };
const EMPTY_ADJ = { partId: '', action: 'Receive', qty: '1', remark: '' };

function fmt(n: number) { return '₹' + n.toFixed(2); }

export default function SpareParts() {
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const { data: me } = useGetMe();
  const canWrite = me?.role === 'admin' || me?.role === 'production';

  const { data: parts = [], isLoading } = useGetSpareParts();
  const createMut = usePostSpareParts();
  const updateMut = usePatchSparePartsId();
  const deleteMut = useDeleteSparePartsId();
  const adjustMut = usePostSparePartsIdAdjust();

  const [add, setAdd]       = useState(EMPTY_ADD);
  const [adj, setAdj]       = useState(EMPTY_ADJ);
  const [editPart, setEditPart] = useState<SparePart | null>(null);
  const [editForm, setEditForm] = useState({ partName: '', category: '', unit: '', inStock: '', alertAt: '', supplier: '', rate: '', gstPercent: '', remarks: '' });
  const [search, setSearch] = useState('');

  const invalidate = () => qc.invalidateQueries({ queryKey: getGetSparePartsQueryKey() });

  // derived totals
  const addTotal = Number(add.rate) * (1 + Number(add.gstPercent) / 100);
  const totalInventoryValue = useMemo(() =>
    (parts as SparePart[]).reduce((sum, p) => sum + p.inStock * p.totalPerUnit, 0),
    [parts]
  );

  /* ── Add Part ── */
  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!add.partName.trim()) return;
    createMut.mutate({ data: {
      partName: add.partName.trim(), category: add.category, unit: add.unit,
      inStock: Number(add.inStock) || 0, alertAt: Number(add.alertAt) || 5,
      supplier: add.supplier.trim() || null,
      rate: Number(add.rate) || 0, gstPercent: Number(add.gstPercent) || 0,
    } as any }, { onSuccess: () => { invalidate(); setAdd(EMPTY_ADD); } });
  };

  /* ── Adjust ── */
  const handleAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adj.partId || !adj.qty) return;
    const qty = Math.abs(Number(adj.qty));
    const delta = adj.action === 'Issue' ? -qty : qty;
    adjustMut.mutate({ id: Number(adj.partId),
      data: { delta, actionType: adj.action === 'Issue' ? 'StockOut' : 'StockIn', remarks: adj.remark || null } as any,
    }, { onSuccess: () => { invalidate(); setAdj(EMPTY_ADJ); } });
  };

  /* ── Delete ── */
  const handleDelete = (p: SparePart) => {
    if (!window.confirm(`Delete "${p.partName}"?`)) return;
    deleteMut.mutate({ id: p.id }, { onSuccess: invalidate });
  };

  /* ── Open edit ── */
  const openEdit = (p: SparePart) => {
    setEditPart(p);
    setEditForm({ partName: p.partName, category: p.category, unit: p.unit,
      inStock: String(p.inStock), alertAt: String(p.alertAt),
      supplier: p.supplier ?? '', rate: String(p.rate), gstPercent: String(p.gstPercent),
      remarks: p.remarks ?? '' });
  };

  /* ── Save edit ── */
  const handleEditSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPart) return;
    updateMut.mutate({ id: editPart.id, data: {
      partName: editForm.partName.trim(), category: editForm.category, unit: editForm.unit,
      inStock: Number(editForm.inStock) || 0, alertAt: Number(editForm.alertAt) || 5,
      supplier: editForm.supplier.trim() || null,
      rate: Number(editForm.rate) || 0, gstPercent: Number(editForm.gstPercent) || 0,
      remarks: editForm.remarks.trim() || null,
    } as any }, { onSuccess: () => { invalidate(); setEditPart(null); } });
  };

  const editTotal = Number(editForm.rate) * (1 + Number(editForm.gstPercent) / 100);

  /* ── Filter ── */
  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return (parts as SparePart[]).filter(p =>
      !q || p.partName.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      (p.supplier ?? '').toLowerCase().includes(q)
    );
  }, [parts, search]);

  if (isLoading) return <div className="flex items-center justify-center h-64 text-gray-500">Loading…</div>;

  const card = "bg-white rounded-lg border border-gray-200 overflow-hidden";
  const head = "px-5 py-3 font-semibold text-gray-800 text-sm bg-white border-b border-gray-200";

  return (
    <div className="space-y-5">

      {/* ── Top header with Import / Export ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-800">Spare Parts Inventory</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Total inventory value: <span className="font-semibold text-indigo-600">{fmt(totalInventoryValue)}</span>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <ExcelImportExport
            title="Spare Parts"
            templateFilename="Spare-Parts"
            templateSheets={[SPARE_PARTS_SHEET]}
            canImport={canWrite}
            defaultMode="set"
            modeOptions={[
              { label: 'Set stock to file value', value: 'set', description: 'Best when re-importing an exported Spare Parts sheet' },
              { label: 'Add quantity to existing stock', value: 'add', description: 'Increases existing stock by the file quantity' },
            ]}
            importHint="Matches existing parts by Part Name. New parts are created automatically."
            onExport={() => {
              downloadWorkbook(`Spare-Parts-${todayStamp()}.xlsx`, [
                { name: SPARE_PARTS_SHEET.name, headers: SPARE_PARTS_SHEET.headers, rows: SPARE_PARTS_SHEET.toRows(parts as SparePart[]) },
              ]);
              toast.success('Spare Parts exported');
            }}
            onImport={async (wb, mode) => {
              const name = findSheet(wb.sheets, ['Spare Parts', 'Parts']) ?? wb.sheetNames[0];
              const rows = mapSheetRows(wb.sheets[name] ?? [], SPARE_PARTS_SHEET.aliases);
              const res = await postImport('/api/spare-parts/import-json', { rows, mode: mode ?? 'set' });
              invalidate();
              qc.invalidateQueries({ queryKey: ['to-order'] });
              qc.invalidateQueries({ queryKey: ['/api/stock-activity'] });
              return res;
            }}
          />
          {canWrite && (
            <button onClick={() => setLocation('/import-csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 text-sm font-medium rounded-md transition-colors whitespace-nowrap">
              <Upload className="w-4 h-4" />CSV Wizard
            </button>
          )}
        </div>
      </div>

      {/* ── Add spare part ── */}
      {canWrite && (
        <div className={card}>
          <div className="flex">
            <div className="w-1 bg-indigo-500 shrink-0 rounded-l-lg" />
            <div className="flex-1">
              <p className={head}>⚙ Add spare part</p>
              <form onSubmit={handleAdd} className="p-4 space-y-3">
                {/* Row 1 */}
                <div className="flex flex-wrap gap-3 items-end">
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-xs text-gray-500 mb-1">Part name</label>
                    <input className={inp} placeholder="e.g. Coin mechanism"
                      value={add.partName} onChange={e => setAdd(a => ({ ...a, partName: e.target.value }))} required />
                  </div>
                  <div className="w-36">
                    <label className="block text-xs text-gray-500 mb-1">Category</label>
                    <select className={sel} value={add.category} onChange={e => setAdd(a => ({ ...a, category: e.target.value }))}>
                      {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="w-24">
                    <label className="block text-xs text-gray-500 mb-1">Unit</label>
                    <select className={sel} value={add.unit} onChange={e => setAdd(a => ({ ...a, unit: e.target.value }))}>
                      {UNITS.map(u => <option key={u}>{u}</option>)}
                    </select>
                  </div>
                  <div className="w-28">
                    <label className="block text-xs text-gray-500 mb-1">Opening stock</label>
                    <input type="number" min="0" className={inp} value={add.inStock}
                      onChange={e => setAdd(a => ({ ...a, inStock: e.target.value }))} />
                  </div>
                  <div className="w-24">
                    <label className="block text-xs text-gray-500 mb-1">Alert below</label>
                    <input type="number" min="0" className={inp} value={add.alertAt}
                      onChange={e => setAdd(a => ({ ...a, alertAt: e.target.value }))} />
                  </div>
                  <div className="w-36">
                    <label className="block text-xs text-gray-500 mb-1">Supplier</label>
                    <input className={inp} placeholder="e.g. Ali Traders" value={add.supplier}
                      onChange={e => setAdd(a => ({ ...a, supplier: e.target.value }))} />
                  </div>
                </div>
                {/* Row 2 */}
                <div className="flex flex-wrap gap-3 items-end">
                  <div className="w-32">
                    <label className="block text-xs text-gray-500 mb-1">Rate (₹ per unit)</label>
                    <input type="number" min="0" step="0.01" className={inp} value={add.rate}
                      onChange={e => setAdd(a => ({ ...a, rate: e.target.value }))} />
                  </div>
                  <div className="w-24">
                    <label className="block text-xs text-gray-500 mb-1">GST %</label>
                    <input type="number" min="0" max="100" step="0.01" className={inp} value={add.gstPercent}
                      onChange={e => setAdd(a => ({ ...a, gstPercent: e.target.value }))} />
                  </div>
                  <div className="w-40">
                    <label className="block text-xs text-gray-500 mb-1">Total / unit (incl. GST)</label>
                    <div className="border border-indigo-300 bg-indigo-50 text-indigo-700 font-semibold rounded-md px-3 py-1.5 text-sm">
                      {fmt(isNaN(addTotal) ? 0 : addTotal)}
                    </div>
                  </div>
                  <div className="shrink-0 pb-0.5">
                    <button type="submit" disabled={createMut.isPending}
                      className="px-6 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-md disabled:opacity-60 transition-colors">
                      {createMut.isPending ? 'Adding…' : 'Add part'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ── Adjust stock ── */}
      {canWrite && (
        <div className={card}>
          <div className="flex">
            <div className="w-1 bg-green-500 shrink-0 rounded-l-lg" />
            <div className="flex-1">
              <p className={head}>⇄ Adjust stock</p>
              <form onSubmit={handleAdjust} className="p-4">
                <div className="flex flex-wrap gap-3 items-end">
                  <div className="flex-1 min-w-[180px]">
                    <label className="block text-xs text-gray-500 mb-1">Part</label>
                    <select className={sel} value={adj.partId} onChange={e => setAdj(a => ({ ...a, partId: e.target.value }))} required>
                      <option value="">Select part…</option>
                      {(parts as SparePart[]).map(p => <option key={p.id} value={p.id}>{p.partName}</option>)}
                    </select>
                  </div>
                  <div className="w-36">
                    <label className="block text-xs text-gray-500 mb-1">Action</label>
                    <select className={sel} value={adj.action} onChange={e => setAdj(a => ({ ...a, action: e.target.value }))}>
                      {ACTIONS.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
                    </select>
                  </div>
                  <div className="w-24">
                    <label className="block text-xs text-gray-500 mb-1">Qty</label>
                    <input type="number" min="0.01" step="0.01" className={inp} value={adj.qty}
                      onChange={e => setAdj(a => ({ ...a, qty: e.target.value }))} required />
                  </div>
                  <div className="flex-1 min-w-[160px]">
                    <label className="block text-xs text-gray-500 mb-1">Remark</label>
                    <input className={inp} placeholder="Supplier / PO ref" value={adj.remark}
                      onChange={e => setAdj(a => ({ ...a, remark: e.target.value }))} />
                  </div>
                  <div className="shrink-0">
                    <button type="submit" disabled={adjustMut.isPending}
                      className="px-5 py-1.5 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold rounded-md disabled:opacity-60 transition-colors">
                      {adjustMut.isPending ? 'Saving…' : 'Update stock'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ── Parts list ── */}
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-gray-200">
          <div>
            <p className="font-semibold text-gray-800 text-sm">Parts list</p>
            <p className="text-xs text-indigo-600 font-medium mt-0.5">
              Total inventory value: {fmt(totalInventoryValue)}
            </p>
          </div>
          <input className="border border-gray-300 rounded-md px-3 py-1.5 text-sm w-48 focus:outline-none focus:ring-2 focus:ring-indigo-400"
            placeholder="Search…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-500 uppercase tracking-wide border-b border-gray-100 bg-gray-50">
                {['Part Name','Category','Stock','Unit','Alert','Supplier','Rate (₹)','GST %','Total/Unit','Status',''].map(h => (
                  <th key={h} className="px-4 py-2.5 text-left font-medium whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map(p => (
                <tr key={p.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-2.5 font-medium text-gray-800 max-w-[160px] truncate" title={p.partName}>{p.partName}</td>
                  <td className="px-4 py-2.5 text-gray-600">{p.category}</td>
                  <td className={`px-4 py-2.5 font-bold ${p.status === 'Out' ? 'text-red-600' : p.status === 'Low' ? 'text-amber-600' : 'text-gray-800'}`}>{p.inStock}</td>
                  <td className="px-4 py-2.5 text-gray-600 capitalize">{p.unit}</td>
                  <td className="px-4 py-2.5 text-gray-600">{p.alertAt}</td>
                  <td className="px-4 py-2.5 text-gray-500 max-w-[110px] truncate" title={p.supplier ?? ''}>{p.supplier ? p.supplier.length > 12 ? p.supplier.slice(0,12)+'…' : p.supplier : '—'}</td>
                  <td className="px-4 py-2.5 text-gray-700 font-medium">{fmt(p.rate)}</td>
                  <td className="px-4 py-2.5"><GstBadge pct={p.gstPercent} /></td>
                  <td className="px-4 py-2.5 text-gray-700 font-medium">{fmt(p.totalPerUnit)}</td>
                  <td className="px-4 py-2.5"><StatusBadge status={p.status} /></td>
                  <td className="px-4 py-2.5">
                    {canWrite && (
                      <div className="flex gap-1.5">
                        <button onClick={() => openEdit(p)} className="p-1.5 border border-gray-300 rounded text-gray-500 hover:bg-gray-100 transition-colors"><Pencil className="w-3.5 h-3.5" /></button>
                        <button onClick={() => handleDelete(p)} className="p-1.5 border border-red-200 rounded text-red-400 hover:bg-red-50 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={11} className="px-4 py-12 text-center text-gray-400">
                  {search ? 'No parts match your search.' : 'No spare parts added yet.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Edit modal ── */}
      {editPart && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between sticky top-0 bg-white">
              <h3 className="font-semibold text-gray-800">Edit Part</h3>
              <button onClick={() => setEditPart(null)} className="text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
            </div>
            <form onSubmit={handleEditSave} className="p-6 space-y-4">
              <div>
                <label className="block text-xs text-gray-500 mb-1">Part name *</label>
                <input className={inp} required value={editForm.partName} onChange={e => setEditForm(f => ({ ...f, partName: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Category</label>
                  <select className={sel} value={editForm.category} onChange={e => setEditForm(f => ({ ...f, category: e.target.value }))}>
                    {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Unit</label>
                  <select className={sel} value={editForm.unit} onChange={e => setEditForm(f => ({ ...f, unit: e.target.value }))}>
                    {UNITS.map(u => <option key={u}>{u}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">In Stock</label>
                  <input type="number" min="0" step="0.01" className={inp} value={editForm.inStock} onChange={e => setEditForm(f => ({ ...f, inStock: e.target.value }))} />
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Alert below</label>
                  <input type="number" min="0" step="0.01" className={inp} value={editForm.alertAt} onChange={e => setEditForm(f => ({ ...f, alertAt: e.target.value }))} />
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Rate (₹ per unit)</label>
                  <input type="number" min="0" step="0.01" className={inp} value={editForm.rate} onChange={e => setEditForm(f => ({ ...f, rate: e.target.value }))} />
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">GST %</label>
                  <input type="number" min="0" max="100" step="0.01" className={inp} value={editForm.gstPercent} onChange={e => setEditForm(f => ({ ...f, gstPercent: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Total / unit (incl. GST)</label>
                <div className="border border-indigo-300 bg-indigo-50 text-indigo-700 font-semibold rounded-md px-3 py-1.5 text-sm">
                  {fmt(isNaN(editTotal) ? 0 : editTotal)}
                </div>
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Supplier</label>
                <input className={inp} placeholder="e.g. Ali Traders" value={editForm.supplier} onChange={e => setEditForm(f => ({ ...f, supplier: e.target.value }))} />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Remarks</label>
                <input className={inp} value={editForm.remarks} onChange={e => setEditForm(f => ({ ...f, remarks: e.target.value }))} />
              </div>
              <div className="flex gap-3 pt-1">
                <button type="submit" disabled={updateMut.isPending}
                  className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md text-sm disabled:opacity-60 transition-colors">
                  {updateMut.isPending ? 'Saving…' : 'Save changes'}
                </button>
                <button type="button" onClick={() => setEditPart(null)}
                  className="flex-1 py-2 border border-gray-300 text-gray-600 font-semibold rounded-md text-sm hover:bg-gray-50 transition-colors">
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
