import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useGetMe } from '@workspace/api-client-react';
import {
  Plus, ChevronDown, ChevronUp, Trash2, Pencil, Check, X,
  MessageSquarePlus, Phone, MapPin, FileText,
  Users, Building2, CalendarDays, MessageSquare, Bell, BellOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import { CRM_CUSTOMERS_SHEET, CRM_COMMS_SHEET, downloadWorkbook, findSheet, mapSheetRows, todayStamp } from '../lib/excelSheets';

// ── Types ──────────────────────────────────────────────────────────────────────
type CustomerStatus = 'Hot' | 'Warm' | 'Current' | 'Cold' | 'Lost';

type Customer = {
  id: number;
  companyName: string;
  contact1Name: string | null;
  contact1Phone: string | null;
  contact2Name: string | null;
  contact2Phone: string | null;
  location: string | null;
  address: string | null;
  requirements: string | null;
  status: CustomerStatus;
  followUpDate: string | null;
  noFollowUp: boolean;
  createdAt: string;
  updatedAt: string;
};

type Communication = {
  id: number;
  customerId: number;
  date: string;
  notes: string;
  createdAt: string;
};

// ── Status config ──────────────────────────────────────────────────────────────
const STATUS_CONFIG: Record<CustomerStatus, { label: string; badge: string; dot: string }> = {
  Hot:     { label: 'Hot',     badge: 'bg-red-100 text-red-700 border-red-200',       dot: 'bg-red-500' },
  Warm:    { label: 'Warm',    badge: 'bg-orange-100 text-orange-700 border-orange-200', dot: 'bg-orange-400' },
  Current: { label: 'Current', badge: 'bg-green-100 text-green-700 border-green-200', dot: 'bg-green-500' },
  Cold:    { label: 'Cold',    badge: 'bg-blue-100 text-blue-700 border-blue-200',    dot: 'bg-blue-400' },
  Lost:    { label: 'Lost',    badge: 'bg-slate-100 text-slate-500 border-slate-200', dot: 'bg-slate-400' },
};
const ALL_STATUSES: CustomerStatus[] = ['Current', 'Hot', 'Warm', 'Cold', 'Lost'];

function sortCustomersByStatus(customers: Customer[]) {
  return [...customers].sort(
    (a, b) => ALL_STATUSES.indexOf(a.status) - ALL_STATUSES.indexOf(b.status),
  );
}

// ── API helpers ────────────────────────────────────────────────────────────────
const BASE = '/api';

async function apiFetch(url: string, opts?: RequestInit) {
  const res = await fetch(BASE + url, { credentials: 'include', ...opts });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error ?? 'Request failed'); }
  return res.json();
}

function useCustomers() {
  return useQuery<Customer[]>({ queryKey: ['crm-customers'], queryFn: () => apiFetch('/crm/customers') });
}
function useComms(customerId: number) {
  return useQuery<Communication[]>({
    queryKey: ['crm-comms', customerId],
    queryFn: () => apiFetch(`/crm/customers/${customerId}/communications`),
  });
}

// ── Follow-up date helpers ─────────────────────────────────────────────────────
type FollowUpUrgency = 'overdue' | 'today' | 'soon' | 'upcoming' | null;

function getFollowUpUrgency(dateStr: string | null): FollowUpUrgency {
  if (!dateStr) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr + 'T00:00:00');
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) return 'overdue';
  if (diffDays === 0) return 'today';
  if (diffDays <= 3) return 'soon';
  return 'upcoming';
}

const FOLLOWUP_STYLE: Record<NonNullable<FollowUpUrgency>, { bg: string; text: string; icon: string }> = {
  overdue:  { bg: 'bg-red-100 border-red-200',    text: 'text-red-700',    icon: '⚠️' },
  today:    { bg: 'bg-amber-100 border-amber-200', text: 'text-amber-700',  icon: '🔔' },
  soon:     { bg: 'bg-yellow-50 border-yellow-200',text: 'text-yellow-700', icon: '📅' },
  upcoming: { bg: 'bg-slate-100 border-slate-200', text: 'text-slate-600',  icon: '📅' },
};

