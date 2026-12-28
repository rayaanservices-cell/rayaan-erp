import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { useGetGstEntries, useCreateGstEntry, useUpdateGstEntry, useDeleteGstEntry, getGetGstEntriesQueryKey, GstEntry, GstEntryEntryType, GstEntryTransactionType } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Plus, Edit2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Input, Label, Select, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Badge, Card, formatINR, formatDate } from '../components/ui';
import { SlideOver } from '../components/SlideOver';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import { GST_SALES_SHEET, GST_PURCHASE_SHEET, findSheet, mapSheetRows } from '../lib/excelSheets';

// ─── helpers ─────────────────────────────────────────────────────────────────

async function fetchGstEntries(type: 'SALES' | 'PURCHASE'): Promise<GstEntry[]> {
  const res = await fetch(`/api/gst-entries?type=${type}`, { credentials: 'include' });
  if (!res.ok) throw new Error(`Failed to fetch ${type} entries`);
  return res.json();
}

type SheetRow = {
  'Date': string;
  'Invoice No': string;
  'Party': string;
  'Transaction Type': string;
  'GST Rate (%)': number;
  'Taxable Amount (₹)': number;
  'CGST (₹)': number;
  'SGST (₹)': number;
  'IGST (₹)': number;
  'Total GST (₹)': number;
  'Invoice Total (₹)': number;
  'Remarks': string;
};

function buildSheet(entries: GstEntry[]): XLSX.WorkSheet {
  const rows: SheetRow[] = entries.map(e => ({
    'Date':                formatDate(e.date) ?? '',
    'Invoice No':          e.invoiceNo,
    'Party':               e.customerVendor,
    'Transaction Type':    e.transactionType as string,
    'GST Rate (%)':        Number(e.gstRate ?? 0) || 0,
    'Taxable Amount (₹)':  Number(e.taxableAmount ?? 0) || 0,
    'CGST (₹)':            Number(e.cgst ?? 0) || 0,
    'SGST (₹)':            Number(e.sgst ?? 0) || 0,
    'IGST (₹)':            Number(e.igst ?? 0) || 0,
    'Total GST (₹)':       Number(e.totalGst ?? 0) || 0,
    'Invoice Total (₹)':   Number(e.invoiceTotal ?? 0) || 0,
    'Remarks':             e.remarks ?? '',
  }));

  // Totals row
  const sum = (key: keyof SheetRow): number =>
    rows.reduce((acc, r) => acc + (typeof r[key] === 'number' ? (r[key] as number) : 0), 0);

  rows.push({
    'Date':               'TOTAL',
    'Invoice No':         '',
    'Party':              '',
    'Transaction Type':   '',
    'GST Rate (%)':       0,
    'Taxable Amount (₹)': sum('Taxable Amount (₹)'),
    'CGST (₹)':           sum('CGST (₹)'),
    'SGST (₹)':           sum('SGST (₹)'),
    'IGST (₹)':           sum('IGST (₹)'),
    'Total GST (₹)':      sum('Total GST (₹)'),
    'Invoice Total (₹)':  sum('Invoice Total (₹)'),
    'Remarks':            '',
  });

  return XLSX.utils.json_to_sheet(rows);
}

async function downloadGstExcel() {
  const [sales, purchase] = await Promise.all([
    fetchGstEntries('SALES'),
    fetchGstEntries('PURCHASE'),
  ]);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildSheet(sales),    'GST Register (Sales)');
  XLSX.utils.book_append_sheet(wb, buildSheet(purchase), 'GST Register (Purchases)');

  const date = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `GST_Register_${date}.xlsx`);
  toast.success('GST Register exported (2 sheets)');
}

// ─── main component ───────────────────────────────────────────────────────────

