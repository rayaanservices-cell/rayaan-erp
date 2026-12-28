import React, { useState } from 'react';
import {
  useGetVendorLedger, useCreateVendorLedgerEntry, useUpdateVendorLedgerEntry,
  useDeleteVendorLedgerEntry, getGetVendorLedgerQueryKey, VendorLedgerEntry,
  VendorLedgerEntryPaymentStatus,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Plus, Edit2, Trash2, Info } from 'lucide-react';
import { toast } from 'sonner';
import {
  Button, Input, Label, Select, Table, TableHeader, TableBody, TableRow,
  TableHead, TableCell, Badge, Card, formatINR, formatDate,
} from '../components/ui';
import { SlideOver } from '../components/SlideOver';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import { VENDOR_LEDGER_SHEET, downloadWorkbook, findSheet, mapSheetRows, todayStamp } from '../lib/excelSheets';

type VendorEntry = VendorLedgerEntry & {
  gstRate?: number | null;
  gstAmount?: number | null;
  transactionType?: string | null;
};

export default function VendorLedger() {
  const queryClient = useQueryClient();
  const { data: entries = [], isLoading } = useGetVendorLedger();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<VendorEntry | null>(null);

  const handleOpenForm = (item?: VendorEntry) => {
    setEditingItem(item || null);
    setIsFormOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Vendor Ledger / Payables</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Bills with a GST rate are auto-synced to the Purchase (GSTR-2) register</p>
        </div>
        <div className="flex items-center gap-2">
          <ExcelImportExport
            title="Vendor Ledger"
            templateFilename="Vendor-Ledger"
            templateSheets={[VENDOR_LEDGER_SHEET]}
            importHint="Matches existing bills by Vendor + Bill No. Bills with GST % > 0 are auto-synced to GSTR-2."
            onExport={() => {
              downloadWorkbook(`Vendor-Ledger-${todayStamp()}.xlsx`, [
                { name: VENDOR_LEDGER_SHEET.name, headers: VENDOR_LEDGER_SHEET.headers, rows: VENDOR_LEDGER_SHEET.toRows(entries) },
              ]);
              toast.success('Vendor Ledger exported');
            }}
            onImport={async (wb) => {
              const name = findSheet(wb.sheets, ['Vendor Ledger', 'Vendors']) ?? wb.sheetNames[0];
              const rows = mapSheetRows(wb.sheets[name] ?? [], VENDOR_LEDGER_SHEET.aliases);
              const res = await postImport('/api/vendor-ledger/import', { rows });
              queryClient.invalidateQueries({ queryKey: getGetVendorLedgerQueryKey() });
              queryClient.invalidateQueries({ queryKey: ['/api/gst-entries'] });
              queryClient.invalidateQueries({ queryKey: ['/api/dashboard'] });
              return res;
            }}
          />
          <Button onClick={() => handleOpenForm()}>
            <Plus className="w-4 h-4 mr-2" /> Record Bill
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Vendor / GST No</TableHead>
              <TableHead>Bill No</TableHead>
              <TableHead>Item</TableHead>
              <TableHead>Bill Amt</TableHead>
              <TableHead>GST</TableHead>
              <TableHead>Amt Paid</TableHead>
              <TableHead>Balance</TableHead>
              <TableHead>Due Date</TableHead>
              <TableHead>Overdue</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={12} className="text-center py-8">Loading...</TableCell>
              </TableRow>
            ) : entries.map(item => {
              const entry = item as VendorEntry;
              return (
                <TableRow key={entry.id} className={entry.balanceDue > 0 ? 'bg-amber-50/30' : ''}>
                  <TableCell>{formatDate(entry.date)}</TableCell>
                  <TableCell className="font-semibold">
                    <div className="leading-tight">
                      <span>{entry.vendorName}</span>
                      {entry.gstNumber && (
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">GST: {entry.gstNumber}</div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>{entry.billNo}</TableCell>
                  <TableCell>{entry.itemPurchased}</TableCell>
                  <TableCell>{formatINR(entry.billAmt)}</TableCell>
                  <TableCell>
                    {entry.gstRate != null && entry.gstRate > 0 ? (
                      <span className="text-xs bg-purple-50 text-purple-700 font-semibold px-1.5 py-0.5 rounded">
                        {entry.gstRate}% · {formatINR(entry.gstAmount ?? 0)}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-emerald-600 font-medium">{formatINR(entry.amtPaid)}</TableCell>
                  <TableCell className={`font-bold ${entry.balanceDue > 0 ? 'text-amber-600' : 'text-slate-600'}`}>
                    {formatINR(entry.balanceDue)}
                  </TableCell>
                  <TableCell>{formatDate(entry.dueDate)}</TableCell>
                  <TableCell>
                    {(entry.daysOverdue ?? 0) > 0 && entry.balanceDue > 0 ? (
                      <span className="text-rose-600 font-bold">{entry.daysOverdue} days</span>
                    ) : '—'}
                  </TableCell>
                  <TableCell>
                    <Badge variant={
                      entry.paymentStatus === 'Paid'    ? 'success' :
                      entry.paymentStatus === 'Partial' ? 'warning' :
                      entry.paymentStatus === 'Overdue' ? 'destructive' : 'outline'
                    }>
                      {entry.paymentStatus}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" onClick={() => handleOpenForm(entry)}>
                      <Edit2 className="w-4 h-4 text-slate-500" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
            {!isLoading && entries.length === 0 && (
              <TableRow>
                <TableCell colSpan={12} className="text-center py-8 text-muted-foreground">
                  No records found
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      <VendorForm open={isFormOpen} onClose={() => setIsFormOpen(false)} initialData={editingItem} />
    </div>
  );
}

function VendorForm({ open, onClose, initialData }: {
  open: boolean;
  onClose: () => void;
  initialData: VendorEntry | null;
}) {
  const queryClient = useQueryClient();
  const createMut   = useCreateVendorLedgerEntry();
  const updateMut   = useUpdateVendorLedgerEntry();
  const deleteMut   = useDeleteVendorLedgerEntry();

  const defaults = {
    date: new Date().toISOString().split('T')[0],
    vendorName: '', gstNumber: '', billNo: '', itemPurchased: '',
    billAmt: 0, amtPaid: 0,
    paymentStatus: 'Pending',
    dueDate: '',
    gstRate: '',
    transactionType: 'Local',
  };

  const toFormValues = (entry: VendorEntry | null) => {
    if (!entry) return defaults;
    return {
      date:            entry.date ?? '',
      vendorName:      entry.vendorName,
      gstNumber:       entry.gstNumber ?? '',
      billNo:          entry.billNo ?? '',
      itemPurchased:   entry.itemPurchased ?? '',
      billAmt:         entry.billAmt,
      amtPaid:         entry.amtPaid,
      paymentStatus:   entry.paymentStatus,
      dueDate:         entry.dueDate ?? '',
      gstRate:         entry.gstRate != null ? String(entry.gstRate) : '',
      transactionType: (entry as any).transactionType ?? 'Local',
    };
  };

  const { register, handleSubmit, reset, watch } = useForm({
    defaultValues: toFormValues(initialData),
  });

  React.useEffect(() => {
    if (open) reset(toFormValues(initialData));
  }, [initialData, open, reset]);

  const billAmt = watch('billAmt');
  const gstRate = watch('gstRate');
  const gstRateN = Number(gstRate);
  const billAmtN = Number(billAmt);

  // Preview GST amount (inclusive: GST is part of bill amount)
  const gstAmtPreview = gstRateN > 0 && billAmtN > 0
    ? billAmtN - billAmtN / (1 + gstRateN / 100)
    : null;
  const taxablePreview = gstAmtPreview != null ? billAmtN - gstAmtPreview : null;

  const onSubmit = (data: any) => {
    const balanceDue = Number(data.billAmt) - Number(data.amtPaid);
    const payload = {
      ...data,
      gstNumber:       data.gstNumber || null,
      billAmt:         Number(data.billAmt),
      amtPaid:         Number(data.amtPaid),
      balanceDue,
      gstRate:         data.gstRate ? Number(data.gstRate) : null,
      transactionType: data.transactionType || 'Local',
    };

    if (initialData) {
      updateMut.mutate({ id: initialData.id, data: payload }, {
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetVendorLedgerQueryKey() }); onClose(); },
      });
    } else {
      createMut.mutate({ data: payload }, {
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetVendorLedgerQueryKey() }); onClose(); },
      });
    }
  };

  const handleDelete = () => {
    if (!initialData || !window.confirm('Delete this bill?')) return;
    deleteMut.mutate({ id: initialData.id }, {
      onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetVendorLedgerQueryKey() }); onClose(); },
    });
  };

  return (
    <SlideOver open={open} onClose={onClose} title={initialData ? 'Edit Bill' : 'Record Bill'}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2"><Label>Date</Label><Input type="date" {...register('date')} /></div>
          <div className="space-y-2"><Label>Due Date</Label><Input type="date" {...register('dueDate')} /></div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Vendor Name</Label>
            <Input {...register('vendorName', { required: true })} />
          </div>
          <div className="space-y-2">
            <Label>Vendor GST No</Label>
            <Input placeholder="e.g. 27AABCU9603R1ZX" className="font-mono text-sm" {...register('gstNumber')} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2"><Label>Bill No</Label><Input {...register('billNo')} /></div>
          <div className="space-y-2"><Label>Item Purchased</Label><Input {...register('itemPurchased')} /></div>
        </div>

        <div className="grid grid-cols-2 gap-4 pt-4 border-t">
          <div className="space-y-2">
            <Label>Bill Amount (₹) <span className="text-xs text-muted-foreground font-normal">GST-inclusive</span></Label>
            <Input type="number" step="0.01" {...register('billAmt', { required: true })} />
          </div>
          <div className="space-y-2">
            <Label>Amt Paid (₹)</Label>
            <Input type="number" step="0.01" {...register('amtPaid')} />
          </div>
        </div>

        {/* GST section */}
        <div className="rounded-lg border border-purple-100 bg-purple-50/40 p-3 space-y-3">
          <div className="flex items-center gap-2">
            <p className="text-xs font-semibold text-purple-800">GST (auto-syncs to Purchase / GSTR-2)</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">GST Rate (%)</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="e.g. 18"
                {...register('gstRate')}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Transaction Type</Label>
              <Select {...register('transactionType')}>
                <option value="Local">Local (CGST + SGST)</option>
                <option value="Interstate">Interstate (IGST)</option>
              </Select>
            </div>
          </div>
          {gstAmtPreview != null && (
            <div className="flex gap-4 text-xs text-purple-700 bg-purple-100/60 rounded px-2 py-1.5">
              <span>Taxable: <strong>₹{taxablePreview!.toFixed(2)}</strong></span>
              <span>GST: <strong>₹{gstAmtPreview.toFixed(2)}</strong></span>
            </div>
          )}
          {!gstRate && (
            <p className="text-[11px] text-purple-500">Leave blank if this bill has no GST component.</p>
          )}
        </div>

        <div className="space-y-2">
          <Label>Status Override</Label>
          <Select {...register('paymentStatus')}>
            {Object.values(VendorLedgerEntryPaymentStatus).map(v => (
              <option key={v} value={v}>{v}</option>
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