function formatFollowUpLabel(dateStr: string, urgency: NonNullable<FollowUpUrgency>): string {
  const d = new Date(dateStr + 'T00:00:00');
  const formatted = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  if (urgency === 'overdue') return `Overdue · ${formatted}`;
  if (urgency === 'today') return `Follow up Today`;
  if (urgency === 'soon') {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
    return `In ${diff} day${diff === 1 ? '' : 's'} · ${formatted}`;
  }
  return `Follow up ${formatted}`;
}

function FollowUpBadge({ date }: { date: string }) {
  const urgency = getFollowUpUrgency(date);
  const s = urgency ? FOLLOWUP_STYLE[urgency] : FOLLOWUP_STYLE.upcoming;
  const d = new Date(date + 'T00:00:00');
  const formatted = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const label = urgency === 'overdue'
    ? `Overdue · ${formatted}`
    : urgency === 'today'
    ? `Follow Up Today`
    : `Follow Up · ${formatted}`;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border ${s.bg} ${s.text}`}>
      <Bell className="w-3 h-3" />
      {label}
    </span>
  );
}

// ── Blank form ────────────────────────────────────────────────────────────────
function blankForm() {
  return { companyName: '', contact1Name: '', contact1Phone: '', contact2Name: '', contact2Phone: '',
           location: '', address: '', requirements: '', status: 'Cold' as CustomerStatus,
           followUpDate: '', noFollowUp: false };
}

// ── Communication log for one customer ────────────────────────────────────────
function CommLog({ customer, canWrite }: { customer: Customer; canWrite: boolean }) {
  const qc = useQueryClient();
  const { data: comms = [] } = useComms(customer.id);

  const [showAdd, setShowAdd] = useState(false);
  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newNotes, setNewNotes] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const invalidate = () => qc.invalidateQueries({ queryKey: ['crm-comms', customer.id] });

  const addMut = useMutation({
    mutationFn: (data: { date: string; notes: string }) =>
      apiFetch(`/crm/customers/${customer.id}/communications`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      }),
    onSuccess: () => { invalidate(); qc.invalidateQueries({ queryKey: ['crm-customers'] }); setShowAdd(false); setNewNotes(''); toast.success('Communication logged'); },
    onError: (e: any) => toast.error(e.message),
  });

  const editMut = useMutation({
    mutationFn: ({ id, ...data }: { id: number; date: string; notes: string }) =>
      apiFetch(`/crm/customers/${customer.id}/communications/${id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      }),
    onSuccess: () => { invalidate(); setEditingId(null); toast.success('Updated'); },
    onError: (e: any) => toast.error(e.message),
  });

  const delMut = useMutation({
    mutationFn: (id: number) =>
      apiFetch(`/crm/customers/${customer.id}/communications/${id}`, { method: 'DELETE' }),
    onSuccess: () => { invalidate(); toast.success('Deleted'); },
  });

  const startEdit = (c: Communication) => {
    setEditingId(c.id); setEditDate(c.date); setEditNotes(c.notes);
  };

  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
          <MessageSquare className="w-3.5 h-3.5" /> Communication Log
        </p>
        {canWrite && (
          <button
            onClick={() => setShowAdd(v => !v)}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 transition-colors"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            Add Entry
          </button>
        )}
      </div>

      {/* Add form */}
      {showAdd && (
        <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-4 mb-3 space-y-3">
          <div className="flex gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Date</label>
              <input type="date" value={newDate} onChange={e => setNewDate(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Notes</label>
            <textarea
              rows={3} value={newNotes} onChange={e => setNewNotes(e.target.value)}
              placeholder="What was discussed, agreed, or followed up on…"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none"
            />
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowAdd(false)} className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors">Cancel</button>
            <button
              onClick={() => addMut.mutate({ date: newDate, notes: newNotes })}
              disabled={!newNotes.trim() || addMut.isPending}
              className="px-4 py-1.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              {addMut.isPending ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      )}

      {/* Entries */}
      {comms.length === 0 ? (
        <p className="text-xs text-slate-400 italic">No communications logged yet.</p>
      ) : (
        <div className="space-y-2">
          {comms.map(c => (
            <div key={c.id} className="bg-slate-50 rounded-xl border border-slate-100 p-3">
              {editingId === c.id ? (
                <div className="space-y-2">
                  <input type="date" value={editDate} onChange={e => setEditDate(e.target.value)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                  <textarea rows={2} value={editNotes} onChange={e => setEditNotes(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none" />
                  <div className="flex gap-2">
                    <button onClick={() => editMut.mutate({ id: c.id, date: editDate, notes: editNotes })}
                      disabled={editMut.isPending}
                      className="p-1.5 rounded-lg bg-green-50 text-green-600 hover:bg-green-100 transition-colors disabled:opacity-50">
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => setEditingId(null)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 transition-colors">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-3 items-start">
                  <div className="shrink-0 flex items-center gap-1 text-xs font-semibold text-indigo-600 bg-indigo-50 border border-indigo-100 rounded-lg px-2 py-1 mt-0.5">
                    <CalendarDays className="w-3 h-3" />
                    {new Date(c.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </div>
                  <p className="flex-1 text-sm text-slate-700 leading-relaxed">{c.notes}</p>
                  {canWrite && (
                    <div className="flex gap-1 shrink-0">
                      <button onClick={() => startEdit(c)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-indigo-500 transition-colors">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => { if (window.confirm('Delete this entry?')) delMut.mutate(c.id); }}
                        className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500 transition-colors">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Customer Card ──────────────────────────────────────────────────────────────
function CustomerCard({ customer, canWrite, onDelete, onRestore }: {
  customer: Customer;
  canWrite: boolean;
  onDelete: (c: Customer) => void;
  onRestore?: (c: Customer) => void;
}) {
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(blankForm());
  const [formError, setFormError] = useState('');

  const cfg = STATUS_CONFIG[customer.status] ?? STATUS_CONFIG.Cold;

  const openEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setForm({
      companyName: customer.companyName,
      contact1Name: customer.contact1Name ?? '',
      contact1Phone: customer.contact1Phone ?? '',
      contact2Name: customer.contact2Name ?? '',
      contact2Phone: customer.contact2Phone ?? '',
      location: customer.location ?? '',
      address: customer.address ?? '',
      requirements: customer.requirements ?? '',
      status: customer.status,
      followUpDate: customer.followUpDate ?? '',
      noFollowUp: customer.noFollowUp ?? false,
    });
    setFormError('');
    setEditing(true);
    setExpanded(true);
  };

  const updateMut = useMutation({
    mutationFn: (data: typeof form) =>
      apiFetch(`/crm/customers/${customer.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['crm-customers'] }); setEditing(false); toast.success('Customer updated'); },
    onError: (e: any) => setFormError(e.message),
  });

  const handleSave = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!form.companyName.trim()) { setFormError('Company name is required'); return; }
    updateMut.mutate(form);
  };

  const statusMut = useMutation({
    mutationFn: (status: CustomerStatus) =>
      apiFetch(`/crm/customers/${customer.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['crm-customers'] }),
  });

  return (
    <div className={`bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden transition-all`}>
      {/* Header */}
      <div
        className="flex items-center justify-between p-5 cursor-pointer select-none"
        onClick={() => !editing && setExpanded(v => !v)}
      >
        <div className="flex-1 min-w-0">
          {editing ? (
            <div className="space-y-3" onClick={e => e.stopPropagation()}>
              {/* Row 1: company + status */}
              <div className="flex gap-3 flex-wrap">
                <div className="flex-1 min-w-[180px]">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Company Name *</label>
                  <input autoFocus type="text" value={form.companyName}
                    onChange={e => setForm(f => ({ ...f, companyName: e.target.value }))}
                    className="w-full rounded-lg border border-indigo-300 px-3 py-1.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Status</label>
                  <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value as CustomerStatus }))}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300">
                    {ALL_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Follow-up</label>
                  <div className="flex items-center gap-1">
                    <input type="date" value={form.followUpDate} disabled={form.noFollowUp}
                      onChange={e => setForm(f => ({ ...f, followUpDate: e.target.value }))}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 disabled:bg-slate-100 disabled:text-slate-400" />
                    {form.followUpDate && (
                      <button onClick={() => setForm(f => ({ ...f, followUpDate: '' }))}
                        title="Clear date" className="p-1.5 rounded hover:bg-slate-100 text-slate-400 hover:text-red-400 transition-colors">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <label className="mt-2 flex items-center gap-2 text-xs font-medium text-slate-600">
                    <input
                      type="checkbox"
                      checked={form.noFollowUp}
                      onChange={e => setForm(f => ({
                        ...f,
                        noFollowUp: e.target.checked,
                        followUpDate: e.target.checked ? '' : f.followUpDate,
                      }))}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    No follow-up needed
                  </label>
                </div>
              </div>
              {/* Row 2: contacts */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Contact 1 — Name</label>
                  <input type="text" value={form.contact1Name}
                    onChange={e => setForm(f => ({ ...f, contact1Name: e.target.value }))}
                    placeholder="Name"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Contact 1 — Phone</label>
                  <input type="text" value={form.contact1Phone}
                    onChange={e => setForm(f => ({ ...f, contact1Phone: e.target.value }))}
                    placeholder="+91 XXXXX XXXXX"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Contact 2 — Name</label>
                  <input type="text" value={form.contact2Name}
                    onChange={e => setForm(f => ({ ...f, contact2Name: e.target.value }))}
                    placeholder="Name"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Contact 2 — Phone</label>
                  <input type="text" value={form.contact2Phone}
                    onChange={e => setForm(f => ({ ...f, contact2Phone: e.target.value }))}
                    placeholder="+91 XXXXX XXXXX"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                </div>
              </div>
              {/* Row 3: location + address */}
              <div className="flex gap-3 flex-wrap">
                <div className="w-48">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Location / City</label>
                  <input type="text" value={form.location}
                    onChange={e => setForm(f => ({ ...f, location: e.target.value }))}
                    placeholder="e.g. Mumbai"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                </div>
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Full Address</label>
                  <input type="text" value={form.address}
                    onChange={e => setForm(f => ({ ...f, address: e.target.value }))}
                    placeholder="Street, Area, State…"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                </div>
              </div>
              {/* Row 4: requirements */}
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Requirements / Notes</label>
                <textarea rows={2} value={form.requirements}
                  onChange={e => setForm(f => ({ ...f, requirements: e.target.value }))}
                  placeholder="What products / machines they need, special requirements…"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none" />
              </div>
              {formError && <p className="text-xs text-red-500">{formError}</p>}
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <span className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full border ${cfg.badge}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
                  {customer.status}
                </span>
                <h2 className="text-base font-bold text-slate-800">{customer.companyName}</h2>
                {customer.followUpDate && (
                  <FollowUpBadge date={customer.followUpDate} />
                )}
                {customer.noFollowUp && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                    <BellOff className="h-3 w-3" /> No follow-up needed
                  </span>
                )}
              </div>
              {/* Quick info row */}
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1">
                {customer.contact1Name && (
                  <span className="flex items-center gap-1 text-xs text-slate-500">
                    <Users className="w-3 h-3 text-slate-300" />
                    {customer.contact1Name}
                    {customer.contact1Phone && <span className="text-slate-400">· {customer.contact1Phone}</span>}
                  </span>
                )}
                {customer.location && (
                  <span className="flex items-center gap-1 text-xs text-slate-500">
                    <MapPin className="w-3 h-3 text-slate-300" />
                    {customer.location}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: actions + chevron */}
        <div className="flex items-center gap-1 ml-4 shrink-0" onClick={e => e.stopPropagation()}>
          {editing ? (
            <>
              <button onClick={handleSave} disabled={updateMut.isPending} title="Save"
                className="p-2 rounded-lg hover:bg-green-50 text-green-500 hover:text-green-700 transition-colors disabled:opacity-50">
                <Check className="w-4 h-4" />
              </button>
              <button onClick={e => { e.stopPropagation(); setEditing(false); }} title="Cancel"
                className="p-2 rounded-lg hover:bg-slate-100 text-slate-400 transition-colors">
                <X className="w-4 h-4" />
              </button>
            </>
          ) : (
            canWrite && (
              <>
                <button onClick={openEdit} title="Edit"
                  className="p-2 rounded-lg hover:bg-indigo-50 text-slate-400 hover:text-indigo-600 transition-colors">
                  <Pencil className="w-4 h-4" />
                </button>
                {customer.noFollowUp && onRestore && (
                  <button onClick={() => onRestore(customer)} title="Restore to follow-up list"
                    className="p-2 rounded-lg hover:bg-indigo-50 text-slate-400 hover:text-indigo-600 transition-colors">
                    <Bell className="w-4 h-4" />
                  </button>
                )}
                <button onClick={() => onDelete(customer)}
                  className="p-2 rounded-lg hover:bg-red-50 text-red-400 hover:text-red-600 transition-colors">
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )
          )}
          <div className="p-1.5 text-slate-400" onClick={() => !editing && setExpanded(v => !v)}>
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </div>
        </div>
      </div>

      {/* Expanded body */}
      {expanded && !editing && (
        <div className="px-5 pb-5 space-y-4 border-t border-slate-50">
          {/* Details grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
            {/* Contact 1 */}
            {(customer.contact1Name || customer.contact1Phone) && (
              <div className="bg-slate-50 rounded-xl p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Contact 1</p>
                {customer.contact1Name && <p className="text-sm font-semibold text-slate-700">{customer.contact1Name}</p>}
                {customer.contact1Phone && (
                  <a href={`tel:${customer.contact1Phone}`}
                    className="flex items-center gap-1 text-sm text-indigo-600 hover:underline mt-0.5">
                    <Phone className="w-3 h-3" />{customer.contact1Phone}
                  </a>
                )}
              </div>
            )}
            {/* Contact 2 */}
            {(customer.contact2Name || customer.contact2Phone) && (
              <div className="bg-slate-50 rounded-xl p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Contact 2</p>
                {customer.contact2Name && <p className="text-sm font-semibold text-slate-700">{customer.contact2Name}</p>}
                {customer.contact2Phone && (
                  <a href={`tel:${customer.contact2Phone}`}
                    className="flex items-center gap-1 text-sm text-indigo-600 hover:underline mt-0.5">
                    <Phone className="w-3 h-3" />{customer.contact2Phone}
                  </a>
                )}
              </div>
            )}
            {/* Address */}
            {(customer.location || customer.address) && (
              <div className="bg-slate-50 rounded-xl p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Location</p>
                {customer.location && <p className="text-sm font-semibold text-slate-700">{customer.location}</p>}
                {customer.address && <p className="text-xs text-slate-500 mt-0.5">{customer.address}</p>}
              </div>
            )}
            {/* Follow-up date */}
            {customer.noFollowUp ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <BellOff className="h-3 w-3" /> No follow-up needed
                </p>
                <p className="mt-1 text-xs text-slate-500">This customer is saved in the No Follow-up Needed section.</p>
              </div>
            ) : customer.followUpDate && (() => {
              const urgency = getFollowUpUrgency(customer.followUpDate);
              const s = urgency ? FOLLOWUP_STYLE[urgency] : FOLLOWUP_STYLE.upcoming;
              return (
                <div className={`rounded-xl p-3 border ${s.bg}`}>
                  <p className={`text-[10px] font-bold uppercase tracking-wider mb-1.5 flex items-center gap-1 ${s.text}`}>
                    <Bell className="w-3 h-3" /> Follow-up Reminder
                  </p>
                  <p className={`text-sm font-semibold ${s.text}`}>
                    {urgency ? formatFollowUpLabel(customer.followUpDate, urgency) : customer.followUpDate}
                  </p>
                  {urgency === 'overdue' && <p className="text-xs mt-0.5 text-red-500">This follow-up is overdue — please action it.</p>}
                  {urgency === 'today' && <p className="text-xs mt-0.5 text-amber-600">Scheduled for today.</p>}
                </div>
              );
            })()}
            {/* Requirements */}
            {customer.requirements && (
              <div className="bg-slate-50 rounded-xl p-3 sm:col-span-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1">
                  <FileText className="w-3 h-3" /> Requirements
                </p>
                <p className="text-sm text-slate-700 whitespace-pre-line">{customer.requirements}</p>
              </div>
            )}
          </div>

          {/* Quick status changer */}
          {canWrite && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">Change Status</p>
              <div className="flex flex-wrap gap-2">
                {ALL_STATUSES.map(s => {
                  const c = STATUS_CONFIG[s];
                  return (
                    <button key={s}
                      onClick={() => statusMut.mutate(s)}
                      disabled={customer.status === s || statusMut.isPending}
                      className={`px-3 py-1 text-xs font-semibold rounded-full border transition-all ${
                        customer.status === s
                          ? `${c.badge} ring-2 ring-offset-1 ring-current`
                          : `border-slate-200 text-slate-500 hover:${c.badge}`
                      } disabled:cursor-default`}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Communication log */}
          <CommLog customer={customer} canWrite={canWrite} />
        </div>
      )}
    </div>
  );
}

// ── Add Customer form ──────────────────────────────────────────────────────────
function AddCustomerForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(blankForm());
  const [error, setError] = useState('');

  const addMut = useMutation({
    mutationFn: (data: typeof form) =>
      apiFetch('/crm/customers', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['crm-customers'] }); toast.success('Customer added'); onDone(); },
    onError: (e: any) => setError(e.message),
  });

  const handleSubmit = () => {
    if (!form.companyName.trim()) { setError('Company name is required'); return; }
    addMut.mutate(form);
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-100 border-l-4 border-l-indigo-500 p-5 space-y-4">
      <h2 className="text-base font-bold text-indigo-700 flex items-center gap-2">
        <Building2 className="w-4 h-4" />
        Add New Customer
      </h2>

      {/* Row 1: company + status */}
      <div className="flex gap-3 flex-wrap items-end">
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-medium text-slate-500 mb-1">Company Name *</label>
          <input autoFocus type="text" value={form.companyName}
            onChange={e => setForm(f => ({ ...f, companyName: e.target.value }))}
            placeholder="e.g. ABC Hygiene Products Pvt. Ltd."
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Status</label>
          <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value as CustomerStatus }))}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300">
            {ALL_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      {/* Row 2: contacts */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Contact 1 — Name</label>
          <input type="text" value={form.contact1Name}
            onChange={e => setForm(f => ({ ...f, contact1Name: e.target.value }))}
            placeholder="Name"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Contact 1 — Phone</label>
          <input type="text" value={form.contact1Phone}
            onChange={e => setForm(f => ({ ...f, contact1Phone: e.target.value }))}
            placeholder="+91 XXXXX XXXXX"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Contact 2 — Name</label>
          <input type="text" value={form.contact2Name}
            onChange={e => setForm(f => ({ ...f, contact2Name: e.target.value }))}
            placeholder="Name"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Contact 2 — Phone</label>
          <input type="text" value={form.contact2Phone}
            onChange={e => setForm(f => ({ ...f, contact2Phone: e.target.value }))}
            placeholder="+91 XXXXX XXXXX"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
        </div>
      </div>

      {/* Row 3: location + address */}
      <div className="flex gap-3 flex-wrap">
        <div className="w-48">
          <label className="block text-xs font-medium text-slate-500 mb-1">Location / City</label>
          <input type="text" value={form.location}
            onChange={e => setForm(f => ({ ...f, location: e.target.value }))}
            placeholder="e.g. Mumbai"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-medium text-slate-500 mb-1">Full Address</label>
          <input type="text" value={form.address}
            onChange={e => setForm(f => ({ ...f, address: e.target.value }))}
            placeholder="Street, Area, State…"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
        </div>
      </div>

      {/* Row 4: follow-up + requirements */}
      <div className="flex gap-3 flex-wrap items-start">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Follow-up</label>
          <div className="flex items-center gap-1">
            <input type="date" value={form.followUpDate} disabled={form.noFollowUp}
              onChange={e => setForm(f => ({ ...f, followUpDate: e.target.value }))}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 disabled:bg-slate-100 disabled:text-slate-400" />
            {form.followUpDate && (
              <button onClick={() => setForm(f => ({ ...f, followUpDate: '' }))}
                title="Clear" className="p-1.5 rounded hover:bg-slate-100 text-slate-400 hover:text-red-400 transition-colors">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <label className="mt-2 flex items-center gap-2 text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={form.noFollowUp}
              onChange={e => setForm(f => ({
                ...f,
                noFollowUp: e.target.checked,
                followUpDate: e.target.checked ? '' : f.followUpDate,
              }))}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            No follow-up needed
          </label>
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-medium text-slate-500 mb-1">Requirements / Notes</label>
          <textarea rows={2} value={form.requirements}
            onChange={e => setForm(f => ({ ...f, requirements: e.target.value }))}
            placeholder="What products / machines they need…"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none" />
        </div>
      </div>

      {error && <p className="text-xs text-red-500">{error}</p>}

      <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
        <button onClick={onDone} className="px-4 py-2 text-sm text-slate-500 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors">
          Cancel
        </button>
        <button onClick={handleSubmit} disabled={addMut.isPending}
          className="flex items-center gap-2 px-5 py-2 bg-indigo-600 text-white text-sm font-semibold rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors shadow-sm">
          <Plus className="w-4 h-4" />
          {addMut.isPending ? 'Adding…' : 'Add Customer'}
        </button>
      </div>
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function Crm() {
  const { data: me } = useGetMe();
  const canWrite = me?.role === 'admin' || me?.role === 'sales';
  const qc = useQueryClient();

  const { data: customers = [], isLoading } = useCustomers();
  const [showAdd, setShowAdd] = useState(false);
  const [showNoFollowUp, setShowNoFollowUp] = useState(false);
  const [filterStatus, setFilterStatus] = useState<CustomerStatus | 'All'>('All');

  const deleteMut = useMutation({
    mutationFn: (id: number) => apiFetch(`/crm/customers/${id}`, { method: 'DELETE' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['crm-customers'] }); toast.success('Customer deleted'); },
    onError: (e: any) => toast.error(e.message),
  });
  const restoreMut = useMutation({
    mutationFn: (customer: Customer) => apiFetch(`/crm/customers/${customer.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ noFollowUp: false, followUpDate: null }),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-customers'] });
      toast.success('Customer restored to the CRM follow-up list');
    },
    onError: (e: any) => toast.error(e.message),
  });

  const handleDelete = (c: Customer) => {
    if (!window.confirm(`Delete "${c.companyName}"? All communication history will also be removed.`)) return;
    deleteMut.mutate(c.id);
  };
  const activeCustomers = sortCustomersByStatus(customers.filter(customer => !customer.noFollowUp));
  const noFollowUpCustomers = sortCustomersByStatus(customers.filter(customer => customer.noFollowUp));

  const filtered = filterStatus === 'All'
    ? activeCustomers
    : activeCustomers.filter(customer => customer.status === filterStatus);

  // Status summary counts
  const counts = activeCustomers.reduce((acc, c) => {
    acc[c.status] = (acc[c.status] ?? 0) + 1;
    return acc;
  }, {} as Record<CustomerStatus, number>);

  if (isLoading) return (
    <div className="flex items-center justify-center h-full">
      <div className="text-slate-400 text-sm">Loading CRM…</div>
    </div>
  );

  return (
    <div className="space-y-5 max-w-4xl">

      {/* Summary pills */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setFilterStatus('All')}
          className={`px-3 py-1.5 text-xs font-semibold rounded-full border transition-all ${
            filterStatus === 'All'
              ? 'bg-slate-800 text-white border-slate-800'
              : 'border-slate-200 text-slate-500 hover:border-slate-400'
          }`}
        >
          All · {activeCustomers.length}
        </button>
        {ALL_STATUSES.map(s => {
          const cfg = STATUS_CONFIG[s];
          const count = counts[s] ?? 0;
          return (
            <button key={s}
              onClick={() => setFilterStatus(s)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full border transition-all ${
                filterStatus === s
                  ? `${cfg.badge} ring-2 ring-offset-1`
                  : 'border-slate-200 text-slate-500 hover:border-slate-300'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
              {s} · {count}
            </button>
          );
        })}

        <div className="flex-1" />
        <ExcelImportExport
          compact
          title="CRM"
          templateFilename="CRM"
          templateSheets={[CRM_CUSTOMERS_SHEET, CRM_COMMS_SHEET]}
          canImport={canWrite}
          importHint="Include CRM Customers sheet plus optional CRM Communications sheet matched by Company Name."
          onExport={async () => {
            const bundle = await apiFetch('/crm/export-bundle');
            downloadWorkbook(`CRM-${todayStamp()}.xlsx`, [
              { name: CRM_CUSTOMERS_SHEET.name, headers: CRM_CUSTOMERS_SHEET.headers, rows: CRM_CUSTOMERS_SHEET.toRows(bundle.customers) },
              { name: CRM_COMMS_SHEET.name, headers: CRM_COMMS_SHEET.headers, rows: CRM_COMMS_SHEET.toRows(bundle.communications) },
            ]);
            toast.success('CRM exported (2 sheets)');
          }}
          onImport={async (wb) => {
            const cSheet = findSheet(wb.sheets, ['CRM Customers', 'Customers']) ?? wb.sheetNames[0];
            const cmSheet = findSheet(wb.sheets, ['CRM Communications', 'Communications']);
            const res = await postImport('/api/crm/import', {
              customers: cSheet ? mapSheetRows(wb.sheets[cSheet] ?? [], CRM_CUSTOMERS_SHEET.aliases) : [],
              communications: cmSheet ? mapSheetRows(wb.sheets[cmSheet] ?? [], CRM_COMMS_SHEET.aliases) : [],
            });
            qc.invalidateQueries({ queryKey: ['crm-customers'] });
            qc.invalidateQueries({ queryKey: ['crm-comms'] });
            return res;
          }}
        />
        {canWrite && !showAdd && (
          <button
            onClick={() => setShowAdd(true)}
            className="flex items-center gap-2 px-4 py-1.5 bg-indigo-600 text-white text-xs font-semibold rounded-full hover:bg-indigo-700 transition-colors shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Customer
          </button>
        )}
      </div>

      {/* Add form */}
      {showAdd && <AddCustomerForm onDone={() => setShowAdd(false)} />}

      {/* Customer list */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-12 text-center">
          <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-3">
            <Users className="w-6 h-6 text-slate-400" />
          </div>
          <p className="text-slate-500 font-medium">
            {filterStatus === 'All' ? 'No customers need follow-up' : `No ${filterStatus} customers`}
          </p>
          <p className="text-slate-400 text-sm mt-1">
            {filterStatus === 'All' ? 'Customers marked No Follow-up Needed are available in the section below.' : 'Try a different filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(c => (
            <CustomerCard key={c.id} customer={c} canWrite={canWrite} onDelete={handleDelete} />
          ))}
        </div>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <button
          type="button"
          onClick={() => setShowNoFollowUp(open => !open)}
          aria-expanded={showNoFollowUp}
          className="flex w-full items-center justify-between px-5 py-4 text-left transition-colors hover:bg-slate-50"
        >
          <span>
            <span className="flex items-center gap-2 font-semibold text-slate-700">
              <BellOff className="h-4 w-4 text-slate-500" />
              No Follow-up Needed
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">{noFollowUpCustomers.length}</span>
            </span>
            <span className="mt-1 block text-xs text-slate-500">Saved customer records, kept separate from the follow-up list</span>
          </span>
          {showNoFollowUp ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
        </button>
        {showNoFollowUp && (
          noFollowUpCustomers.length === 0 ? (
            <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-400">No customers are marked No Follow-up Needed.</p>
          ) : (
            <div className="space-y-3 border-t border-slate-100 p-4">
              {noFollowUpCustomers.map(customer => (
                <CustomerCard
                  key={customer.id}
                  customer={customer}
                  canWrite={canWrite}
                  onDelete={handleDelete}
                  onRestore={customerToRestore => restoreMut.mutate(customerToRestore)}
                />
              ))}
            </div>
          )
        )}
      </section>
    </div>
  );
}