export default function GstRegister() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'SALES' | 'PURCHASE'>('SALES');
  const { data: entries = [], isLoading } = useGetGstEntries({ type: tab });
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<GstEntry | null>(null);

  const handleOpenForm = (item?: GstEntry) => {
    setEditingItem(item || null);
    setIsFormOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div className="flex space-x-1 bg-slate-200/50 p-1 rounded-lg">
          <button
            onClick={() => setTab('SALES')}
            className={`px-4 py-2 rounded-md text-sm font-semibold transition-all ${tab === 'SALES' ? 'bg-white shadow text-primary' : 'text-slate-600 hover:text-slate-900'}`}
          >
            SALES (GSTR-1)
          </button>
          <button
            onClick={() => setTab('PURCHASE')}
            className={`px-4 py-2 rounded-md text-sm font-semibold transition-all ${tab === 'PURCHASE' ? 'bg-white shadow text-primary' : 'text-slate-600 hover:text-slate-900'}`}
          >
            PURCHASE (GSTR-2)
          </button>
        </div>

        <div className="flex items-center gap-2">
          <ExcelImportExport
            title="GST Register"
            templateFilename="GST-Register"
            templateSheets={[GST_SALES_SHEET, GST_PURCHASE_SHEET]}
            importHint={`Imports both Sales (GSTR-1) and Purchase (GSTR-2) sheets if present. Single-sheet files import into the active tab (${tab}).`}
            onExport={() => downloadGstExcel()}
            onImport={async (wb) => {
              const salesSheet = findSheet(wb.sheets, ['Sales', 'GSTR-1']);
              const purchSheet = findSheet(wb.sheets, ['Purchase', 'GSTR-2']);
              let combined: Record<string, unknown>[] = [];
              if (salesSheet || purchSheet) {
                if (salesSheet) {
                  combined.push(
                    ...mapSheetRows(wb.sheets[salesSheet] ?? [], GST_SALES_SHEET.aliases).map(r => ({ ...r, entryType: 'SALES' })),
                  );
                }
                if (purchSheet) {
                  combined.push(
                    ...mapSheetRows(wb.sheets[purchSheet] ?? [], GST_PURCHASE_SHEET.aliases).map(r => ({ ...r, entryType: 'PURCHASE' })),
                  );
                }
              } else {
                const first = wb.sheetNames[0];
                combined = mapSheetRows(wb.sheets[first] ?? [], GST_SALES_SHEET.aliases);
              }
              const res = await postImport('/api/gst-entries/import', { rows: combined, defaultEntryType: tab });
              queryClient.invalidateQueries({ queryKey: ['/api/gst-entries'] });
              queryClient.invalidateQueries({ queryKey: ['/api/dashboard'] });
              return res;
            }}
          />
          <Button onClick={() => handleOpenForm()}>
            <Plus className="w-4 h-4 mr-2" /> Add Entry
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Invoice No</TableHead>
              <TableHead>Party</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Taxable Amt</TableHead>
              <TableHead>CGST</TableHead>
              <TableHead>SGST</TableHead>
              <TableHead>IGST</TableHead>
              <TableHead>Total GST</TableHead>
              <TableHead className="text-right">Invoice Total</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={11} className="text-center py-8">Loading…</TableCell></TableRow>
            ) : entries.length === 0 ? (
              <TableRow><TableCell colSpan={11} className="text-center py-8 text-slate-400">No entries found.</TableCell></TableRow>
            ) : entries.map(item => (
              <TableRow key={item.id}>
                <TableCell>{formatDate(item.date)}</TableCell>
                <TableCell className="font-semibold">{item.invoiceNo}</TableCell>
                <TableCell>{item.customerVendor}</TableCell>
                <TableCell><Badge variant="outline">{item.transactionType}</Badge></TableCell>
                <TableCell>{formatINR(item.taxableAmount)}</TableCell>
                <TableCell className="text-slate-500">{formatINR(item.cgst || 0)}</TableCell>
                <TableCell className="text-slate-500">{formatINR(item.sgst || 0)}</TableCell>
                <TableCell className="text-slate-500">{formatINR(item.igst || 0)}</TableCell>
                <TableCell className="font-bold text-primary">{formatINR(item.totalGst || 0)}</TableCell>
                <TableCell className="text-right font-bold text-slate-800">{formatINR(item.invoiceTotal || 0)}</TableCell>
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

      <GstForm open={isFormOpen} onClose={() => setIsFormOpen(false)} initialData={editingItem} defaultType={tab} />
    </div>
  );
}

