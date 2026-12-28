import React, { useState } from 'react';
import {
  useGetCustomerPayments, useCreateCustomerPayment, useUpdateCustomerPayment, useDeleteCustomerPayment, useGetMe,
  getGetCustomerPaymentsQueryKey, CustomerPayment, CustomerPaymentPaymentStatus,
  CustomerPaymentInputPaymentStatus,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { Plus, Edit2, Trash2, ChevronDown, ChevronRight, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  Button, Input, Label, Select, Table, TableHeader, TableBody, TableRow,
  TableHead, TableCell, Badge, Card, formatINR, formatDate, cn,
} from '../components/ui';
import { SlideOver } from '../components/SlideOver';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import {
  CUSTOMER_PAYMENTS_SHEET,
  INVOICE_ITEMS_SHEET,
  downloadWorkbook,
  findSheet,
  mapSheetRows,
  todayStamp,
} from '../lib/excelSheets';

type LineItem = { id?: number | null; item: string; qty: number; unitRate: number; gstRate: number };
type InvoiceForm = {
  invoiceNo: string; customerName: string; gstNumber: string; invoiceDate: string; dueDate: string;
  amtReceived: number; paymentStatus: CustomerPaymentInputPaymentStatus; remarks: string;
  items: LineItem[];
};

const BLANK_LINE: LineItem = { item: '', qty: 1, unitRate: 0, gstRate: 18 };

const STATUS_BADGE: Record<string, 'success' | 'warning' | 'destructive' | 'outline'> = {
  Paid: 'success', Partial: 'warning', Overdue: 'destructive', Pending: 'outline',
};

// Compute per-line and totals from form items
function computeLines(items: LineItem[]) {
  let subTotal = 0, gstTotal = 0;
  const lines = items.map(it => {
    const price = Number(it.qty || 0) * Number(it.unitRate || 0);
    const gstAmount = price * (Number(it.gstRate || 0) / 100);
    const total = price + gstAmount;
    subTotal += price;
    gstTotal += gstAmount;
    return { price, gstAmount, total };
  });
  return { lines, subTotal, gstTotal, totalAmount: subTotal + gstTotal };
}

export default function CustomerPayments() {
  const queryClient = useQueryClient();
  const { data: me } = useGetMe();
  const canWrite = me?.role === 'admin' || me?.role === 'accounts';
  const { data: payments = [], isLoading } = useGetCustomerPayments();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CustomerPayment | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const toggleExpand = (id: number) => setExpanded(prev => {
    const s = new Set(prev); s.has(id) ? s.delete(id) : s.add(id); return s;
  });

  const openForm = (item?: CustomerPayment) => { setEditingItem(item ?? null); setIsFormOpen(true); };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h2 className="text-xl font-bold tracking-tight">Customer Invoices & Receivables</h2>
        <div className="flex items-center gap-2">
          <ExcelImportExport
            title="Customer Payments"
            templateFilename="Customer-Payments"
            templateSheets={[CUSTOMER_PAYMENTS_SHEET, INVOICE_ITEMS_SHEET]}
            canImport={canWrite}
            importHint="Include Customer Payments sheet plus optional Invoice Items sheet linked by Invoice No. GST entries are auto-synced."
            onExport={() => {
              downloadWorkbook(`Customer-Payments-${todayStamp()}.xlsx`, [
                { name: CUSTOMER_PAYMENTS_SHEET.name, headers: CUSTOMER_PAYMENTS_SHEET.headers, rows: CUSTOMER_PAYMENTS_SHEET.toRows(payments) },
                { name: INVOICE_ITEMS_SHEET.name, headers: INVOICE_ITEMS_SHEET.headers, rows: INVOICE_ITEMS_SHEET.toRows(payments) },
              ]);
              toast.success('Customer Payments exported (2 sheets)');
            }}
            onImport={async (wb) => {
              const pSheet = findSheet(wb.sheets, ['Customer Payments', 'Invoices']) ?? wb.sheetNames[0];
              const iSheet = findSheet(wb.sheets, ['Invoice Items', 'Items']);
              const res = await postImport('/api/customer-payments/import', {
                invoices: pSheet ? mapSheetRows(wb.sheets[pSheet] ?? [], CUSTOMER_PAYMENTS_SHEET.aliases) : [],
                items: iSheet ? mapSheetRows(wb.sheets[iSheet] ?? [], INVOICE_ITEMS_SHEET.aliases) : [],
              });
              queryClient.invalidateQueries({ queryKey: getGetCustomerPaymentsQueryKey() });
              queryClient.invalidateQueries({ queryKey: ['/api/gst-entries'] });
              queryClient.invalidateQueries({ queryKey: ['/api/dashboard'] });
              return res;
            }}
          />
          <Button onClick={() => openForm()}><Plus className="w-4 h-4 mr-2" /> New Invoice</Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8"></TableHead>
              <TableHead>Invoice No</TableHead>
              <TableHead>Customer / GST No</TableHead>
              <TableHead>Items</TableHead>
              <TableHead className="text-right">Sub Total</TableHead>
              <TableHead className="text-right">GST</TableHead>
              <TableHead className="text-right font-bold">Total</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">Balance Due</TableHead>
              <TableHead>Due Date</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={12} className="text-center py-10 text-muted-foreground">Loading…</TableCell></TableRow>
            ) : payments.length === 0 ? (
              <TableRow><TableCell colSpan={12} className="text-center py-10 text-muted-foreground">No invoices yet</TableCell></TableRow>
            ) : payments.map(inv => (
              <React.Fragment key={inv.id}>
                <TableRow className={cn("cursor-pointer hover:bg-slate-50/80", inv.balanceDue > 0 && "bg-rose-50/20")}>
                  <TableCell onClick={() => toggleExpand(inv.id)}>
                    {expanded.has(inv.id) ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                  </TableCell>
                  <TableCell className="font-semibold" onClick={() => toggleExpand(inv.id)}>{inv.invoiceNo}</TableCell>
                  <TableCell onClick={() => toggleExpand(inv.id)}>
                    <div className="leading-tight">
                      <span>{inv.customerName}</span>
                      {inv.gstNumber && (
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">GST: {inv.gstNumber}</div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell onClick={() => toggleExpand(inv.id)}>
                    <span className="inline-flex items-center gap-1 bg-violet-50 text-violet-700 text-xs font-semibold px-2 py-0.5 rounded-full">
                      {inv.items.length} {inv.items.length === 1 ? 'item' : 'items'}
                    </span>
                  </TableCell>
                  <TableCell className="text-right text-slate-600" onClick={() => toggleExpand(inv.id)}>{formatINR(inv.subTotal)}</TableCell>
                  <TableCell className="text-right text-amber-600" onClick={() => toggleExpand(inv.id)}>{formatINR(inv.gstTotal)}</TableCell>
                  <TableCell className="text-right font-bold text-slate-800" onClick={() => toggleExpand(inv.id)}>{formatINR(inv.totalAmount)}</TableCell>
                  <TableCell className="text-right text-emerald-600 font-medium" onClick={() => toggleExpand(inv.id)}>{formatINR(inv.amtReceived)}</TableCell>
                  <TableCell className={cn("text-right font-bold", inv.balanceDue > 0 ? 'text-rose-600' : 'text-emerald-600')} onClick={() => toggleExpand(inv.id)}>
                    {formatINR(inv.balanceDue)}
                  </TableCell>
                  <TableCell onClick={() => toggleExpand(inv.id)}>{formatDate(inv.dueDate)}</TableCell>
                  <TableCell onClick={() => toggleExpand(inv.id)}>
                    <Badge variant={STATUS_BADGE[inv.paymentStatus] ?? 'outline'}>{inv.paymentStatus}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" onClick={() => openForm(inv)}>
                      <Edit2 className="w-4 h-4 text-slate-500" />
                    </Button>
                  </TableCell>
                </TableRow>

                {expanded.has(inv.id) && (
                  <TableRow className="bg-slate-50/60">
                    <TableCell colSpan={12} className="py-0">
                      <div className="pl-6 pr-4 py-3">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="text-xs uppercase tracking-wide text-slate-500 border-b">
                              <th className="text-left py-1.5 font-semibold">Product / Item</th>
                              <th className="text-right py-1.5 font-semibold">Qty</th>
                              <th className="text-right py-1.5 font-semibold">Rate</th>
                              <th className="text-right py-1.5 font-semibold">Price</th>
                              <th className="text-right py-1.5 font-semibold">GST %</th>
                              <th className="text-right py-1.5 font-semibold">GST Amt</th>
                              <th className="text-right py-1.5 font-semibold font-bold">Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {inv.items.map((li, idx) => (
                              <tr key={li.id ?? idx} className="border-b border-slate-100 last:border-0">
                                <td className="py-2 font-medium text-slate-800">{li.item}</td>
                                <td className="py-2 text-right">{li.qty}</td>
                                <td className="py-2 text-right">{formatINR(li.unitRate)}</td>
                                <td className="py-2 text-right">{formatINR(li.price)}</td>
                                <td className="py-2 text-right text-amber-600">{li.gstRate}%</td>
                                <td className="py-2 text-right text-amber-600">{formatINR(li.gstAmount)}</td>
                                <td className="py-2 text-right font-bold text-slate-800">{formatINR(li.total)}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="border-t-2 border-slate-300 bg-slate-100/50">
                              <td colSpan={3} className="py-2 text-right font-semibold text-slate-600 pr-4">Sub Total:</td>
                              <td className="py-2 text-right font-semibold">{formatINR(inv.subTotal)}</td>
                              <td className="py-2 text-right font-semibold text-slate-600">GST:</td>
                              <td className="py-2 text-right font-semibold text-amber-600">{formatINR(inv.gstTotal)}</td>
                              <td className="py-2 text-right font-bold text-primary text-base">{formatINR(inv.totalAmount)}</td>
                            </tr>
                          </tfoot>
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

      <InvoiceSlideOver open={isFormOpen} onClose={() => setIsFormOpen(false)} initialData={editingItem} />
    </div>
  );
}

function InvoiceSlideOver({ open, onClose, initialData }: { open: boolean; onClose: () => void; initialData: CustomerPayment | null }) {
  const queryClient = useQueryClient();
  const createMut = useCreateCustomerPayment();
  const updateMut = useUpdateCustomerPayment();
  const deleteMut = useDeleteCustomerPayment();

  const toForm = (d: CustomerPayment | null): InvoiceForm => ({
    invoiceNo: d?.invoiceNo ?? '',
    customerName: d?.customerName ?? '',
    gstNumber: d?.gstNumber ?? '',
    invoiceDate: d?.invoiceDate ?? '',
    dueDate: d?.dueDate ?? '',
    amtReceived: d?.amtReceived ?? 0,
    paymentStatus: (d?.paymentStatus as CustomerPaymentInputPaymentStatus) ?? CustomerPaymentInputPaymentStatus.Pending,
    remarks: d?.remarks ?? '',
    items: d?.items?.length
      ? d.items.map(i => ({ id: i.id, item: i.item, qty: i.qty, unitRate: i.unitRate, gstRate: i.gstRate }))
      : [{ ...BLANK_LINE }],
  });

  const { register, handleSubmit, reset, control } = useForm<InvoiceForm>({ defaultValues: toForm(initialData) });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const watchedItems = useWatch({ control, name: 'items' });
  const watchedReceived = useWatch({ control, name: 'amtReceived' });

  React.useEffect(() => { if (open) reset(toForm(initialData)); }, [open, initialData]);

  const { lines, subTotal, gstTotal, totalAmount } = computeLines(watchedItems ?? []);
  const recv = Number(watchedReceived || 0);
  const balanceDue = totalAmount - recv;
  const derivedStatus = balanceDue <= 0 && totalAmount > 0 ? 'Paid' : recv > 0 ? 'Partial' : 'Pending';

  const onSubmit = (data: InvoiceForm) => {
    const payload = {
      invoiceNo: data.invoiceNo,
      customerName: data.customerName,
      gstNumber: data.gstNumber || null,
      invoiceDate: data.invoiceDate || null,
      dueDate: data.dueDate || null,
      amtReceived: recv,
      paymentStatus: (data.paymentStatus || derivedStatus) as CustomerPaymentInputPaymentStatus,
      remarks: data.remarks || null,
      items: data.items.map(it => ({
        id: it.id ?? null,
        item: it.item,
        qty: Number(it.qty),
        unitRate: Number(it.unitRate),
        gstRate: Number(it.gstRate),
      })),
    };

    if (initialData) {
      updateMut.mutate({ id: initialData.id, data: payload }, {
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetCustomerPaymentsQueryKey() }); onClose(); },
      });
    } else {
      createMut.mutate({ data: payload }, {
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetCustomerPaymentsQueryKey() }); onClose(); },
      });
    }
  };

  const handleDelete = () => {
    if (!initialData || !window.confirm('Delete this invoice?')) return;
    deleteMut.mutate({ id: initialData.id }, {
      onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetCustomerPaymentsQueryKey() }); onClose(); },
    });
  };

  const isBusy = createMut.isPending || updateMut.isPending || deleteMut.isPending;

  return (
    <SlideOver open={open} onClose={onClose} title={initialData ? `Edit Invoice ${initialData.invoiceNo}` : 'New Invoice'} wide>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        {/* Invoice header */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Invoice No *</Label>
            <Input required placeholder="INV-2026-001" {...register('invoiceNo')} />
          </div>
          <div className="space-y-1.5">
            <Label>Customer Name *</Label>
            <Input required placeholder="Customer…" {...register('customerName')} />
          </div>
          <div className="space-y-1.5">
            <Label>Customer GST No</Label>
            <Input placeholder="e.g. 27AABCU9603R1ZX" className="font-mono text-sm" {...register('gstNumber')} />
          </div>
          <div className="space-y-1.5">
            <Label>Invoice Date</Label>
            <Input type="date" {...register('invoiceDate')} />
          </div>
          <div className="space-y-1.5">
            <Label>Due Date</Label>
            <Input type="date" {...register('dueDate')} />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label>Remarks</Label>
            <Input placeholder="Notes…" {...register('remarks')} />
          </div>
        </div>

        {/* Line items */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-slate-800">Line Items</h3>
            <Button type="button" size="sm" variant="outline" onClick={() => append({ ...BLANK_LINE })}>
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Item
            </Button>
          </div>

          {/* Header row */}
          <div className="grid grid-cols-12 gap-1.5 px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <div className="col-span-4">Product / Item</div>
            <div className="col-span-1 text-right">Qty</div>
            <div className="col-span-2 text-right">Rate (₹)</div>
            <div className="col-span-1 text-right">GST %</div>
            <div className="col-span-2 text-right text-amber-600">GST Amt</div>
            <div className="col-span-1 text-right font-bold text-slate-700">Total</div>
            <div className="col-span-1"></div>
          </div>

          <div className="space-y-2">
            {fields.map((field, idx) => {
              const line = lines[idx] ?? { price: 0, gstAmount: 0, total: 0 };
              return (
                <div key={field.id} className="grid grid-cols-12 gap-1.5 items-center bg-slate-50 rounded-lg px-3 py-2.5 border border-slate-200">
                  <div className="col-span-4">
                    <Input placeholder="AVND50, SND100…" required {...register(`items.${idx}.item`)} />
                  </div>
                  <div className="col-span-1">
                    <Input type="number" min="1" step="any" required {...register(`items.${idx}.qty`)} />
                  </div>
                  <div className="col-span-2">
                    <Input type="number" min="0" step="any" required {...register(`items.${idx}.unitRate`)} />
                  </div>
                  <div className="col-span-1">
                    <Input type="number" min="0" max="100" step="any" {...register(`items.${idx}.gstRate`)} />
                  </div>
                  <div className="col-span-2 text-right text-sm text-amber-600 font-medium pr-1">
                    {formatINR(line.gstAmount)}
                  </div>
                  <div className="col-span-1 text-right text-sm font-bold text-slate-800 pr-1">
                    {formatINR(line.total)}
                  </div>
                  <div className="col-span-1 text-right">
                    <button type="button" onClick={() => fields.length > 1 && remove(idx)}
                      className="text-slate-400 hover:text-rose-500 disabled:opacity-30 p-1"
                      disabled={fields.length <= 1}>
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Totals panel */}
          <div className="mt-4 rounded-xl bg-gradient-to-br from-slate-800 to-slate-900 text-white p-4 space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-slate-400">Sub Total</span>
              <span className="font-semibold">{formatINR(subTotal)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-amber-400">GST Total</span>
              <span className="font-semibold text-amber-300">{formatINR(gstTotal)}</span>
            </div>
            <div className="flex justify-between text-base border-t border-white/20 pt-2 mt-1">
              <span className="font-bold text-white">Invoice Total</span>
              <span className="font-bold text-lg text-primary-foreground">{formatINR(totalAmount)}</span>
            </div>
          </div>
        </div>

        {/* Payment section */}
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
          <h3 className="font-semibold text-emerald-800 text-sm">Payment Received</h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Amount Received (₹)</Label>
              <Input type="number" min="0" step="any" {...register('amtReceived')} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Payment Status</Label>
              <Select {...register('paymentStatus')}>
                {Object.values(CustomerPaymentInputPaymentStatus).map(v => <option key={v} value={v}>{v}</option>)}
              </Select>
            </div>
          </div>
          <div className="flex justify-between text-sm pt-1">
            <span className="text-slate-600 font-medium">Balance Due</span>
            <span className={cn("font-bold text-base", balanceDue > 0 ? 'text-rose-600' : 'text-emerald-600')}>
              {formatINR(Math.max(0, balanceDue))}
            </span>
          </div>
          {totalAmount > 0 && (
            <div className="text-xs text-slate-500">
              Auto-status: <strong className="text-slate-700">{derivedStatus}</strong>
            </div>
          )}
        </div>

        <div className="pt-4 flex justify-between border-t">
          {initialData ? (
            <Button type="button" variant="destructive" onClick={handleDelete} disabled={isBusy}>
              <Trash2 className="w-4 h-4 mr-2" /> Delete
            </Button>
          ) : <div />}
          <div className="flex gap-3">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={isBusy}>
              {isBusy ? 'Saving…' : initialData ? 'Update Invoice' : 'Create Invoice'}
            </Button>
          </div>
        </div>
      </form>
    </SlideOver>
  );
}
