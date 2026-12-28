import React, { useState, useMemo } from 'react';
import {
  useGetOrders, useCreateOrder, useUpdateOrder, useDeleteOrder,
  useGetMachines, useGetMe,
  getGetOrdersQueryKey, Order, OrderItem, OrderStatus, OrderInputStatus,
  type Machine,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useFieldArray, useForm } from 'react-hook-form';
import { Plus, Edit2, Trash2, Search, ChevronDown, ChevronRight, X, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import { ORDERS_SHEET, ORDER_ITEMS_SHEET, downloadWorkbook, findSheet, mapSheetRows, todayStamp } from '../lib/excelSheets';
import {
  Button, Input, Label, Select, Table, TableHeader, TableBody, TableRow,
  TableHead, TableCell, Badge, Card, formatDate, cn,
} from '../components/ui';
import { SlideOver } from '../components/SlideOver';

type ItemDraft = {
  id?: number | null;
  product: string;
  machineId: number | null;
  qty: number;
  cutting: number | null;
  fabrication: number | null;
  painting: number | null;
  assembly: number | null;
  delivery: number | null;
  remarks: string;
};

type OrderForm = {
  priority: string;
  orderNo: string;
  customerName: string;
  expectedDeliveryDate: string;
  orderReceived: string;
  advanceReceived: string;
  status: OrderInputStatus;
  remarks: string;
  items: ItemDraft[];
};

const BLANK_ITEM: ItemDraft = {
  product: '', machineId: null, qty: 1,
  cutting: null, fabrication: null, painting: null, assembly: null, delivery: null,
  remarks: '',
};

const STATUS_BADGE: Record<string, 'success' | 'info' | 'purple' | 'destructive' | 'warning'> = {
  Completed: 'success', InProduction: 'info', Dispatched: 'purple',
  Cancelled: 'destructive', Pending: 'warning',
};

/** Compute days until expected delivery. Positive = future, negative = overdue */
function daysUntil(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const delivery = new Date(dateStr);
  if (isNaN(delivery.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  delivery.setHours(0, 0, 0, 0);
  return Math.ceil((delivery.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function DeliveryDateCell({ dateStr }: { dateStr: string | null | undefined }) {
  const days = daysUntil(dateStr);
  if (!dateStr) return <span className="text-muted-foreground">—</span>;

  const formatted = new Date(dateStr).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric'
  });

  let badgeClass = '';
  let badgeText  = '';

  if (days === null) {
    return <span className="font-bold text-slate-800">{formatted}</span>;
  } else if (days > 7) {
    badgeClass = 'bg-emerald-100 text-emerald-700';
    badgeText  = `${days}d left`;
  } else if (days >= 1) {
    badgeClass = 'bg-amber-100 text-amber-700';
    badgeText  = `${days}d left`;
  } else if (days === 0) {
    badgeClass = 'bg-red-100 text-red-700';
    badgeText  = 'Today!';
  } else {
    badgeClass = 'bg-red-100 text-red-700';
    badgeText  = `${Math.abs(days)}d overdue`;
  }

  const cellHighlight = days !== null && days <= 7
    ? 'bg-amber-50/60'
    : days !== null && days < 0
    ? 'bg-red-50/60'
    : '';

  return (
    <div className={cn('flex flex-col gap-0.5 px-1 py-0.5 rounded', cellHighlight)}>
      <span className="font-bold text-slate-800 text-sm">{formatted}</span>
      <span className={cn('text-[10px] font-semibold px-1.5 py-0.5 rounded-full inline-block w-fit', badgeClass)}>
        {badgeText}
      </span>
    </div>
  );
}

export default function Orders() {
  const queryClient = useQueryClient();
  const { data: me } = useGetMe();
  const canWrite = me?.role === 'admin' || me?.role === 'production';
  const [search, setSearch] = useState('');
  const { data: orders = [], isLoading } = useGetOrders({ search: search || undefined });
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const toggleExpand = (id: number) => setExpanded(prev => {
    const s = new Set(prev);
    s.has(id) ? s.delete(id) : s.add(id);
    return s;
  });

  const openForm = (order?: Order) => {
    setEditingOrder(order ?? null);
    setIsFormOpen(true);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input placeholder="Search orders or customer…" value={search}
            onChange={e => setSearch(e.target.value)} className="pl-9" />
        </div>
        <div className="flex items-center gap-2">
          <ExcelImportExport
            title="Orders"
            templateFilename="Orders"
            templateSheets={[ORDERS_SHEET, ORDER_ITEMS_SHEET]}
            canImport={canWrite}
            importHint="Include Orders sheet plus optional Order Items sheet linked by Order No. Bulk import does not auto-deduct spare-part stock."
            onExport={async () => {
              const res = await fetch('/api/orders', { credentials: 'include' });
              if (!res.ok) throw new Error('Failed to export orders');
              const all = await res.json();
              downloadWorkbook(`Orders-${todayStamp()}.xlsx`, [
                { name: ORDERS_SHEET.name, headers: ORDERS_SHEET.headers, rows: ORDERS_SHEET.toRows(all) },
                { name: ORDER_ITEMS_SHEET.name, headers: ORDER_ITEMS_SHEET.headers, rows: ORDER_ITEMS_SHEET.toRows(all) },
              ]);
              toast.success('Orders exported (2 sheets)');
            }}
            onImport={async (wb) => {
              const oSheet = findSheet(wb.sheets, ['Orders']) ?? wb.sheetNames[0];
              const iSheet = findSheet(wb.sheets, ['Order Items', 'Items']);
              const res = await postImport('/api/orders/import', {
                orders: oSheet ? mapSheetRows(wb.sheets[oSheet] ?? [], ORDERS_SHEET.aliases) : [],
                items: iSheet ? mapSheetRows(wb.sheets[iSheet] ?? [], ORDER_ITEMS_SHEET.aliases) : [],
              });
              queryClient.invalidateQueries({ queryKey: getGetOrdersQueryKey() });
              queryClient.invalidateQueries({ queryKey: ['to-order'] });
              queryClient.invalidateQueries({ queryKey: ['/api/dashboard'] });
              return res;
            }}
          />
          <Button onClick={() => openForm()}>
            <Plus className="w-4 h-4 mr-2" /> New Order
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8"></TableHead>
              <TableHead>Pri</TableHead>
              <TableHead>Order No</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Items</TableHead>
              <TableHead>Expected Delivery</TableHead>
              <TableHead>Advance</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={9} className="text-center py-10 text-muted-foreground">Loading orders…</TableCell></TableRow>
            ) : orders.length === 0 ? (
              <TableRow><TableCell colSpan={9} className="text-center py-10 text-muted-foreground">No orders found</TableCell></TableRow>
            ) : orders.map(order => (
              <React.Fragment key={order.id}>
                <TableRow className="cursor-pointer hover:bg-slate-50/80" onClick={() => toggleExpand(order.id)}>
                  <TableCell>
                    {expanded.has(order.id)
                      ? <ChevronDown className="w-4 h-4 text-muted-foreground" />
                      : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                  </TableCell>
                  <TableCell className="font-bold text-primary">{order.priority ?? '—'}</TableCell>
                  <TableCell className="font-semibold text-slate-800">{order.orderNo ?? '—'}</TableCell>
                  <TableCell className="font-medium">{order.customerName}</TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5 bg-indigo-50 text-indigo-700 text-xs font-semibold px-2 py-0.5 rounded-full">
                      {order.items.length} {order.items.length === 1 ? 'item' : 'items'}
                    </span>
                  </TableCell>
                  <TableCell>
                    <DeliveryDateCell dateStr={order.expectedDeliveryDate} />
                  </TableCell>
                  <TableCell>
                    <span className={cn("text-xs font-semibold px-2 py-0.5 rounded", order.advanceReceived === 'Yes' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700')}>
                      {order.advanceReceived === 'Yes' ? 'Received' : 'Pending'}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_BADGE[order.status] ?? 'outline'}>{order.status}</Badge>
                  </TableCell>
                  <TableCell className="text-right" onClick={e => e.stopPropagation()}>
                    <Button variant="ghost" size="icon" onClick={() => openForm(order)}>
                      <Edit2 className="w-4 h-4 text-slate-500" />
                    </Button>
                  </TableCell>
                </TableRow>

                {expanded.has(order.id) && (
                  <TableRow className="bg-slate-50/60">
                    <TableCell colSpan={9} className="py-0">
                      <div className="pl-6 pr-4 py-3">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="text-xs uppercase tracking-wide text-slate-500 border-b">
                              <th className="text-left py-1.5 font-semibold w-1/3">Product / Machine</th>
                              <th className="text-center py-1.5 font-semibold">Qty</th>
                              <th className="text-center py-1.5 font-semibold text-blue-600">Cut</th>
                              <th className="text-center py-1.5 font-semibold text-indigo-600">Fab</th>
                              <th className="text-center py-1.5 font-semibold text-purple-600">Paint</th>
                              <th className="text-center py-1.5 font-semibold text-pink-600">Asm</th>
                              <th className="text-center py-1.5 font-semibold text-emerald-600">Del</th>
                              <th className="text-left py-1.5 font-semibold text-slate-400">Remarks</th>
                            </tr>
                          </thead>
                          <tbody>
                            {order.items.map((item, idx) => (
                              <tr key={(item as any).id ?? idx} className="border-b border-slate-100 last:border-0">
                                <td className="py-2 font-medium text-slate-800">
                                  {item.product}
                                  {(item as any).machineId ? (
                                    <span className="ml-2 text-[10px] bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded font-semibold">BOM linked</span>
                                  ) : (
                                    <span className="ml-2 text-[10px] bg-amber-50 text-amber-600 border border-amber-200 px-1.5 py-0.5 rounded font-semibold" title="No machine linked — won't appear in To Order tab">No BOM</span>
                                  )}
                                </td>
                                <td className="py-2 text-center font-bold">{item.qty}</td>
                                <td className="py-2 text-center"><span className="w-7 h-6 inline-flex items-center justify-center rounded bg-blue-100 text-blue-700 text-xs font-bold">{item.cutting ?? 0}</span></td>
                                <td className="py-2 text-center"><span className="w-7 h-6 inline-flex items-center justify-center rounded bg-indigo-100 text-indigo-700 text-xs font-bold">{item.fabrication ?? 0}</span></td>
                                <td className="py-2 text-center"><span className="w-7 h-6 inline-flex items-center justify-center rounded bg-purple-100 text-purple-700 text-xs font-bold">{item.painting ?? 0}</span></td>
                                <td className="py-2 text-center"><span className="w-7 h-6 inline-flex items-center justify-center rounded bg-pink-100 text-pink-700 text-xs font-bold">{item.assembly ?? 0}</span></td>
                                <td className="py-2 text-center"><span className="w-7 h-6 inline-flex items-center justify-center rounded bg-emerald-100 text-emerald-700 text-xs font-bold">{item.delivery ?? 0}</span></td>
                                <td className="py-2 text-slate-500 text-xs">{item.remarks ?? '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </React.Fragment>
            ))}
          </TableBody>
        </Table>
      </Card>

      <OrderSlideOver open={isFormOpen} onClose={() => setIsFormOpen(false)} initialData={editingOrder} />
    </div>
  );
}

function MachineSelect({
  value,
  machineId,
  machines,
  onChange,
}: {
  value: string;
  machineId: number | null;
  machines: Machine[];
  onChange: (product: string, machineId: number | null) => void;
}) {
  const [mode, setMode] = useState<'machine' | 'text'>(machineId ? 'machine' : 'text');

  return (
    <div className="space-y-1.5">
      <div className="flex gap-2 items-center">
        <Label className="text-xs">Product / Machine *</Label>
        <div className="flex text-[10px] font-semibold rounded overflow-hidden border border-slate-200">
          <button
            type="button"
            onClick={() => { setMode('machine'); onChange('', null); }}
            className={cn('px-2 py-0.5 transition-colors', mode === 'machine' ? 'bg-primary text-white' : 'bg-white text-slate-500 hover:bg-slate-50')}
          >
            From Machines
          </button>
          <button
            type="button"
            onClick={() => { setMode('text'); onChange('', null); }}
            className={cn('px-2 py-0.5 transition-colors', mode === 'text' ? 'bg-primary text-white' : 'bg-white text-slate-500 hover:bg-slate-50')}
          >
            Free Text
          </button>
        </div>
      </div>

      {mode === 'machine' ? (
        <Select
          value={machineId != null ? String(machineId) : ''}
          onChange={e => {
            const id = Number(e.target.value);
            const m  = machines.find(m => m.id === id);
            onChange(m?.machineName ?? '', m ? id : null);
          }}
        >
          <option value="">— Select a machine —</option>
          {machines.map(m => (
            <option key={m.id} value={m.id}>
              {m.machineName}{m.machineType ? ` (${m.machineType})` : ''}
              {m.model ? ` · ${m.model}` : ''}
            </option>
          ))}
        </Select>
      ) : (
        <Input
          placeholder="e.g. AVND50, SND100…"
          required
          value={value}
          onChange={e => onChange(e.target.value, null)}
        />
      )}
    </div>
  );
}

function OrderSlideOver({ open, onClose, initialData }: { open: boolean; onClose: () => void; initialData: Order | null }) {
  const queryClient  = useQueryClient();
  const createMut    = useCreateOrder();
  const updateMut    = useUpdateOrder();
  const deleteMut    = useDeleteOrder();
  const { data: machines = [] } = useGetMachines();

  const toForm = (o: Order | null): OrderForm => ({
    priority: String(o?.priority ?? ''),
    orderNo: o?.orderNo ?? '',
    customerName: o?.customerName ?? '',
    expectedDeliveryDate: o?.expectedDeliveryDate ?? '',
    orderReceived: o?.orderReceived ?? 'No',
    advanceReceived: o?.advanceReceived ?? 'No',
    status: (o?.status as OrderInputStatus) ?? OrderInputStatus.Pending,
    remarks: o?.remarks ?? '',
    items: o?.items?.length
      ? o.items.map(i => ({
          id: i.id,
          product: i.product,
          machineId: (i as any).machineId ?? null,
          qty: i.qty,
          cutting: i.cutting ?? null,
          fabrication: i.fabrication ?? null,
          painting: i.painting ?? null,
          assembly: i.assembly ?? null,
          delivery: i.delivery ?? null,
          remarks: i.remarks ?? '',
        }))
      : [{ ...BLANK_ITEM }],
  });

  const { register, handleSubmit, reset, control, watch, setValue, getValues } = useForm<OrderForm>({
    defaultValues: toForm(initialData),
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });

  React.useEffect(() => { if (open) reset(toForm(initialData)); }, [open, initialData]);

  const watchedItems = watch('items');

  const onSubmit = (data: OrderForm) => {
    const payload = {
      priority: data.priority ? Number(data.priority) : null,
      orderNo: data.orderNo || null,
      customerName: data.customerName,
      expectedDeliveryDate: data.expectedDeliveryDate || null,
      orderReceived: data.orderReceived,
      advanceReceived: data.advanceReceived,
      status: data.status,
      remarks: data.remarks || null,
      items: data.items.map(it => ({
        id: it.id ?? null,
        product: it.product,
        machineId: it.machineId ?? null,
        qty: Number(it.qty),
        cutting:     it.cutting     != null && it.cutting     !== '' as any ? Number(it.cutting)     : null,
        fabrication: it.fabrication != null && it.fabrication !== '' as any ? Number(it.fabrication) : null,
        painting:    it.painting    != null && it.painting    !== '' as any ? Number(it.painting)    : null,
        assembly:    it.assembly    != null && it.assembly    !== '' as any ? Number(it.assembly)    : null,
        delivery:    it.delivery    != null && it.delivery    !== '' as any ? Number(it.delivery)    : null,
        remarks: it.remarks || null,
      })),
    };

    if (initialData) {
      updateMut.mutate({ id: initialData.id, data: payload as any }, {
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetOrdersQueryKey() }); onClose(); },
      });
    } else {
      createMut.mutate({ data: payload as any }, {
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetOrdersQueryKey() }); onClose(); },
      });
    }
  };

  const handleDelete = () => {
    if (!initialData || !window.confirm('Delete this order?')) return;
    deleteMut.mutate({ id: initialData.id }, {
      onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetOrdersQueryKey() }); onClose(); },
    });
  };

  const isBusy = createMut.isPending || updateMut.isPending || deleteMut.isPending;

  // Warn if transitioning to InProduction — will deduct stock
  const currentStatus = watch('status');
  const wasInProduction = initialData?.status === 'InProduction';
  const stockAlreadyDeducted = (initialData as any)?.stockDeducted === true;
  const showStockWarning = currentStatus === OrderInputStatus.InProduction && !wasInProduction && !stockAlreadyDeducted;

  return (
    <SlideOver open={open} onClose={onClose} title={initialData ? `Edit Order ${initialData.orderNo ?? ''}` : 'New Order'}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">

        {showStockWarning && (
          <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5 text-sm text-amber-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
            <span>Setting status to <strong>In Production</strong> will deduct spare-part stock based on each machine's BOM and auto-create dispatch entries.</span>
          </div>
        )}

        {/* Header fields */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Order No</Label>
            <Input placeholder="EST-000…" {...register('orderNo')} />
          </div>
          <div className="space-y-1.5">
            <Label>Priority</Label>
            <Input type="number" min="1" {...register('priority')} />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label>Customer Name *</Label>
            <Input required {...register('customerName')} />
          </div>
          <div className="space-y-1.5">
            <Label>Expected Delivery</Label>
            <Input type="date" {...register('expectedDeliveryDate')} />
          </div>
          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select {...register('status')}>
              {Object.values(OrderInputStatus).map(v => <option key={v} value={v}>{v}</option>)}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Order Received</Label>
            <Select {...register('orderReceived')}>
              <option value="Yes">Yes</option>
              <option value="No">No</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Advance Received</Label>
            <Select {...register('advanceReceived')}>
              <option value="Yes">Yes</option>
              <option value="No">No</option>
            </Select>
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label>Remarks</Label>
            <Input {...register('remarks')} />
          </div>
        </div>

        {/* Line items */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-slate-800">Products / Line Items</h3>
            <Button type="button" size="sm" variant="outline" onClick={() => append({ ...BLANK_ITEM })}>
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Item
            </Button>
          </div>

          <div className="space-y-3">
            {fields.map((field, idx) => {
              const currentItem = watchedItems[idx];
              return (
                <div key={field.id} className="border border-slate-200 rounded-lg p-3 bg-slate-50/50 relative">
                  <button type="button" onClick={() => fields.length > 1 && remove(idx)}
                    className="absolute top-2 right-2 text-slate-400 hover:text-red-500 disabled:opacity-30"
                    disabled={fields.length <= 1}>
                    <X className="w-3.5 h-3.5" />
                  </button>

                  <div className="grid grid-cols-4 gap-2 mb-2">
                    <div className="col-span-3">
                      <MachineSelect
                        value={currentItem?.product ?? ''}
                        machineId={currentItem?.machineId ?? null}
                        machines={machines}
                        onChange={(product, machineId) => {
                          setValue(`items.${idx}.product`, product);
                          setValue(`items.${idx}.machineId`, machineId);
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Qty *</Label>
                      <Input type="number" min="1" step="any" required {...register(`items.${idx}.qty`)} />
                    </div>
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    {(['cutting','fabrication','painting','assembly','delivery'] as const).map((stage, si) => (
                      <div key={stage} className="space-y-1">
                        <Label className={`text-xs font-semibold ${['text-blue-600','text-indigo-600','text-purple-600','text-pink-600','text-emerald-600'][si]}`}>
                          {['Cut','Fab','Paint','Asm','Del'][si]}
                        </Label>
                        <Input type="number" min="0" step="any" placeholder="0" {...register(`items.${idx}.${stage}`)} />
                      </div>
                    ))}
                  </div>

                  <div className="mt-2 space-y-1">
                    <Label className="text-xs text-slate-500">Item Remarks</Label>
                    <Input placeholder="Optional note…" {...register(`items.${idx}.remarks`)} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="pt-4 flex justify-between border-t">
          {initialData ? (
            <Button type="button" variant="destructive" onClick={handleDelete} disabled={isBusy}>
              <Trash2 className="w-4 h-4 mr-2" /> Delete Order
            </Button>
          ) : <div />}
          <div className="flex gap-3">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={isBusy}>
              {isBusy ? 'Saving…' : initialData ? 'Update Order' : 'Create Order'}
            </Button>
          </div>
        </div>
      </form>
    </SlideOver>
  );
}
