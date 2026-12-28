import React, { useState, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useGetUsers, useCreateUser, useUpdateUser, useDeleteUser, getGetUsersQueryKey, User, UserRole } from '@workspace/api-client-react';
import { useForm } from 'react-hook-form';
import {
  Plus, Edit2, Trash2, Users, ShieldCheck, Save,
  RefreshCw, AlertTriangle, CheckCircle2, User as UserIcon,
} from 'lucide-react';
import { Button, Input, Label, Select, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Badge, Card, formatDate } from '../components/ui';
import { SlideOver } from '../components/SlideOver';
import { cn } from '../components/ui';
import { toast } from 'sonner';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import {
  USERS_SHEET,
  ROLE_PERMISSIONS_SHEET,
  downloadWorkbook,
  findSheet,
  mapSheetRows,
  todayStamp,
} from '../lib/excelSheets';

// ── Types ──────────────────────────────────────────────────────────────────────
type RolePermission = { id: number; role: string; moduleId: string };

// ── Module definitions (master list — must match Shell.tsx + API) ────────────
const ALL_MODULES = [
  { id: 'dashboard',         label: 'Dashboard' },
  { id: 'spare-parts',       label: 'Spare Parts' },
  { id: 'machines',          label: 'Machines' },
  { id: 'orders',            label: 'Orders' },
  { id: 'customer-payments', label: 'Customer Payments' },
  { id: 'production',        label: 'Production Tracker' },
  { id: 'dispatch',          label: 'Dispatch Register' },
  { id: 'expenses',          label: 'Expenses' },
  { id: 'vendor-ledger',     label: 'Vendor Ledger' },
  { id: 'gst-register',      label: 'GST Register' },
  { id: 'to-order',          label: 'To Order' },
  { id: 'stock-activity',    label: 'Stock Activity' },
  { id: 'crm',               label: 'CRM' },
  { id: 'admin',             label: 'Admin Panel' },
];

const ALL_ROLES: { id: string; label: string; color: string }[] = [
  { id: 'admin',      label: 'Admin',      color: 'bg-violet-100 text-violet-700 border-violet-200' },
  { id: 'accounts',   label: 'Accounts',   color: 'bg-blue-100 text-blue-700 border-blue-200' },
  { id: 'production', label: 'Production', color: 'bg-amber-100 text-amber-700 border-amber-200' },
  { id: 'sales',      label: 'Sales',      color: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
];

// ── Fetch helpers ──────────────────────────────────────────────────────────────
function fetchPermissions(): Promise<RolePermission[]> {
  return fetch('/api/role-permissions', { credentials: 'include' }).then(r => {
    if (!r.ok) throw new Error('Failed to load permissions');
    return r.json();
  });
}

function putPermissions(entries: { role: string; moduleId: string }[]): Promise<RolePermission[]> {
  return fetch('/api/role-permissions', {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entries),
  }).then(r => {
    if (!r.ok) throw new Error('Failed to save permissions');
    return r.json();
  });
}

// ── Tab component ──────────────────────────────────────────────────────────────
type Tab = 'users' | 'permissions';

