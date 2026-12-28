import React, { useState } from 'react';
import {
  useGetDispatchItems, useCreateDispatchItem, useUpdateDispatchItem,
  useDeleteDispatchItem, getGetDispatchItemsQueryKey, DispatchItem,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Plus, Edit2, Trash2, Truck, Clock, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Button, Input, Label, Select, Table, TableHeader, TableBody, TableRow,
  TableHead, TableCell, Badge, Card, formatDate, cn,
} from '../components/ui';
import { SlideOver } from '../components/SlideOver';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import { DISPATCH_SHEET, downloadWorkbook, findSheet, mapSheetRows, todayStamp } from '../lib/excelSheets';

type DispatchStatus = 'InProduction' | 'Waiting' | 'Dispatched' | string;

const STATUS_META: Record<string, { label: string; badge: string; icon: React.ElementType }> = {
  InProduction: { label: 'In Production', badge: 'bg-blue-100 text-blue-700',   icon: Truck },
  Waiting:      { label: 'Waiting',        badge: 'bg-amber-100 text-amber-700', icon: Clock },
  Dispatched:   { label: 'Dispatched',     badge: 'bg-emerald-100 text-emerald-700', icon: CheckCircle2 },
  // Legacy values
  Pending:      { label: 'Pending',        badge: 'bg-slate-100 text-slate-600', icon: Clock },
  InTransit:    { label: 'In Transit',     badge: 'bg-indigo-100 text-indigo-700', icon: Truck },
  Delivered:    { label: 'Delivered',      badge: 'bg-emerald-100 text-emerald-700', icon: CheckCircle2 },
  Returned:     { label: 'Returned',       badge: 'bg-red-100 text-red-700',     icon: Truck },
};

const QUICK_STATUSES: DispatchStatus[] = ['InProduction', 'Waiting', 'Dispatched'];

function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? { label: status, badge: 'bg-slate-100 text-slate-600', icon: Clock };
  return (
    <span className={cn('text-xs font-semibold px-2 py-0.5 rounded-full', meta.badge)}>
      {meta.label}
    </span>
  );
}

function QuickStatusButtons({ item, onUpdate }: { item: DispatchItem; onUpdate: (id: number, status: string) => void }) {
  return (
    <div className="flex gap-1">
      {QUICK_STATUSES.map(s => {
        const meta    = STATUS_META[s];
        const active  = (item.deliveryStatus as string) === s;
        const Icon    = meta.icon;
        return (
          <button
            key={s}
            onClick={() => !active && onUpdate(item.id, s)}
            className={cn(
              'inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold transition-all border',
              active
                ? 'bg-primary text-white border-primary shadow-sm'
                : 'bg-white text-slate-500 border-slate-200 hover:border-primary hover:text-primary'
            )}
          >
            <Icon className="w-3 h-3" />
            {meta.label}
          </button>
        );
      })}
    </div>
  );
}

type StatusFilter = 'All' | 'InProduction' | 'Waiting' | 'Dispatched';

