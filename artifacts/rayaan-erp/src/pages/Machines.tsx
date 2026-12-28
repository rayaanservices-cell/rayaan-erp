import React, { useState, useCallback, useEffect } from 'react';
import { useQueryClient, useQuery, useMutation, useQueries } from '@tanstack/react-query';
import {
  useGetMachines, usePostMachines, useDeleteMachinesId,
  getGetMachinesQueryKey, useGetMe, useGetSpareParts,
  type Machine as ApiMachine,
  type SparePart as ApiSparePart,
} from '@workspace/api-client-react';
import { Plus, Trash2, Info, Save, X, PackagePlus, Copy, ChevronDown, ChevronUp, Pencil, Check, FileDown } from 'lucide-react';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import {
  MACHINES_SHEET,
  MACHINE_BOM_SHEET,
  MACHINE_EXPENSES_SHEET,
  downloadWorkbook,
  findSheet,
  mapSheetRows,
  todayStamp,
} from '../lib/excelSheets';

// ─── Types ────────────────────────────────────────────────────────────────────
// Use the generated API types directly; these match the OpenAPI spec
type Machine = ApiMachine & { machineType?: string | null; model?: string | null; createdBy?: string | null };
type SparePart = ApiSparePart; // rate/gstPercent/inStock are numbers from the API
type BomRow = {
  id: number; sparePartId: number; partName: string; qty: string;
  unit: string; rate: string; gstPercent: string; inStock: string; lineCost: number;
};
type Expense = { id?: number; name: string; amount: string };

const MACHINE_TYPES = [
  'Auto Sanitary NVM',
  'Manual Napkin vending Machine',
  'Incinerator',
  'Napkin Machine',
  'Other',
];

const typeColor: Record<string, { border: string; label: string; badge: string }> = {
  'Auto Sanitary NVM': { border: 'border-l-blue-500', label: 'text-blue-600', badge: 'bg-blue-100 text-blue-700' },
  'Incinerator': { border: 'border-l-orange-500', label: 'text-orange-600', badge: 'bg-orange-100 text-orange-700' },
  'Napkin Machine': { border: 'border-l-purple-500', label: 'text-purple-600', badge: 'bg-purple-100 text-purple-700' },
  'Other': { border: 'border-l-slate-400', label: 'text-slate-500', badge: 'bg-slate-100 text-slate-600' },
};
function getTypeColors(t?: string | null) {
  return typeColor[t ?? ''] ?? typeColor['Other'];
}

function fmt(n: number) {
  return '₹' + n.toFixed(2);
}
function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ─── BOM hooks (raw fetch, not in openapi spec) ───────────────────────────────
function useBom(machineId: number) {
  return useQuery<BomRow[]>({
    queryKey: ['machine-bom', machineId],
    queryFn: () => fetchMachineBom(machineId),
  });
}
function useExpenses(machineId: number) {
  return useQuery<Expense[]>({
    queryKey: ['machine-expenses', machineId],
    queryFn: () => fetchMachineExpenses(machineId),
  });
}

async function fetchMachineBom(machineId: number): Promise<BomRow[]> {
  const res = await fetch(`/api/machines/${machineId}/bom`, { credentials: 'include' });
  if (!res.ok) throw new Error('Failed to load BOM');
  return res.json();
}

async function fetchMachineExpenses(machineId: number): Promise<Expense[]> {
  const res = await fetch(`/api/machines/${machineId}/expenses`, { credentials: 'include' });
  if (!res.ok) throw new Error('Failed to load expenses');
  return res.json();
}

type MachineCostSummaryRow = {
  id: number;
  machineName: string;
  machineType: string;
  model: string;
  totalCost: number;
  gst: number;
};

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function machineTypeSortOrder(machineType: string) {
  const type = machineType.toLowerCase();
  if (type.includes('manual')) return 0;
  if (type.includes('auto')) return 1;
  if (type.includes('incinerator')) return 2;
  return 3;
}

function compareMachineTypeAndName(
  a: { machineType?: string | null; machineName: string },
  b: { machineType?: string | null; machineName: string },
) {
  return machineTypeSortOrder(a.machineType || '—') - machineTypeSortOrder(b.machineType || '—') ||
    a.machineName.localeCompare(b.machineName, 'en-IN', { sensitivity: 'base' });
}