// ─── form component ───────────────────────────────────────────────────────────

function GstForm({ open, onClose, initialData, defaultType }: { open: boolean, onClose: () => void, initialData: GstEntry | null, defaultType: string }) {
  const queryClient = useQueryClient();
  const createMut = useCreateGstEntry();
  const updateMut = useUpdateGstEntry();
  const deleteMut = useDeleteGstEntry();

  const { register, handleSubmit, reset, watch } = useForm({
    defaultValues: initialData || { entryType: defaultType as GstEntryEntryType, date: new Date().toISOString().split('T')[0], invoiceNo: '', customerVendor: '', transactionType: 'Local' as GstEntryTransactionType, taxableAmount: 0, gstRate: 18 }
  });

  React.useEffect(() => {
    if (open) reset(initialData || { entryType: defaultType as GstEntryEntryType, date: new Date().toISOString().split('T')[0], invoiceNo: '', customerVendor: '', transactionType: 'Local' as GstEntryTransactionType, taxableAmount: 0, gstRate: 18 });
  }, [initialData, open, reset, defaultType]);

  const onSubmit = (data: any) => {
    const base = Number(data.taxableAmount);
    const rate = Number(data.gstRate);
    const tax = base * (rate / 100);

    let cgst = 0, sgst = 0, igst = 0;
    if (data.transactionType === 'Local') {
      cgst = tax / 2;
      sgst = tax / 2;
    } else {
      igst = tax;
    }

    const payload = {
      ...data,
      taxableAmount: base,
      gstRate: rate,
      cgst, sgst, igst,
      totalGst: tax,
      invoiceTotal: base + tax
    };

    if (initialData) {
      updateMut.mutate({ id: initialData.id, data: payload }, { onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetGstEntriesQueryKey() }); onClose(); } });
    } else {
      createMut.mutate({ data: payload }, { onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetGstEntriesQueryKey() }); onClose(); } });
    }
  };

  return (
    <SlideOver open={open} onClose={onClose} title={initialData ? "Edit GST Entry" : "New GST Entry"}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Entry Type</Label>
            <Select {...register('entryType', { required: true })}>
              {Object.values(GstEntryEntryType).map(v => <option key={v} value={v}>{v}</option>)}
            </Select>
          </div>
          <div className="space-y-2"><Label>Date</Label><Input type="date" {...register('date')} /></div>
        </div>
        <div className="space-y-2"><Label>Invoice No</Label><Input {...register('invoiceNo', { required: true })} /></div>
        <div className="space-y-2"><Label>Customer / Vendor</Label><Input {...register('customerVendor', { required: true })} /></div>

        <div className="grid grid-cols-2 gap-4 pt-4 border-t">
          <div className="space-y-2">
            <Label>Transaction Type</Label>
            <Select {...register('transactionType', { required: true })}>
              {Object.values(GstEntryTransactionType).map(v => <option key={v} value={v}>{v}</option>)}
            </Select>
          </div>
          <div className="space-y-2"><Label>GST Rate (%)</Label><Input type="number" {...register('gstRate', { required: true })} /></div>
        </div>

        <div className="space-y-2"><Label>Taxable Amount (₹)</Label><Input type="number" step="0.01" {...register('taxableAmount', { required: true })} /></div>
        <div className="space-y-2"><Label>Remarks</Label><Input {...register('remarks')} /></div>

        <div className="pt-6 flex justify-between">
          {initialData ? (
            <Button type="button" variant="destructive" onClick={() => { if (window.confirm('Delete this entry?')) deleteMut.mutate({ id: initialData.id }, { onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetGstEntriesQueryKey() }); onClose(); } }) }}>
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
