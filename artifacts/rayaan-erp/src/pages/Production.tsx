import React, { useState } from 'react';
import { useGetProductionItems, useCreateProductionItem, useUpdateProductionItem, useDeleteProductionItem, getGetProductionItemsQueryKey, ProductionItem, ProductionItemStatus } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Plus, Edit2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Input, Label, Select, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Badge, Card, formatDate } from '../components/ui';
import { SlideOver } from '../components/SlideOver';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import { PRODUCTION_SHEET, downloadWorkbook, findSheet, mapSheetRows, todayStamp } from '../lib/excelSheets';

export default function Production() {
  const queryClient = useQueryClient();
  const { data: items = [], isLoading } = useGetProductionItems();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ProductionItem | null>(null);

  const handleOpenForm = (item?: ProductionItem) => {
    setEditingItem(item || null);
    setIsFormOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h2 className="text-xl font-bold tracking-tight">Active Production Runs</h2>
        <div className="flex items-center gap-2">
          <ExcelImportExport
            title="Production Tracker"
            templateFilename="Production"
            templateSheets={[PRODUCTION_SHEET]}
            importHint="Matches existing runs by Order No + Product. New rows are created automatically."
            onExport={() => {
              downloadWorkbook(`Production-${todayStamp()}.xlsx`, [
                { name: PRODUCTION_SHEET.name, headers: PRODUCTION_SHEET.headers, rows: PRODUCTION_SHEET.toRows(items) },
              ]);
              toast.success('Production data exported');
            }}
            onImport={async (wb) => {
              const name = findSheet(wb.sheets, ['Production']) ?? wb.sheetNames[0];
              const rows = mapSheetRows(wb.sheets[name] ?? [], PRODUCTION_SHEET.aliases);
              const res = await postImport('/api/production/import', { rows });
              queryClient.invalidateQueries({ queryKey: getGetProductionItemsQueryKey() });
              return res;
            }}
          />
          <Button onClick={() => handleOpenForm()}>
            <Plus className="w-4 h-4 mr-2" /> New Run
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order No</TableHead>
              <TableHead>Product</TableHead>
              <TableHead>Qty</TableHead>
              <TableHead>Start Date</TableHead>
              <TableHead>Expected End</TableHead>
              <TableHead>Completion</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={8} className="text-center py-8">Loading...</TableCell></TableRow>
            ) : items.map(item => (
              <TableRow key={item.id}>
                <TableCell className="font-semibold">{item.orderNo}</TableCell>
                <TableCell>{item.product}</TableCell>
                <TableCell className="font-bold">{item.qtyToProduce}</TableCell>
                <TableCell>{formatDate(item.productionStart)}</TableCell>
                <TableCell>{formatDate(item.expectedEnd)}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-2 bg-slate-200 rounded-full overflow-hidden w-24">
                      <div 
                        className={`h-full rounded-full ${item.completionPct === 100 ? 'bg-emerald-500' : 'bg-primary'}`} 
                        style={{ width: `${item.completionPct}%` }} 
                      />
                    </div>
                    <span className="text-xs font-semibold w-8 text-right">{item.completionPct}%</span>
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant={
                    item.status === 'Completed' ? 'success' :
                    item.status === 'InProgress' ? 'info' :
                    item.status === 'OnHold' ? 'warning' : 'outline'
                  }>
                    {item.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="icon" onClick={() => handleOpenForm(item)}>
                    <Edit2 className="w-4 h-4 text-slate-500" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {!isLoading && items.length === 0 && (
              <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">No active production runs</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      <ProductionForm open={isFormOpen} onClose={() => setIsFormOpen(false)} initialData={editingItem} />
    </div>
  );
}

function ProductionForm({ open, onClose, initialData }: { open: boolean, onClose: () => void, initialData: ProductionItem | null }) {
  const queryClient = useQueryClient();
  const createMut = useCreateProductionItem();
  const updateMut = useUpdateProductionItem();
  const deleteMut = useDeleteProductionItem();

  const { register, handleSubmit, reset } = useForm({
    defaultValues: initialData || { orderNo: '', product: '', qtyToProduce: 1, completionPct: 0, status: 'NotStarted', productionStart: '', expectedEnd: '' }
  });

  React.useEffect(() => {
    if (open) reset(initialData || { orderNo: '', product: '', qtyToProduce: 1, completionPct: 0, status: 'NotStarted', productionStart: '', expectedEnd: '' });
  }, [initialData, open, reset]);

  const onSubmit = (data: any) => {
    const payload = {
      ...data,
      qtyToProduce: Number(data.qtyToProduce),
      completionPct: Number(data.completionPct)
    };

    if (initialData) {
      updateMut.mutate({ id: initialData.id, data: payload }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetProductionItemsQueryKey() });
          onClose();
        }
      });
    } else {
      createMut.mutate({ data: payload }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetProductionItemsQueryKey() });
          onClose();
        }
      });
    }
  };

  return (
    <SlideOver open={open} onClose={onClose} title={initialData ? "Edit Production Run" : "New Production Run"}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Order No</Label>
            <Input {...register('orderNo', { required: true })} />
          </div>
          <div className="space-y-2">
            <Label>Product</Label>
            <Input {...register('product', { required: true })} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Qty to Produce</Label>
            <Input type="number" {...register('qtyToProduce', { required: true })} />
          </div>
          <div className="space-y-2">
            <Label>Completion %</Label>
            <Input type="number" min="0" max="100" {...register('completionPct')} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Start Date</Label>
            <Input type="date" {...register('productionStart')} />
          </div>
          <div className="space-y-2">
            <Label>Expected End Date</Label>
            <Input type="date" {...register('expectedEnd')} />
          </div>
        </div>

        <div className="space-y-2">
          <Label>Status</Label>
          <Select {...register('status')}>
            {Object.values(ProductionItemStatus).map(v => <option key={v} value={v}>{v}</option>)}
          </Select>
        </div>

        <div className="pt-6 flex justify-between">
          {initialData ? (
            <Button type="button" variant="destructive" onClick={() => {
              if(window.confirm('Delete?')) {
                deleteMut.mutate({id: initialData.id}, { onSuccess: () => { queryClient.invalidateQueries({queryKey: getGetProductionItemsQueryKey()}); onClose(); } })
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