function MachineCostTable({ machines }: { machines: Machine[] }) {
  const [additionPercent, setAdditionPercent] = useState('30');
  const bomQueries = useQueries({
    queries: machines.map(machine => ({
      queryKey: ['machine-bom', machine.id],
      queryFn: () => fetchMachineBom(machine.id),
    })),
  });
  const expenseQueries = useQueries({
    queries: machines.map(machine => ({
      queryKey: ['machine-expenses', machine.id],
      queryFn: () => fetchMachineExpenses(machine.id),
    })),
  });
  const loadingCosts = bomQueries.some(query => query.isLoading) || expenseQueries.some(query => query.isLoading);
  const hasCostError = bomQueries.some(query => query.isError) || expenseQueries.some(query => query.isError);
  const parsedAdditionPercent = Number(additionPercent);
  const safeAdditionPercent = Number.isFinite(parsedAdditionPercent) ? Math.max(0, parsedAdditionPercent) : 0;

  const rows: MachineCostSummaryRow[] = machines
    .map((machine, index) => {
      const baseCost =
        (bomQueries[index]?.data ?? []).reduce((sum, part) => sum + Number(part.lineCost || 0), 0) +
        (expenseQueries[index]?.data ?? []).reduce((sum, expense) => sum + (Number(expense.amount) || 0), 0);
      const markedUpCost = roundMoney(baseCost * (1 + safeAdditionPercent / 100));
      const totalCost = Math.ceil(markedUpCost / 50) * 50;
      return {
        id: machine.id,
        machineName: machine.machineName,
        machineType: machine.machineType || '—',
        model: machine.model || '—',
        totalCost,
        gst: roundMoney(totalCost * 0.18),
      };
    })
    .sort(compareMachineTypeAndName);

  const downloadTable = () => {
    const sheetRows = rows.map(row => ({
      'Name of Machine': row.machineName,
      'Type / Category of Machine': row.machineType,
      'Model / Variant': row.model,
      'Total Cost (₹)': row.totalCost,
      'GST 18% (₹)': row.gst,
    }));
    const sheet = XLSX.utils.json_to_sheet(sheetRows, {
      header: ['Name of Machine', 'Type / Category of Machine', 'Model / Variant', 'Total Cost (₹)', 'GST 18% (₹)'],
    });
    sheet['!cols'] = [{ wch: 38 }, { wch: 30 }, { wch: 24 }, { wch: 18 }, { wch: 16 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Machine Cost Summary');
    const date = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `Machine_Cost_Summary_${date}.xlsx`);
  };

  return (
    <section className="overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
        <div>
          <h2 className="text-base font-bold text-slate-800">Machine Cost Summary</h2>
          <p className="mt-1 text-xs text-slate-500">
            Total Cost = machine BOM and expenses + {safeAdditionPercent}% addition, rounded up to the next ₹50; GST = 18% of Total Cost.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="machine-cost-addition-percent" className="mb-1 block text-xs font-semibold text-slate-600">
              Addition (%)
            </label>
            <div className="relative">
              <input
                id="machine-cost-addition-percent"
                type="number"
                min="0"
                step="0.1"
                value={additionPercent}
                onChange={event => setAdditionPercent(event.target.value)}
                className="w-28 rounded-lg border border-slate-200 px-3 py-2 pr-8 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                aria-label="Custom percentage addition to machine cost"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">%</span>
            </div>
          </div>
          <button
            type="button"
            onClick={downloadTable}
            disabled={loadingCosts || hasCostError || rows.length === 0}
            className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="button-download-machine-cost-summary"
          >
            <FileDown className="h-4 w-4" />
            Download table
          </button>
        </div>
      </div>
      {hasCostError && (
        <p className="border-b border-red-100 bg-red-50 px-5 py-3 text-sm text-red-700">
          Machine costs could not be loaded. Refresh the page and try again.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-5 py-3 font-semibold">Name of Machine</th>
              <th className="px-5 py-3 font-semibold">Type / Category of Machine</th>
              <th className="px-5 py-3 font-semibold">Model / Variant</th>
              <th className="px-5 py-3 text-right font-semibold">Total Cost</th>
              <th className="px-5 py-3 text-right font-semibold">GST (18%)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(row => (
              <tr key={row.id} className="text-slate-700">
                <td className="px-5 py-3 font-semibold">{row.machineName}</td>
                <td className="px-5 py-3">{row.machineType}</td>
                <td className="px-5 py-3">{row.model}</td>
                <td className="px-5 py-3 text-right font-semibold">
                  {loadingCosts ? 'Loading…' : hasCostError ? '—' : fmt(row.totalCost)}
                </td>
                <td className="px-5 py-3 text-right">{loadingCosts ? 'Loading…' : hasCostError ? '—' : fmt(row.gst)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-slate-400">No machines to list yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function useAddBomPart(machineId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ sparePartId, qty }: { sparePartId: number; qty: number }) => {
      const res = await fetch(`/api/machines/${machineId}/bom`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sparePartId, qty }),
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error ?? 'Failed'); }
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['machine-bom', machineId] }),
  });
}
function useUpdateBomQty(machineId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ bomId, qty }: { bomId: number; qty: number }) => {
      const res = await fetch(`/api/machines/${machineId}/bom/${bomId}`, {
        method: 'PATCH', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qty }),
      });
      if (!res.ok) throw new Error('Failed to update qty');
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['machine-bom', machineId] }),
  });
}
function useRemoveBomPart(machineId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (bomId: number) => {
      await fetch(`/api/machines/${machineId}/bom/${bomId}`, {
        method: 'DELETE', credentials: 'include',
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['machine-bom', machineId] }),
  });
}
function useSaveExpenses(machineId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (expenses: Array<{ name: string; amount: string }>) => {
      const res = await fetch(`/api/machines/${machineId}/expenses`, {
        method: 'PUT', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expenses }),
      });
      if (!res.ok) throw new Error('Failed to save expenses');
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['machine-expenses', machineId] }),
  });
}

function useUpdateMachine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, machineName, machineType, model }: {
      id: number; machineName: string; machineType?: string | null; model?: string | null;
    }) => {
      const res = await fetch(`/api/machines/${id}`, {
        method: 'PATCH', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ machineName, machineType: machineType || null, model: model || null }),
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error ?? 'Failed to update'); }
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: getGetMachinesQueryKey() }),
  });
}

