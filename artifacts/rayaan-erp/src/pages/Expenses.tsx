import React, { useState } from 'react';
import { useGetExpenses, useGetExpensesSummary, useCreateExpense, useUpdateExpense, useDeleteExpense, getGetExpensesQueryKey, getGetExpensesSummaryQueryKey, Expense } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Plus, Edit2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Input, Label, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Card, CardContent, formatINR, formatDate, Badge } from '../components/ui';
import { SlideOver } from '../components/SlideOver';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import { EXPENSES_SHEET, downloadWorkbook, findSheet, mapSheetRows, todayStamp } from '../lib/excelSheets';

export default function Expenses() {
  const queryClient = useQueryClient();
  const { data: expenses = [], isLoading } = useGetExpenses();
  const { data: summary = [] } = useGetExpensesSummary();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Expense | null>(null);

  const handleOpenForm = (item?: Expense) => {
    setEditingItem(item || null);
    setIsFormOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h2 className="text-xl font-bold tracking-tight">Company Expenses</h2>
        <div className="flex items-center gap-2">
          <ExcelImportExport
            title="Expenses"
            templateFilename="Expenses"
            templateSheets={[EXPENSES_SHEET]}
            importHint="Required columns: Category and Amount. Date defaults to today if omitted."
            onExport={() => {
              downloadWorkbook(`Expenses-${todayStamp()}.xlsx`, [
                { name: EXPENSES_SHEET.name, headers: EXPENSES_SHEET.headers, rows: EXPENSES_SHEET.toRows(expenses) },
              ]);
              toast.success('Expenses exported');
            }}
            onImport={async (wb) => {
              const name = findSheet(wb.sheets, ['Expenses']) ?? wb.sheetNames[0];
              const rows = mapSheetRows(wb.sheets[name] ?? [], EXPENSES_SHEET.aliases);
              const res = await postImport('/api/expenses/import', { rows });
              queryClient.invalidateQueries({ queryKey: getGetExpensesQueryKey() });
              queryClient.invalidateQueries({ queryKey: getGetExpensesSummaryQueryKey() });
              queryClient.invalidateQueries({ queryKey: ['/api/dashboard'] });
              return res;
            }}
          />
          <Button onClick={() => handleOpenForm()}>
            <Plus className="w-4 h-4 mr-2" /> Record Expense
          </Button>
        </div>
      </div>

      <div className="flex gap-4 overflow-x-auto pb-2 custom-scrollbar">
        {summary.map(s => (
          <Card key={s.category} className="min-w-[200px] shrink-0 border-l-4 border-l-primary">
            <CardContent className="p-4">
              <p className="text-xs font-semibold text-muted-foreground uppercase">{s.category}</p>
              <h3 className="text-xl font-bold mt-1">{formatINR(s.total)}</h3>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Company/Vendor</TableHead>
              <TableHead>Inv No</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={7} className="text-center py-8">Loading...</TableCell></TableRow>
            ) : expenses.map(item => (
              <TableRow key={item.id}>
                <TableCell>{formatDate(item.date)}</TableCell>
                <TableCell><Badge variant="secondary">{item.category}</Badge></TableCell>
                <TableCell className="font-sans max-w-xs truncate">{item.description}</TableCell>
                <TableCell>{item.company || '-'}</TableCell>
                <TableCell>{item.invNo || '-'}</TableCell>
                <TableCell className="font-bold text-rose-600">{formatINR(item.amount)}</TableCell>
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

      <ExpenseForm open={isFormOpen} onClose={() => setIsFormOpen(false)} initialData={editingItem} />
    </div>
  );
}

function ExpenseForm({ open, onClose, initialData }: { open: boolean, onClose: () => void, initialData: Expense | null }) {
  const queryClient = useQueryClient();
  const createMut = useCreateExpense();
  const updateMut = useUpdateExpense();
  const deleteMut = useDeleteExpense();

  const { register, handleSubmit, reset } = useForm({
    defaultValues: initialData || { date: new Date().toISOString().split('T')[0], category: 'Raw Materials', description: '', amount: 0, company: '', invNo: '' }
  });

  React.useEffect(() => {
    if (open) reset(initialData || { date: new Date().toISOString().split('T')[0], category: 'Raw Materials', description: '', amount: 0, company: '', invNo: '' });
  }, [initialData, open, reset]);

  const onSubmit = (data: any) => {
    const payload = { ...data, amount: Number(data.amount) };
    if (initialData) {
      updateMut.mutate({ id: initialData.id, data: payload }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetExpensesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetExpensesSummaryQueryKey() });
          onClose();
        }
      });
    } else {
      createMut.mutate({ data: payload }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetExpensesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetExpensesSummaryQueryKey() });
          onClose();
        }
      });
    }
  };

  return (
    <SlideOver open={open} onClose={onClose} title={initialData ? "Edit Expense" : "Record Expense"}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2"><Label>Date</Label><Input type="date" {...register('date', { required: true })} /></div>
          <div className="space-y-2">
            <Label>Category</Label>
            <Input list="categories" {...register('category', { required: true })} placeholder="e.g. Raw Materials" />
            <datalist id="categories">
              <option value="Raw Materials" />
              <option value="Logistics" />
              <option value="Electricity" />
              <option value="Salaries" />
              <option value="Maintenance" />
              <option value="Office" />
            </datalist>
          </div>
        </div>
        
        <div className="space-y-2"><Label>Amount (₹)</Label><Input type="number" step="0.01" {...register('amount', { required: true })} /></div>
        <div className="space-y-2"><Label>Description</Label><Input {...register('description')} /></div>
        
        <div className="grid grid-cols-2 gap-4 pt-4 border-t">
          <div className="space-y-2"><Label>Company / Vendor</Label><Input {...register('company')} /></div>
          <div className="space-y-2"><Label>Invoice No</Label><Input {...register('invNo')} /></div>
        </div>

        <div className="pt-6 flex justify-between">
          {initialData ? (
            <Button type="button" variant="destructive" onClick={() => {
              if(window.confirm('Delete?')) {
                deleteMut.mutate({id: initialData.id}, { onSuccess: () => { queryClient.invalidateQueries({queryKey: getGetExpensesQueryKey()}); onClose(); } })
              }
            }}>
              <Trash2 className="w-4 h-4 mr-2" /> Delete
            </Button>
          ) : <div />}
          <div className="space-x-3">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit">Save</Button>
          </div>
        </div>
      </form>
    </SlideOver>
  );
}
