import React, { useState } from 'react';
import { useGetUsers, useCreateUser, useUpdateUser, useDeleteUser, getGetUsersQueryKey, User, UserRole } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Plus, Edit2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Input, Label, Select, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Badge, Card, formatDate } from '../components/ui';
import { SlideOver } from '../components/SlideOver';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import { USERS_SHEET, downloadWorkbook, findSheet, mapSheetRows, todayStamp } from '../lib/excelSheets';

export default function Users() {
  const queryClient = useQueryClient();
  const { data: users = [], isLoading } = useGetUsers();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<User | null>(null);

  const handleOpenForm = (item?: User) => {
    setEditingItem(item || null);
    setIsFormOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h2 className="text-xl font-bold tracking-tight">System Users</h2>
        <div className="flex items-center gap-2">
          <ExcelImportExport
            title="Users"
            templateFilename="Users"
            templateSheets={[USERS_SHEET]}
            importHint="Password column is required when creating brand-new user accounts."
            onExport={() => {
              downloadWorkbook(`Users-${todayStamp()}.xlsx`, [
                { name: USERS_SHEET.name, headers: USERS_SHEET.headers, rows: USERS_SHEET.toRows(users) },
              ]);
              toast.success('Users exported');
            }}
            onImport={async (wb) => {
              const name = findSheet(wb.sheets, ['Users']) ?? wb.sheetNames[0];
              const rows = mapSheetRows(wb.sheets[name] ?? [], USERS_SHEET.aliases);
              const res = await postImport('/api/users/import', { rows });
              queryClient.invalidateQueries({ queryKey: getGetUsersQueryKey() });
              return res;
            }}
          />
          <Button onClick={() => handleOpenForm()}>
            <Plus className="w-4 h-4 mr-2" /> Add User
          </Button>
        </div>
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
              <TableRow><TableCell colSpan={5} className="text-center py-8">Loading...</TableCell></TableRow>
            ) : users.map(item => (
              <TableRow key={item.id}>
                <TableCell className="font-semibold">{item.name}</TableCell>
                <TableCell className="font-mono text-slate-500">{item.username}</TableCell>
                <TableCell>
                  <Badge variant={
                    item.role === 'admin' ? 'purple' :
                    item.role === 'accounts' ? 'info' :
                    item.role === 'production' ? 'warning' : 'secondary'
                  }>
                    {item.role}
                  </Badge>
                </TableCell>
                <TableCell>{formatDate(item.createdAt)}</TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="icon" onClick={() => handleOpenForm(item)}>
                    <Edit2 className="w-4 h-4 text-slate-500" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <UserForm open={isFormOpen} onClose={() => setIsFormOpen(false)} initialData={editingItem} />
    </div>
  );
}

function UserForm({ open, onClose, initialData }: { open: boolean, onClose: () => void, initialData: User | null }) {
  const queryClient = useQueryClient();
  const createMut = useCreateUser();
  const updateMut = useUpdateUser();
  const deleteMut = useDeleteUser();

  type UserFormValues = { name: string; username: string; password: string; role: UserRole };
  const { register, handleSubmit, reset } = useForm<UserFormValues>({
    defaultValues: { name: initialData?.name || '', username: initialData?.username || '', password: '', role: (initialData?.role as UserRole) || UserRole.sales }
  });

  React.useEffect(() => {
    if (open) reset({ name: initialData?.name || '', username: initialData?.username || '', password: '', role: (initialData?.role as UserRole) || UserRole.sales });
  }, [initialData, open, reset]);

  const onSubmit = (data: any) => {
    if (initialData) {
      updateMut.mutate({ id: initialData.id, data }, { onSuccess: () => { queryClient.invalidateQueries({queryKey: getGetUsersQueryKey()}); onClose(); } });
    } else {
      createMut.mutate({ data }, { onSuccess: () => { queryClient.invalidateQueries({queryKey: getGetUsersQueryKey()}); onClose(); } });
    }
  };

  return (
    <SlideOver open={open} onClose={onClose} title={initialData ? "Edit User" : "New User"}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        <div className="space-y-2"><Label>Full Name</Label><Input {...register('name', { required: true })} /></div>
        <div className="space-y-2">
          <Label>Username</Label>
          <Input {...register('username', { required: !initialData })} disabled={!!initialData} className={initialData ? "bg-slate-100" : ""} />
        </div>
        <div className="space-y-2">
          <Label>Role</Label>
          <Select {...register('role', { required: true })}>
            {Object.values(UserRole).map(v => <option key={v} value={v}>{v}</option>)}
          </Select>
        </div>
        <div className="space-y-2">
          <Label>{initialData ? "New Password (leave blank to keep current)" : "Password"}</Label>
          <Input type="password" {...register('password', { required: !initialData })} />
        </div>

        <div className="pt-6 flex justify-between">
          {initialData ? (
            <Button type="button" variant="destructive" onClick={() => { if(window.confirm('Delete user?')) deleteMut.mutate({id: initialData.id}, { onSuccess: () => { queryClient.invalidateQueries({queryKey: getGetUsersQueryKey()}); onClose(); } }) }}>
              <Trash2 className="w-4 h-4 mr-2" /> Delete
            </Button>
          ) : <div />}
          <div className="space-x-3"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit">Save</Button></div>
        </div>
      </form>
    </SlideOver>
  );
}