function useCloneMachine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      sourceId, machineName, machineType, model,
    }: { sourceId: number; machineName: string; machineType?: string | null; model?: string | null }) => {
      const res = await fetch(`/api/machines/${sourceId}/clone`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ machineName, machineType, model }),
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error ?? 'Failed to clone machine'); }
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: getGetMachinesQueryKey() }),
  });
}

// ─── Machine Card ─────────────────────────────────────────────────────────────
function MachineCard({
  machine, spareParts, canWrite, onDelete,
}: {
  machine: Machine; spareParts: SparePart[]; canWrite: boolean; onDelete: (m: Machine) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  // Inline edit state
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ machineName: '', machineType: '', model: '' });
  const [editError, setEditError] = useState('');
  const updateMut = useUpdateMachine();

  const openEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditForm({
      machineName: machine.machineName,
      machineType: machine.machineType ?? '',
      model: machine.model ?? '',
    });
    setEditError('');
    setEditing(true);
  };

  const handleSaveEdit = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!editForm.machineName.trim()) { setEditError('Name is required'); return; }
    try {
      await updateMut.mutateAsync({
        id: machine.id,
        machineName: editForm.machineName.trim(),
        machineType: editForm.machineType || null,
        model: editForm.model.trim() || null,
      });
      setEditing(false);
    } catch (err: any) {
      setEditError(err.message ?? 'Failed to save');
    }
  };

  const cancelEdit = (e: React.MouseEvent) => { e.stopPropagation(); setEditing(false); };

  const colors = getTypeColors(editing ? editForm.machineType : machine.machineType);
  const { data: bom = [], isLoading: bomLoading } = useBom(machine.id);
  const { data: serverExpenses = [] } = useExpenses(machine.id);
  const addPartMut = useAddBomPart(machine.id);
  const updateQtyMut = useUpdateBomQty(machine.id);
  const removePartMut = useRemoveBomPart(machine.id);
  const saveExpensesMut = useSaveExpenses(machine.id);
  const cloneMut = useCloneMachine();

  // Clone dialog state
  const [showClone, setShowClone] = useState(false);
  const [cloneForm, setCloneForm] = useState({ machineName: '', machineType: '', model: '' });
  const [cloneError, setCloneError] = useState('');

  const openCloneDialog = () => {
    setCloneForm({
      machineName: `Copy of ${machine.machineName}`,
      machineType: machine.machineType ?? '',
      model: machine.model ?? '',
    });
    setCloneError('');
    setShowClone(true);
  };

  const handleCloneConfirm = async () => {
    if (!cloneForm.machineName.trim()) { setCloneError('Machine name is required'); return; }
    setCloneError('');
    try {
      await cloneMut.mutateAsync({
        sourceId: machine.id,
        machineName: cloneForm.machineName.trim(),
        machineType: cloneForm.machineType || null,
        model: cloneForm.model.trim() || null,
      });
      setShowClone(false);
    } catch (err: any) {
      setCloneError(err.message ?? 'Failed to duplicate machine');
    }
  };

  // Local expenses state (mirrors server, editable before save)
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expensesDirty, setExpensesDirty] = useState(false);
  useEffect(() => {
    setExpenses(serverExpenses.map(e => ({ id: e.id, name: e.name, amount: e.amount })));
    setExpensesDirty(false);
  }, [serverExpenses]);

  // Add part state
  const [selectedPartId, setSelectedPartId] = useState('');
  const [addQty, setAddQty] = useState('1');
  const [editingQty, setEditingQty] = useState<{ bomId: number; val: string } | null>(null);

  // All spare parts are available; no restriction on duplicates
  const availableParts = spareParts;

  const handleAddPart = async () => {
    if (!selectedPartId) return;
    const partId = Number(selectedPartId);
    const qty = Number(addQty) || 1;
    // If part already exists in BOM, accumulate qty via PATCH instead of POST
    const existing = bom.find(b => b.sparePartId === partId);
    if (existing) {
      await updateQtyMut.mutateAsync({ bomId: existing.id, qty: Number(existing.qty) + qty });
    } else {
      await addPartMut.mutateAsync({ sparePartId: partId, qty });
    }
    setSelectedPartId('');
    setAddQty('1');
  };

  const handleQtyBlur = async (bomId: number) => {
    if (!editingQty || editingQty.bomId !== bomId) return;
    const qty = Number(editingQty.val);
    if (qty > 0) await updateQtyMut.mutateAsync({ bomId, qty });
    setEditingQty(null);
  };

  const addExpenseRow = () => {
    setExpenses(prev => [...prev, { name: '', amount: '0' }]);
    setExpensesDirty(true);
  };
  const updateExpense = (idx: number, field: 'name' | 'amount', value: string) => {
    setExpenses(prev => prev.map((e, i) => i === idx ? { ...e, [field]: value } : e));
    setExpensesDirty(true);
  };
  const removeExpense = (idx: number) => {
    setExpenses(prev => prev.filter((_, i) => i !== idx));
    setExpensesDirty(true);
  };
  const handleSaveExpenses = async () => {
    await saveExpensesMut.mutateAsync(expenses.map(e => ({ name: e.name, amount: e.amount })));
    setExpensesDirty(false);
  };

  // Cost estimate
  const partsSubtotal = bom.reduce((s, b) => s + b.lineCost, 0);
  const expensesSubtotal = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const totalCost = partsSubtotal + expensesSubtotal;

  return (
    <div className={`bg-white rounded-xl shadow-sm border border-slate-100 border-l-4 ${colors.border} overflow-hidden`}>
      {/* Header — always visible */}
      <div
        className="flex items-center justify-between p-5 pb-4 cursor-pointer select-none"
        onClick={() => setExpanded(v => !v)}
      >
        {/* Left: identity */}
        <div className="flex-1 min-w-0" onClick={e => editing && e.stopPropagation()}>
          {editing ? (
            <div className="space-y-2 pr-2" onClick={e => e.stopPropagation()}>
              <input
                autoFocus
                type="text"
                value={editForm.machineName}
                onChange={e => setEditForm(f => ({ ...f, machineName: e.target.value }))}
                placeholder="Machine name *"
                className="w-full rounded-lg border border-indigo-300 px-3 py-1.5 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-300"
              />
              <div className="flex gap-2">
                <select
                  value={editForm.machineType}
                  onChange={e => setEditForm(f => ({ ...f, machineType: e.target.value }))}
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                >
                  <option value="">No type</option>
                  {MACHINE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                <input
                  type="text"
                  value={editForm.model}
                  onChange={e => setEditForm(f => ({ ...f, model: e.target.value }))}
                  placeholder="Model / Variant"
                  className="w-36 rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                />
              </div>
              {editError && <p className="text-xs text-red-500">{editError}</p>}
            </div>
          ) : (
            <>
              {machine.machineType && (
                <p className={`text-xs font-semibold uppercase tracking-wide mb-1 ${colors.label}`}>
                  {machine.machineType}
                </p>
              )}
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-slate-800">{machine.machineName}</h2>
                {machine.model && (
                  <span className={`text-xs font-bold px-2 py-0.5 rounded ${colors.badge}`}>{machine.model}</span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {machine.createdBy ? `by ${machine.createdBy} · ` : ''}{fmtDate(machine.createdAt)}
              </p>
            </>
          )}
        </div>

        {/* Right: collapsed cost + actions + chevron */}
        <div className="flex items-center gap-2 ml-4 shrink-0">
          {/* Total cost badge — shown when collapsed */}
          {!expanded && (
            <div className="text-right">
              <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider leading-none mb-0.5">Total Cost</p>
              <p className="text-base font-bold text-indigo-700">
                {bomLoading ? '—' : fmt(totalCost)}
              </p>
            </div>
          )}

          {/* Action buttons — stop propagation so clicks don't toggle collapse */}
          {canWrite && (
            <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
              {editing ? (
                <>
                  <button
                    onClick={handleSaveEdit}
                    disabled={updateMut.isPending}
                    title="Save changes"
                    className="p-2 rounded-lg hover:bg-green-50 text-green-500 hover:text-green-700 transition-colors disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    onClick={cancelEdit}
                    title="Cancel"
                    className="p-2 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={openEdit}
                    title="Edit machine name"
                    className="p-2 rounded-lg hover:bg-indigo-50 text-slate-400 hover:text-indigo-600 transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={openCloneDialog}
                    title="Duplicate this machine"
                    className="p-2 rounded-lg hover:bg-indigo-50 text-slate-400 hover:text-indigo-600 transition-colors"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onDelete(machine)}
                    className="p-2 rounded-lg hover:bg-red-50 text-red-400 hover:text-red-600 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          )}

          {/* Chevron */}
          <div className="p-1.5 rounded-lg text-slate-400">
            {expanded
              ? <ChevronUp className="w-4 h-4" />
              : <ChevronDown className="w-4 h-4" />}
          </div>
        </div>
      </div>

      {/* Clone dialog */}
      {showClone && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md mx-4 p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <Copy className="w-4 h-4 text-indigo-500" />
                Duplicate Machine
              </h3>
              <button
                onClick={() => setShowClone(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-500">
              A new machine will be created with all BOM parts and expenses copied from <strong>{machine.machineName}</strong>.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Machine name *</label>
                <input
                  type="text"
                  value={cloneForm.machineName}
                  onChange={e => setCloneForm(f => ({ ...f, machineName: e.target.value }))}
                  autoFocus
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                />
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Type / Category</label>
                  <select
                    value={cloneForm.machineType}
                    onChange={e => setCloneForm(f => ({ ...f, machineType: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                  >
                    <option value="">Select type…</option>
                    {MACHINE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div className="w-32">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Model / Variant</label>
                  <input
                    type="text"
                    value={cloneForm.model}
                    onChange={e => setCloneForm(f => ({ ...f, model: e.target.value }))}
                    placeholder="e.g. AVND50C"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                  />
                </div>
              </div>
            </div>
            {cloneError && <p className="text-xs text-red-500">{cloneError}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setShowClone(false)}
                className="px-4 py-2 text-sm text-slate-600 hover:text-slate-800 rounded-lg hover:bg-slate-100 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCloneConfirm}
                disabled={cloneMut.isPending}
                className="flex items-center gap-2 px-5 py-2 bg-indigo-600 text-white text-sm font-semibold rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors shadow-sm"
              >
                <Copy className="w-3.5 h-3.5" />
                {cloneMut.isPending ? 'Duplicating…' : 'Duplicate'}
              </button>
            </div>
          </div>
        </div>
      )}

      {expanded && (
      <div className="px-5 pb-5 space-y-5 border-t border-slate-100">
        {/* BOM section */}
        <div>
          <p className="text-sm font-semibold text-indigo-600 mb-3">
            Bill of Materials — {bom.length} part{bom.length !== 1 ? 's' : ''} per unit
          </p>

          {/* Add part row */}
          {canWrite && (
            <div className="flex gap-2 mb-3">
              <select
                value={selectedPartId}
                onChange={e => setSelectedPartId(e.target.value)}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
              >
                <option value="">Select part to add…</option>
                {availableParts.map(p => (
                  <option key={p.id} value={p.id}>{p.partName}</option>
                ))}
              </select>
              <input
                type="number"
                min="0.001"
                step="0.001"
                value={addQty}
                onChange={e => setAddQty(e.target.value)}
                className="w-20 rounded-lg border border-slate-200 px-3 py-2 text-sm text-center focus:outline-none focus:ring-2 focus:ring-indigo-300"
                placeholder="Qty"
              />
              <button
                onClick={handleAddPart}
                disabled={!selectedPartId || addPartMut.isPending}
                className="flex items-center gap-1.5 px-4 py-2 bg-indigo-50 text-indigo-700 text-sm font-medium rounded-lg hover:bg-indigo-100 disabled:opacity-50 transition-colors border border-indigo-200"
              >
                <Plus className="w-3.5 h-3.5" />
                Add part
              </button>
            </div>
          )}

          {/* BOM Table */}
          {bomLoading ? (
            <p className="text-sm text-slate-400 py-2">Loading…</p>
          ) : bom.length === 0 ? (
            <p className="text-sm text-slate-400 py-2 italic">No parts added yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-100">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-100">
                    <th className="text-left px-3 py-2 font-semibold text-slate-500 text-xs uppercase tracking-wide">Part Name</th>
                    <th className="text-right px-3 py-2 font-semibold text-slate-500 text-xs uppercase tracking-wide">Qty</th>
                    <th className="text-left px-3 py-2 font-semibold text-slate-500 text-xs uppercase tracking-wide">Unit</th>
                    <th className="text-right px-3 py-2 font-semibold text-slate-500 text-xs uppercase tracking-wide">Rate (₹)</th>
                    <th className="text-right px-3 py-2 font-semibold text-slate-500 text-xs uppercase tracking-wide">GST%</th>
                    <th className="text-right px-3 py-2 font-semibold text-slate-500 text-xs uppercase tracking-wide">Line Cost</th>
                    <th className="text-right px-3 py-2 font-semibold text-slate-500 text-xs uppercase tracking-wide">In Stock</th>
                    {canWrite && <th className="px-2 py-2"></th>}
                  </tr>
                </thead>
                <tbody>
                  {bom.map((row, idx) => {
                    const isMsSheet = row.partName.toUpperCase().includes('MS SHEET');
                    const isFractional = Number(row.qty) % 1 !== 0;
                    const stockLow = Number(row.inStock) === 0;
                    const isEditingThis = editingQty?.bomId === row.id;
                    return (
                      <tr key={row.id} className={`border-b border-slate-50 ${idx % 2 === 0 ? '' : 'bg-slate-50/50'}`}>
                        <td className="px-3 py-2.5 font-medium text-slate-700">
                          {row.partName}
                          {isMsSheet && isFractional && (
                            <span className="ml-2 text-xs text-orange-500 font-normal">
                              ↑ rounded up on order
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {canWrite && isEditingThis ? (
                            <input
                              type="number"
                              min="0.001"
                              step="0.001"
                              value={editingQty.val}
                              autoFocus
                              onChange={e => setEditingQty({ bomId: row.id, val: e.target.value })}
                              onBlur={() => handleQtyBlur(row.id)}
                              onKeyDown={e => { if (e.key === 'Enter') handleQtyBlur(row.id); if (e.key === 'Escape') setEditingQty(null); }}
                              className="w-16 text-right rounded border border-indigo-300 px-1 py-0.5 text-sm focus:outline-none"
                            />
                          ) : (
                            <span
                              className={`font-semibold ${canWrite ? 'cursor-pointer hover:text-indigo-600' : ''}`}
                              onClick={() => canWrite && setEditingQty({ bomId: row.id, val: row.qty })}
                              title={canWrite ? 'Click to edit' : undefined}
                            >
                              {Number(row.qty) % 1 === 0 ? Number(row.qty) : Number(row.qty).toString()}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-slate-500">{row.unit}</td>
                        <td className="px-3 py-2.5 text-right text-slate-700">₹{Number(row.rate).toFixed(2)}</td>
                        <td className="px-3 py-2.5 text-right">
                          <span className={`text-xs font-semibold px-1.5 py-0.5 rounded ${Number(row.gstPercent) > 0 ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>
                            {Number(row.gstPercent)}%
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-indigo-700">
                          {fmt(row.lineCost)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <span className={`text-xs font-semibold px-1.5 py-0.5 rounded ${stockLow ? 'bg-red-100 text-red-600' : 'bg-emerald-50 text-emerald-700'}`}>
                            {stockLow ? '0 Pc' : `${Number(row.inStock) % 1 === 0 ? Math.floor(Number(row.inStock)) : Number(row.inStock)} ${row.unit}`}
                          </span>
                        </td>
                        {canWrite && (
                          <td className="px-2 py-2.5 text-right">
                            <button
                              onClick={() => removePartMut.mutate(row.id)}
                              disabled={removePartMut.isPending}
                              className="p-1 rounded hover:bg-red-50 text-slate-300 hover:text-red-400 transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Additional Expenses */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-600">
              Additional Expenses (per unit)
            </p>
            {canWrite && (
              <button
                onClick={addExpenseRow}
                className="flex items-center gap-1 text-xs text-slate-500 hover:text-indigo-600 px-2 py-1 rounded hover:bg-slate-50 border border-slate-200 transition-colors"
              >
                <Plus className="w-3 h-3" /> Add row
              </button>
            )}
          </div>
          {expenses.length === 0 && !canWrite && (
            <p className="text-sm text-slate-400 italic">No additional expenses.</p>
          )}
          <div className="space-y-2">
            {expenses.map((exp, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  value={exp.name}
                  onChange={e => updateExpense(idx, 'name', e.target.value)}
                  placeholder="Expense name…"
                  readOnly={!canWrite}
                  className="flex-1 rounded-lg border border-amber-200 bg-amber-50/30 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
                <div className="flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50/30 px-3 py-2">
                  <span className="text-sm text-slate-500">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={exp.amount}
                    onChange={e => updateExpense(idx, 'amount', e.target.value)}
                    readOnly={!canWrite}
                    className="w-24 bg-transparent text-sm focus:outline-none"
                  />
                </div>
                {canWrite && (
                  <button
                    onClick={() => removeExpense(idx)}
                    className="p-1.5 rounded-lg hover:bg-red-50 text-slate-300 hover:text-red-400 transition-colors border border-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
          {canWrite && expensesDirty && (
            <button
              onClick={handleSaveExpenses}
              disabled={saveExpensesMut.isPending}
              className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-800 px-3 py-1.5 rounded-lg border border-emerald-200 hover:bg-emerald-50 transition-colors"
            >
              <Save className="w-3 h-3" />
              {saveExpensesMut.isPending ? 'Saving…' : 'Save expenses'}
            </button>
          )}
        </div>

        {/* Cost Estimate */}
        {(bom.length > 0 || expenses.length > 0) && (
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
            <p className="text-xs font-bold uppercase tracking-widest text-indigo-600 mb-3 flex items-center gap-1.5">
              <PackagePlus className="w-3.5 h-3.5" />
              Machine Cost Estimate (per unit)
            </p>

            {bom.length > 0 && (
              <>
                <p className="text-xs font-semibold text-slate-500 mb-1">Parts &amp; Materials</p>
                <div className="space-y-1">
                  {bom.map(row => (
                    <div key={row.id} className="flex justify-between text-xs text-slate-600">
                      <span>{row.partName}</span>
                      <span className="text-slate-400 ml-2 shrink-0">
                        {Number(row.qty)} × ₹{Number(row.rate).toFixed(2)} + {Number(row.gstPercent)}% GST
                        <span className="ml-3 font-semibold text-slate-700">{fmt(row.lineCost)}</span>
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between text-sm font-semibold text-slate-700 mt-2 pt-2 border-t border-indigo-100">
                  <span>Parts subtotal</span>
                  <span>{fmt(partsSubtotal)}</span>
                </div>
              </>
            )}

            {expenses.filter(e => e.name).length > 0 && (
              <>
                <p className="text-xs font-semibold text-amber-600 mt-3 mb-1">Additional Expenses</p>
                <div className="space-y-1">
                  {expenses.filter(e => e.name).map((e, i) => (
                    <div key={i} className="flex justify-between text-xs text-slate-600">
                      <span>{e.name}</span>
                      <span className="font-semibold text-slate-700">{fmt(Number(e.amount) || 0)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between text-sm font-semibold text-slate-700 mt-2 pt-2 border-t border-indigo-100">
                  <span>Expenses subtotal</span>
                  <span>{fmt(expensesSubtotal)}</span>
                </div>
              </>
            )}

            <div className="flex justify-between text-base font-bold text-indigo-700 mt-3 pt-3 border-t-2 border-indigo-200">
              <span className="flex items-center gap-1.5">
                <span className="text-indigo-400">⊙</span> Total Machine Cost
              </span>
              <span>{fmt(totalCost)}</span>
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
}

// ─── Inline BOM draft row ─────────────────────────────────────────────────────
type DraftBomRow = { sparePartId: number; partName: string; unit: string; qty: string };

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function Machines() {
  const qc = useQueryClient();
  const { data: me } = useGetMe();
  const canWrite = me?.role === 'admin' || me?.role === 'production';
  const { data: machines = [], isLoading } = useGetMachines();
  const { data: spareParts = [] } = useGetSpareParts();
  const createMut = usePostMachines();
  const deleteMut = useDeleteMachinesId();

  // Machine details form
  const [form, setForm] = useState({ machineName: '', machineType: '', model: '' });
  const [formError, setFormError] = useState('');

  // Inline BOM draft (before machine is saved)
  const [draftBom, setDraftBom] = useState<DraftBomRow[]>([]);
  const [draftPartId, setDraftPartId] = useState('');
  const [draftQty, setDraftQty]     = useState('1');
  const [creating, setCreating]     = useState(false);

  const sparePartsList: SparePart[] = (spareParts as unknown as SparePart[]);
  const sortedMachines = [...(machines as Machine[])].sort(compareMachineTypeAndName);

  const invalidate = useCallback(() => qc.invalidateQueries({ queryKey: getGetMachinesQueryKey() }), [qc]);

  // Add a part to the local draft
  const handleDraftAdd = () => {
    if (!draftPartId) return;
    const part = sparePartsList.find(p => p.id === Number(draftPartId));
    if (!part) return;
    const qty = draftQty || '1';
    const existing = draftBom.find(r => r.sparePartId === part.id);
    if (existing) {
      // Accumulate qty for already-added part
      setDraftBom(prev => prev.map(r =>
        r.sparePartId === part.id
          ? { ...r, qty: String(Number(r.qty) + (Number(qty) || 1)) }
          : r
      ));
    } else {
      setDraftBom(prev => [...prev, { sparePartId: part.id, partName: part.partName, unit: part.unit ?? 'pcs', qty }]);
    }
    setDraftPartId('');
    setDraftQty('1');
  };

  const handleDraftRemove = (sparePartId: number) =>
    setDraftBom(prev => prev.filter(r => r.sparePartId !== sparePartId));

  const handleDraftQtyChange = (sparePartId: number, val: string) =>
    setDraftBom(prev => prev.map(r => r.sparePartId === sparePartId ? { ...r, qty: val } : r));

  // Create machine then flush all BOM parts in parallel
  const handleCreate = async () => {
    if (!form.machineName.trim()) { setFormError('Machine name is required'); return; }
    setFormError('');
    setCreating(true);
    try {
      const machine = await createMut.mutateAsync({
        data: {
          machineName: form.machineName.trim(),
          machineType: form.machineType || undefined,
          model: form.model.trim() || undefined,
        } as any,
      });
      // POST all BOM rows in parallel
      if (draftBom.length > 0) {
        await Promise.all(
          draftBom.map(row =>
            fetch(`/api/machines/${(machine as any).id}/bom`, {
              method: 'POST', credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sparePartId: row.sparePartId, qty: Number(row.qty) || 1 }),
            })
          )
        );
      }
      setForm({ machineName: '', machineType: '', model: '' });
      setDraftBom([]);
      invalidate();
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = (m: Machine) => {
    if (!window.confirm(`Delete "${m.machineName}"? This will also remove all BOM parts and expenses.`)) return;
    deleteMut.mutate({ id: m.id }, { onSuccess: invalidate });
  };

  if (isLoading) return (
    <div className="flex items-center justify-center h-full">
      <div className="text-slate-400 text-sm">Loading machines…</div>
    </div>
  );

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-800">Machines &amp; BOM</h2>
          <p className="text-xs text-slate-500 mt-0.5">Export or import Machines, Bill of Materials, and Machine Expenses</p>
        </div>
        <ExcelImportExport
          title="Machines"
          templateFilename="Machines"
          templateSheets={[MACHINES_SHEET, MACHINE_BOM_SHEET, MACHINE_EXPENSES_SHEET]}
          canImport={canWrite}
          importHint="Include Machines sheet plus optional Machine BOM and Machine Expenses sheets. BOM parts are matched by Part Name."
          onExport={async () => {
            const res = await fetch('/api/machines/export-bundle', { credentials: 'include' });
            if (!res.ok) throw new Error('Failed to export machines');
            const bundle = await res.json();
            downloadWorkbook(`Machines-${todayStamp()}.xlsx`, [
              { name: MACHINES_SHEET.name, headers: MACHINES_SHEET.headers, rows: MACHINES_SHEET.toRows(bundle.machines) },
              { name: MACHINE_BOM_SHEET.name, headers: MACHINE_BOM_SHEET.headers, rows: MACHINE_BOM_SHEET.toRows(bundle.bom) },
              { name: MACHINE_EXPENSES_SHEET.name, headers: MACHINE_EXPENSES_SHEET.headers, rows: MACHINE_EXPENSES_SHEET.toRows(bundle.expenses) },
            ]);
            toast.success('Machines exported (3 sheets)');
          }}
          onImport={async (wb) => {
            const mSheet = findSheet(wb.sheets, ['Machines']) ?? wb.sheetNames[0];
            const bSheet = findSheet(wb.sheets, ['Machine BOM', 'BOM']);
            const eSheet = findSheet(wb.sheets, ['Machine Expenses', 'Expenses']);
            const res = await postImport('/api/machines/import', {
              machines: mSheet ? mapSheetRows(wb.sheets[mSheet] ?? [], MACHINES_SHEET.aliases) : [],
              bom: bSheet ? mapSheetRows(wb.sheets[bSheet] ?? [], MACHINE_BOM_SHEET.aliases) : [],
              expenses: eSheet ? mapSheetRows(wb.sheets[eSheet] ?? [], MACHINE_EXPENSES_SHEET.aliases) : [],
            });
            invalidate();
            qc.invalidateQueries({ queryKey: ['machine-bom'] });
            qc.invalidateQueries({ queryKey: ['machine-expenses'] });
            qc.invalidateQueries({ queryKey: ['to-order'] });
            return res;
          }}
        />
      </div>

      {/* ── Define new machine ── */}
      {canWrite && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-100 border-l-4 border-l-indigo-500 p-5 space-y-5">
          <h2 className="text-base font-bold text-indigo-700 flex items-center gap-2">
            <Plus className="w-4 h-4" />
            Define a new machine
          </h2>

          {/* Info callout */}
          <div className="flex gap-2 bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-700">
            <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              Define a machine and add all its required spare parts below before saving.
              Fractional quantities are supported (e.g. 0.33 for ⅓ sheet).
              MS Sheet quantities will be automatically <strong>rounded up</strong> when generating order sheets.
            </span>
          </div>

          {/* Machine details */}
          <div className="flex gap-3 flex-wrap items-end">
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-slate-500 mb-1">Machine name *</label>
              <input
                type="text"
                value={form.machineName}
                onChange={e => setForm(f => ({ ...f, machineName: e.target.value }))}
                placeholder="e.g. Automatic Sanitary Napkin Vending Machine…"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
              />
            </div>
            <div className="w-44">
              <label className="block text-xs font-medium text-slate-500 mb-1">Type / Category</label>
              <select
                value={form.machineType}
                onChange={e => setForm(f => ({ ...f, machineType: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
              >
                <option value="">Select type…</option>
                {MACHINE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="w-36">
              <label className="block text-xs font-medium text-slate-500 mb-1">Model / Variant</label>
              <input
                type="text"
                value={form.model}
                onChange={e => setForm(f => ({ ...f, model: e.target.value }))}
                placeholder="e.g. AVND50C"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
              />
            </div>
          </div>
          {formError && <p className="text-xs text-red-500 -mt-2">{formError}</p>}

          {/* BOM builder */}
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-indigo-500 mb-2">
              Bill of Materials — {draftBom.length} part{draftBom.length !== 1 ? 's' : ''} added
            </p>

            {/* Add-part row */}
            <div className="flex gap-2 items-center mb-3 flex-wrap">
              <select
                value={draftPartId}
                onChange={e => setDraftPartId(e.target.value)}
                className="flex-1 min-w-[180px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
              >
                <option value="">Select spare part to add…</option>
                {sparePartsList.map(p => (
                  <option key={p.id} value={p.id}>{p.partName} ({p.unit ?? 'pcs'})</option>
                ))}
              </select>
              <input
                type="number"
                min="0.001"
                step="0.001"
                value={draftQty}
                onChange={e => setDraftQty(e.target.value)}
                placeholder="Qty"
                className="w-24 rounded-lg border border-slate-200 px-3 py-2 text-sm text-center focus:outline-none focus:ring-2 focus:ring-indigo-300"
              />
              <button
                onClick={handleDraftAdd}
                disabled={!draftPartId}
                className="flex items-center gap-1.5 px-4 py-2 bg-indigo-50 text-indigo-700 text-sm font-medium rounded-lg hover:bg-indigo-100 disabled:opacity-40 transition-colors border border-indigo-200 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add part
              </button>
            </div>

            {/* Draft BOM table */}
            {draftBom.length > 0 && (
              <div className="rounded-lg border border-slate-100 overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-100">
                      <th className="text-left px-3 py-2 font-semibold text-slate-500 text-xs uppercase tracking-wide">Part Name</th>
                      <th className="text-center px-3 py-2 font-semibold text-slate-500 text-xs uppercase tracking-wide w-28">Qty</th>
                      <th className="text-left px-3 py-2 font-semibold text-slate-500 text-xs uppercase tracking-wide w-16">Unit</th>
                      <th className="w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {draftBom.map((row, idx) => (
                      <tr key={row.sparePartId} className={`border-b border-slate-50 ${idx % 2 === 0 ? '' : 'bg-slate-50/50'}`}>
                        <td className="px-3 py-2.5 font-medium text-slate-800">{row.partName}</td>
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="number"
                            min="0.001"
                            step="0.001"
                            value={row.qty}
                            onChange={e => handleDraftQtyChange(row.sparePartId, e.target.value)}
                            className="w-20 border border-slate-200 rounded px-2 py-1 text-sm text-center focus:outline-none focus:ring-1 focus:ring-indigo-300"
                          />
                        </td>
                        <td className="px-3 py-2.5 text-slate-500">{row.unit}</td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            onClick={() => handleDraftRemove(row.sparePartId)}
                            className="p-1 rounded hover:bg-red-50 text-slate-300 hover:text-red-400 transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {draftBom.length === 0 && (
              <p className="text-xs text-slate-400 italic py-1">No parts added yet — select from the dropdown above.</p>
            )}
          </div>

          {/* Create button */}
          <div className="flex items-center justify-between pt-1 border-t border-slate-100">
            <p className="text-xs text-slate-400">
              {draftBom.length > 0
                ? `${draftBom.length} part${draftBom.length !== 1 ? 's' : ''} will be saved with the machine`
                : 'You can also add parts after creating the machine'}
            </p>
            <button
              onClick={handleCreate}
              disabled={creating || createMut.isPending}
              className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white text-sm font-semibold rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap shadow-sm"
            >
              <Plus className="w-4 h-4" />
              {creating ? 'Creating…' : 'Create Machine'}
            </button>
          </div>
        </div>
      )}

      {/* ── Machine cards ── */}
      {(machines as Machine[]).length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-12 text-center">
          <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-3">
            <PackagePlus className="w-6 h-6 text-slate-400" />
          </div>
          <p className="text-slate-500 font-medium">No machines defined yet</p>
          <p className="text-slate-400 text-sm mt-1">Use the form above to create your first machine with its bill of materials.</p>
        </div>
      ) : (
        sortedMachines.map(m => (
          <MachineCard
            key={m.id}
            machine={m}
            spareParts={sparePartsList}
            canWrite={canWrite}
            onDelete={handleDelete}
          />
        ))
      )}

      <MachineCostTable machines={sortedMachines} />
    </div>
  );
}