export default function Dispatch() {
  const { data: items = [], isLoading } = useGetDispatchItems();
  const queryClient = useQueryClient();
  const updateMut   = useUpdateDispatchItem();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<DispatchItem | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');

  const handleQuickStatus = (id: number, status: string) => {
    const updates: any = { deliveryStatus: status };
    if (status === 'Dispatched') {
      updates.dispatchDate = new Date().toISOString().split('T')[0];
    }
    updateMut.mutate(
      { id, data: updates },
      { onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetDispatchItemsQueryKey() }) }
    );
  };

  const handleOpenForm = (item?: DispatchItem) => {
    setEditingItem(item || null);
    setIsFormOpen(true);
  };

  const filtered = items.filter(item => {
    if (statusFilter === 'All') return true;
    return (item.deliveryStatus as string) === statusFilter;
  });

  const filterCounts = {
    All:           items.length,
    InProduction:  items.filter(i => (i.deliveryStatus as string) === 'InProduction').length,
    Waiting:       items.filter(i => (i.deliveryStatus as string) === 'Waiting').length,
    Dispatched:    items.filter(i => (i.deliveryStatus as string) === 'Dispatched').length,
  } as Record<StatusFilter, number>;

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div className="flex items-center gap-2">
          {(['All','InProduction','Waiting','Dispatched'] as StatusFilter[]).map(f => (
            <button
              key={f}
              onClick={() => setStatusFilter(f)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-sm font-semibold transition-all flex items-center gap-1.5',
                statusFilter === f
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-600 hover:border-primary hover:text-primary'
              )}
            >
              {f === 'InProduction' ? 'In Production' : f}
              <span className={cn(
                'text-[10px] font-bold px-1.5 py-0.5 rounded-full',
                statusFilter === f ? 'bg-white/20' : 'bg-slate-100 text-slate-500'
              )}>
                {filterCounts[f]}
              </span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <ExcelImportExport
            title="Dispatch Register"
            templateFilename="Dispatch"
            templateSheets={[DISPATCH_SHEET]}
            importHint="Matches existing entries by Order No + Customer + Product. New entries are created automatically."
            onExport={() => {
              downloadWorkbook(`Dispatch-${todayStamp()}.xlsx`, [
                { name: DISPATCH_SHEET.name, headers: DISPATCH_SHEET.headers, rows: DISPATCH_SHEET.toRows(items) },
              ]);
              toast.success('Dispatch register exported');
            }}
            onImport={async (wb) => {
              const name = findSheet(wb.sheets, ['Dispatch']) ?? wb.sheetNames[0];
              const rows = mapSheetRows(wb.sheets[name] ?? [], DISPATCH_SHEET.aliases);
              const res = await postImport('/api/dispatch/import', { rows });
              queryClient.invalidateQueries({ queryKey: getGetDispatchItemsQueryKey() });
              return res;
            }}
          />
          <Button onClick={() => handleOpenForm()}>
            <Plus className="w-4 h-4 mr-2" /> Manual Entry
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order No</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Product / Machine</TableHead>
              <TableHead className="text-center">Qty</TableHead>
              <TableHead>Dispatch Date</TableHead>
              <TableHead>Transporter</TableHead>
              <TableHead>LR / Docket</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Quick Update</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={10} className="text-center py-10 text-muted-foreground">
                  Loading dispatch records…
                </TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="text-center py-10 text-muted-foreground">
                  {statusFilter === 'All'
                    ? 'No dispatch records. Orders will appear here automatically when set to In Production.'
                    : `No records with status "${statusFilter}"`}
                </TableCell>
              </TableRow>
            ) : filtered.map(item => (
              <TableRow
                key={item.id}
                className={cn(
                  'transition-colors',
                  (item.deliveryStatus as string) === 'Dispatched' ? 'bg-emerald-50/30' :
                  (item.deliveryStatus as string) === 'InProduction' ? 'bg-blue-50/30' :
                  (item.deliveryStatus as string) === 'Waiting' ? 'bg-amber-50/20' : ''
                )}
              >
                <TableCell className="font-semibold">{item.orderNo}</TableCell>
                <TableCell>{item.customerName}</TableCell>
                <TableCell className="font-medium">{item.product}</TableCell>
                <TableCell className="text-center font-bold">{item.qtyDispatched}</TableCell>
                <TableCell>{formatDate(item.dispatchDate)}</TableCell>
                <TableCell>{item.vehicleTransporter || '—'}</TableCell>
                <TableCell className="font-mono text-xs">{item.lrDocketNo || '—'}</TableCell>
                <TableCell><StatusBadge status={item.deliveryStatus as string} /></TableCell>
                <TableCell>
                  <QuickStatusButtons item={item} onUpdate={handleQuickStatus} />
                </TableCell>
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

      <DispatchForm open={isFormOpen} onClose={() => setIsFormOpen(false)} initialData={editingItem} />
    </div>
  );
}

function DispatchForm({ open, onClose, initialData }: {
  open: boolean;
  onClose: () => void;
  initialData: DispatchItem | null;
}) {
  const queryClient = useQueryClient();
  const createMut   = useCreateDispatchItem();
  const updateMut   = useUpdateDispatchItem();
  const deleteMut   = useDeleteDispatchItem();

  type FormValues = {
    dispatchDate: string; orderNo: string; customerName: string; product: string;
    qtyDispatched: number; vehicleTransporter: string; lrDocketNo: string; deliveryStatus: string;
  };

  const blank: FormValues = {
    dispatchDate: new Date().toISOString().split('T')[0],
    orderNo: '', customerName: '', product: '', qtyDispatched: 1,
    vehicleTransporter: '', lrDocketNo: '', deliveryStatus: 'InProduction',
  };

  const toFormValues = (item: DispatchItem | null): FormValues => {
    if (!item) return blank;
    return {
      dispatchDate:       item.dispatchDate ?? blank.dispatchDate,
      orderNo:            item.orderNo,
      customerName:       item.customerName,
      product:            item.product,
      qtyDispatched:      item.qtyDispatched,
      vehicleTransporter: item.vehicleTransporter ?? '',
      lrDocketNo:         item.lrDocketNo ?? '',
      deliveryStatus:     item.deliveryStatus as string,
    };
  };

  const { register, handleSubmit, reset } = useForm<FormValues>({
    defaultValues: toFormValues(initialData),
  });

  React.useEffect(() => {
    if (open) reset(toFormValues(initialData));
  }, [initialData, open, reset]);

  const onSubmit = (data: any) => {
    const payload = { ...data, qtyDispatched: Number(data.qtyDispatched) };
    if (initialData) {
      updateMut.mutate({ id: initialData.id, data: payload }, {
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetDispatchItemsQueryKey() }); onClose(); },
      });
    } else {
      createMut.mutate({ data: payload }, {
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetDispatchItemsQueryKey() }); onClose(); },
      });
    }
  };

  const handleDelete = () => {
    if (!initialData || !window.confirm('Delete this dispatch record?')) return;
    deleteMut.mutate({ id: initialData.id }, {
      onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetDispatchItemsQueryKey() }); onClose(); },
    });
  };

  return (
    <SlideOver open={open} onClose={onClose} title={initialData ? 'Edit Dispatch Record' : 'Manual Dispatch Entry'}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2"><Label>Dispatch Date</Label><Input type="date" {...register('dispatchDate')} /></div>
          <div className="space-y-2"><Label>Order No</Label><Input {...register('orderNo', { required: true })} /></div>
        </div>
        <div className="space-y-2"><Label>Customer</Label><Input {...register('customerName', { required: true })} /></div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2"><Label>Product / Machine</Label><Input {...register('product', { required: true })} /></div>
          <div className="space-y-2"><Label>Qty</Label><Input type="number" {...register('qtyDispatched', { required: true })} /></div>
        </div>
        <div className="space-y-2"><Label>Transporter / Vehicle</Label><Input {...register('vehicleTransporter')} /></div>
        <div className="space-y-2"><Label>LR / Docket No</Label><Input {...register('lrDocketNo')} /></div>
        <div className="space-y-2">
          <Label>Status</Label>
          <Select {...register('deliveryStatus')}>
            {Object.entries(STATUS_META).map(([v, m]) => (
              <option key={v} value={v}>{m.label}</option>
            ))}
          </Select>
        </div>
        <div className="pt-6 flex justify-between">
          {initialData ? (
            <Button type="button" variant="destructive" onClick={handleDelete}>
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