// ══════════════════════════════════════════════════════════════════════════════
export default function Admin() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('users');

  return (
    <div className="space-y-6">
      {/* Tab switcher + Import/Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 bg-slate-100 p-1 rounded-xl w-fit border border-slate-200">
          <TabButton active={tab === 'users'} onClick={() => setTab('users')} icon={<UserIcon className="w-4 h-4" />}>
            User Management
          </TabButton>
          <TabButton active={tab === 'permissions'} onClick={() => setTab('permissions')} icon={<ShieldCheck className="w-4 h-4" />}>
            Role Permissions
          </TabButton>
        </div>

        <ExcelImportExport
          title="Admin Panel"
          templateFilename="Admin-Panel"
          templateSheets={[USERS_SHEET, ROLE_PERMISSIONS_SHEET]}
          importHint="Password column is required only when creating brand-new user accounts. Admin always retains Admin Panel access."
          onExport={async () => {
            const [uRes, pRes] = await Promise.all([
              fetch('/api/users', { credentials: 'include' }),
              fetch('/api/role-permissions', { credentials: 'include' }),
            ]);
            if (!uRes.ok || !pRes.ok) throw new Error('Failed to export admin settings');
            const [users, perms] = await Promise.all([uRes.json(), pRes.json()]);
            downloadWorkbook(`Admin-Panel-${todayStamp()}.xlsx`, [
              { name: USERS_SHEET.name, headers: USERS_SHEET.headers, rows: USERS_SHEET.toRows(users) },
              { name: ROLE_PERMISSIONS_SHEET.name, headers: ROLE_PERMISSIONS_SHEET.headers, rows: ROLE_PERMISSIONS_SHEET.toRows(perms) },
            ]);
            toast.success('Admin settings exported (2 sheets)');
          }}
          onImport={async (wb) => {
            const uSheet = findSheet(wb.sheets, ['Users']);
            const pSheet = findSheet(wb.sheets, ['Role Permissions', 'Permissions']);
            let created = 0, updated = 0, skipped = 0;
            const warnings: string[] = [];
            if (uSheet) {
              const uRows = mapSheetRows(wb.sheets[uSheet] ?? [], USERS_SHEET.aliases);
              if (uRows.length > 0) {
                const r = await postImport('/api/users/import', { rows: uRows });
                created += r.created; updated += r.updated; skipped += r.skipped; warnings.push(...r.warnings);
                queryClient.invalidateQueries({ queryKey: getGetUsersQueryKey() });
              }
            }
            if (pSheet) {
              const pRows = mapSheetRows(wb.sheets[pSheet] ?? [], ROLE_PERMISSIONS_SHEET.aliases);
              if (pRows.length > 0) {
                const r = await postImport('/api/role-permissions/import', { rows: pRows });
                created += r.created; updated += r.updated; skipped += r.skipped; warnings.push(...r.warnings);
                queryClient.invalidateQueries({ queryKey: ['role-permissions'] });
              }
            }
            if (!uSheet && !pSheet) {
              const fallback = wb.sheetNames[0];
              if (tab === 'permissions') {
                const r = await postImport('/api/role-permissions/import', {
                  rows: mapSheetRows(wb.sheets[fallback] ?? [], ROLE_PERMISSIONS_SHEET.aliases),
                });
                queryClient.invalidateQueries({ queryKey: ['role-permissions'] });
                return r;
              }
              const r = await postImport('/api/users/import', {
                rows: mapSheetRows(wb.sheets[fallback] ?? [], USERS_SHEET.aliases),
              });
              queryClient.invalidateQueries({ queryKey: getGetUsersQueryKey() });
              return r;
            }
            return { created, updated, skipped, warnings };
          }}
        />
      </div>

      {tab === 'users'       && <UsersTab />}
      {tab === 'permissions' && <PermissionsTab />}
    </div>
  );
}

function TabButton({ active, onClick, icon, children }: {
  active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
        active
          ? "bg-white text-slate-900 shadow-sm border border-slate-200"
          : "text-slate-500 hover:text-slate-700"
      )}
    >
      {icon}
      {children}
    </button>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
//  Tab 1 — User Management
// ══════════════════════════════════════════════════════════════════════════════
function UsersTab() {
  const { data: users = [], isLoading } = useGetUsers();
  const [isFormOpen, setIsFormOpen]     = useState(false);
  const [editingUser, setEditingUser]   = useState<User | null>(null);

  const openCreate = () => { setEditingUser(null); setIsFormOpen(true); };
  const openEdit   = (u: User) => { setEditingUser(u); setIsFormOpen(true); };

  const roleBadge = (role: string) => {
    if (role === 'admin')      return 'purple';
    if (role === 'accounts')   return 'info';
    if (role === 'production') return 'warning';
    return 'secondary';
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-lg font-semibold text-slate-800">System Users</h3>
          <p className="text-sm text-slate-500 mt-0.5">Create and manage user accounts. Each user is assigned one role.</p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="w-4 h-4 mr-2" /> Add User
        </Button>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Username</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Created At</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={5} className="text-center py-8 text-slate-400">Loading users…</TableCell></TableRow>
            ) : users.length === 0 ? (
              <TableRow><TableCell colSpan={5} className="text-center py-8 text-slate-400">No users found</TableCell></TableRow>
            ) : users.map(u => (
              <TableRow key={u.id}>
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-sm font-bold text-slate-600 border border-slate-200">
                      {u.name.charAt(0).toUpperCase()}
                    </div>
                    <span className="font-semibold text-slate-800">{u.name}</span>
                  </div>
                </TableCell>
                <TableCell className="font-mono text-slate-500 text-sm">{u.username}</TableCell>
                <TableCell>
                  <Badge variant={roleBadge(u.role) as any}>{u.role}</Badge>
                </TableCell>
                <TableCell className="text-slate-500 text-sm">{formatDate(u.createdAt)}</TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="icon" onClick={() => openEdit(u)}>
                    <Edit2 className="w-4 h-4 text-slate-400" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <UserForm open={isFormOpen} onClose={() => setIsFormOpen(false)} initialData={editingUser} />
    </div>
  );
}

// ── User create / edit slide-over ─────────────────────────────────────────────
function UserForm({ open, onClose, initialData }: { open: boolean; onClose: () => void; initialData: User | null }) {
  const queryClient = useQueryClient();
  const createMut   = useCreateUser();
  const updateMut   = useUpdateUser();
  const deleteMut   = useDeleteUser();

  type FormValues = { name: string; username: string; password: string; role: UserRole };
  const { register, handleSubmit, reset } = useForm<FormValues>({
    defaultValues: {
      name: initialData?.name || '',
      username: initialData?.username || '',
      password: '',
      role: (initialData?.role as UserRole) || UserRole.production,
    },
  });

  React.useEffect(() => {
    if (open) {
      reset({
        name: initialData?.name || '',
        username: initialData?.username || '',
        password: '',
        role: (initialData?.role as UserRole) || UserRole.production,
      });
    }
  }, [initialData, open, reset]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: getGetUsersQueryKey() });

  const onSubmit = (data: FormValues) => {
    if (initialData) {
      updateMut.mutate({ id: initialData.id, data }, { onSuccess: () => { invalidate(); onClose(); } });
    } else {
      createMut.mutate({ data }, { onSuccess: () => { invalidate(); onClose(); } });
    }
  };

  const handleDelete = () => {
    if (!initialData) return;
    if (!window.confirm(`Delete user "${initialData.name}"? This cannot be undone.`)) return;
    deleteMut.mutate({ id: initialData.id }, { onSuccess: () => { invalidate(); onClose(); } });
  };

  return (
    <SlideOver open={open} onClose={onClose} title={initialData ? 'Edit User' : 'New User'}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        <div className="space-y-2">
          <Label>Full Name</Label>
          <Input placeholder="e.g. Rahul Kumar" {...register('name', { required: true })} />
        </div>

        <div className="space-y-2">
          <Label>Username</Label>
          <Input
            placeholder="e.g. rahul123"
            {...register('username', { required: !initialData })}
            disabled={!!initialData}
            className={initialData ? 'bg-slate-50 text-slate-400' : ''}
          />
          {initialData && <p className="text-xs text-slate-400">Username cannot be changed after creation.</p>}
        </div>

        <div className="space-y-2">
          <Label>Role</Label>
          <Select {...register('role', { required: true })}>
            {ALL_ROLES.map(r => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </Select>
          <p className="text-xs text-slate-400">
            Role controls which pages this user can access — configurable in the Role Permissions tab.
          </p>
        </div>

        <div className="space-y-2">
          <Label>{initialData ? 'New Password' : 'Password'}</Label>
          <Input
            type="password"
            placeholder={initialData ? 'Leave blank to keep current' : 'Set a strong password'}
            {...register('password', { required: !initialData })}
          />
        </div>

        <div className="pt-6 flex justify-between items-center">
          {initialData ? (
            <Button type="button" variant="destructive" onClick={handleDelete} disabled={deleteMut.isPending}>
              <Trash2 className="w-4 h-4 mr-2" />
              {deleteMut.isPending ? 'Deleting…' : 'Delete'}
            </Button>
          ) : <div />}
          <div className="flex gap-3">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={createMut.isPending || updateMut.isPending}>
              {createMut.isPending || updateMut.isPending ? 'Saving…' : 'Save User'}
            </Button>
          </div>
        </div>
      </form>
    </SlideOver>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
//  Tab 2 — Role Permissions Matrix
// ══════════════════════════════════════════════════════════════════════════════
function PermissionsTab() {
  const queryClient = useQueryClient();

  const { data: rawPerms, isLoading, isError } = useQuery<RolePermission[]>({
    queryKey: ['role-permissions'],
    queryFn: fetchPermissions,
  });

  // Local draft state — Set of "role:moduleId" strings
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const [saved, setSaved] = useState(false);

  // Initialise draft when data arrives
  React.useEffect(() => {
    if (rawPerms && draft === null) {
      setDraft(new Set(rawPerms.map(p => `${p.role}:${p.moduleId}`)));
    }
  }, [rawPerms, draft]);

  const has = useCallback((role: string, moduleId: string) =>
    draft?.has(`${role}:${moduleId}`) ?? false,
  [draft]);

  const toggle = (role: string, moduleId: string) => {
    // Admin always keeps access to admin panel
    if (role === 'admin' && moduleId === 'admin') return;
    setDraft(prev => {
      if (!prev) return prev;
      const next = new Set(prev);
      const key  = `${role}:${moduleId}`;
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
    setSaved(false);
  };

  const saveMut = useMutation({
    mutationFn: () => {
      const entries = Array.from(draft ?? []).map(key => {
        const [role, ...rest] = key.split(':');
        return { role, moduleId: rest.join(':') };
      });
      return putPermissions(entries);
    },
    onSuccess: (updated) => {
      // Push fresh data into query cache so Shell nav refreshes instantly
      queryClient.setQueryData(['role-permissions'], updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    },
  });

  if (isLoading) return (
    <div className="flex items-center gap-2 text-slate-400 py-12 justify-center">
      <RefreshCw className="w-4 h-4 animate-spin" /> Loading permissions…
    </div>
  );
  if (isError) return (
    <div className="flex items-center gap-2 text-red-500 py-12 justify-center">
      <AlertTriangle className="w-4 h-4" /> Failed to load permissions.
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex justify-between items-start">
        <div>
          <h3 className="text-lg font-semibold text-slate-800">Role Permissions</h3>
          <p className="text-sm text-slate-500 mt-0.5">
            Toggle which pages each role can see. Changes sync in real time to active users.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {saved && (
            <span className="flex items-center gap-1.5 text-sm text-emerald-600 font-medium">
              <CheckCircle2 className="w-4 h-4" /> Saved
            </span>
          )}
          <Button onClick={() => saveMut.mutate()} disabled={saveMut.isPending}>
            <Save className="w-4 h-4 mr-2" />
            {saveMut.isPending ? 'Saving…' : 'Save Changes'}
          </Button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="text-left px-5 py-3.5 font-semibold text-slate-700 w-52">Module / Page</th>
              {ALL_ROLES.map(role => (
                <th key={role.id} className="px-5 py-3.5 text-center font-semibold">
                  <span className={cn(
                    "inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border",
                    role.color
                  )}>
                    {role.label}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ALL_MODULES.map((mod, idx) => (
              <tr
                key={mod.id}
                className={cn(
                  "border-b border-slate-100 last:border-0",
                  idx % 2 === 0 ? "bg-white" : "bg-slate-50/50"
                )}
              >
                <td className="px-5 py-3.5 font-medium text-slate-700">{mod.label}</td>
                {ALL_ROLES.map(role => {
                  const locked    = role.id === 'admin' && mod.id === 'admin';
                  const checked   = has(role.id, mod.id);
                  return (
                    <td key={role.id} className="px-5 py-3.5 text-center">
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => toggle(role.id, mod.id)}
                        title={locked ? 'Admin always has Admin Panel access' : undefined}
                        className={cn(
                          "w-6 h-6 rounded border-2 flex items-center justify-center mx-auto transition-all",
                          locked
                            ? "bg-violet-500 border-violet-500 cursor-not-allowed opacity-70"
                            : checked
                            ? "bg-primary border-primary hover:bg-primary/90"
                            : "bg-white border-slate-300 hover:border-slate-400"
                        )}
                      >
                        {(checked || locked) && (
                          <svg className="w-3.5 h-3.5 text-white" viewBox="0 0 12 12" fill="none">
                            <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-slate-400">
        Note: API-level access controls are enforced separately on the server. These settings control sidebar visibility only.
      </p>
    </div>
  );
}
