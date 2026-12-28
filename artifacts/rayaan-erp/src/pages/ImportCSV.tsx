import React, { useState, useRef, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useGetMe } from '@workspace/api-client-react';
import { useLocation } from 'wouter';
import { FileText, Upload, CheckCircle2, AlertTriangle, Download, ChevronLeft } from 'lucide-react';

type ImportLog = { id: number; importedAt: string; rows: number; newCount: number; updatedCount: number; note: string | null };
type PreviewRow = { partName: string; inStock: string; category?: string; unit?: string; alertAt?: string; supplier?: string; rate?: string; gstPercent?: string; remark?: string };

const REQUIRED = ['Part Name', 'Quantity'];
const OPTIONAL = ['Category', 'Unit', 'Low Stock Alert', 'Supplier', 'Rate (₹)', 'GST%', 'Remark'];

const SAMPLE_CSV = `Part Name,Quantity,Category,Unit,Low Stock Alert,Supplier,Rate (₹),GST%,Remark
VND-01 - ACRYLIC GLASS,10,VND,pcs,5,Chandi Open Market,12,0,Opening stock
VND-02 - CHARGER 12V 2AMP,10,VND,pcs,5,Chandi Open Market,120,0,Opening stock
BATTERY 12V,10,VND,pcs,5,Chandi Open Market,30,18,Opening stock
`;

function downloadSample() {
  const blob = new Blob([SAMPLE_CSV], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'spare-parts-sample.csv'; a.click();
  URL.revokeObjectURL(url);
}

function parseCsvPreview(text: string): PreviewRow[] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim());
  if (lines.length < 2) return [];
  const parseRow = (line: string) => {
    const cols: string[] = []; let cur = ''; let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (inQ && line[i+1] === '"') { cur += '"'; i++; } else inQ = !inQ; }
      else if (ch === ',' && !inQ) { cols.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    cols.push(cur.trim()); return cols;
  };
  const headers = parseRow(lines[0]).map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const alias: Record<string,string> = {
    partname:'partName',part:'partName',name:'partName',
    quantity:'inStock',qty:'inStock',stock:'inStock',openingstock:'inStock',
    category:'category',cat:'category',unit:'unit',
    lowstockalert:'alertAt',alertbelow:'alertAt',alert:'alertAt',
    supplier:'supplier',rateperunit:'rate',rate:'rate',
    gst:'gstPercent',gstpercent:'gstPercent',remark:'remark',remarks:'remark',
  };
  return lines.slice(1).map(line => {
    const vals = parseRow(line);
    const row: Record<string,string> = {};
    headers.forEach((h,i) => { const k = alias[h]; if (k) row[k] = (vals[i] ?? '').trim(); });
    return row as PreviewRow;
  }).filter(r => r.partName);
}

export default function ImportCSV() {
  const { data: me } = useGetMe();
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const canWrite = me?.role === 'admin' || me?.role === 'production';

  const [step, setStep] = useState<1|2|3>(1);
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<PreviewRow[]>([]);
  const [result, setResult] = useState<{ rows:number; newCount:number; updatedCount:number } | null>(null);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [logs, setLogs] = useState<ImportLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  // load history
  React.useEffect(() => {
    fetch('/api/spare-parts/import-history', { credentials: 'include' })
      .then(r => r.json()).then(setLogs).catch(() => setLogs([])).finally(() => setLogsLoading(false));
  }, []);

  const loadFile = (file: File) => {
    if (!file.name.endsWith('.csv') && file.type !== 'text/csv') { setError('Only .csv files are accepted.'); return; }
    const reader = new FileReader();
    reader.onload = e => {
      const text = e.target?.result as string;
      const rows = parseCsvPreview(text);
      if (rows.length === 0) { setError('No valid rows found. Check your CSV has "Part Name" and "Quantity" columns.'); return; }
      setCsvText(text); setFileName(file.name); setPreview(rows); setError(''); setStep(2);
    };
    reader.readAsText(file);
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); setIsDragging(false);
    const file = e.dataTransfer.files[0]; if (file) loadFile(file);
  }, []);

  const handleConfirm = async () => {
    setImporting(true); setError('');
    try {
      const res = await fetch('/api/spare-parts/import', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'text/plain' }, body: csvText,
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Import failed'); }
      const data = await res.json();
      setResult(data); setStep(3);
      qc.invalidateQueries({ queryKey: ['/api/spare-parts'] });
      // refresh logs
      fetch('/api/spare-parts/import-history', { credentials: 'include' })
        .then(r => r.json()).then(setLogs).catch(() => {});
    } catch (e: any) { setError(e.message); }
    finally { setImporting(false); }
  };

  const reset = () => { setStep(1); setCsvText(''); setFileName(''); setPreview([]); setResult(null); setError(''); };

  const stepCls = (s: number) => `text-sm font-medium px-1 pb-2 border-b-2 transition-colors ${step === s ? 'border-indigo-600 text-indigo-600' : step > s ? 'border-green-500 text-green-600' : 'border-transparent text-gray-400'}`;

  return (
    <div className="space-y-5 max-w-4xl">
      {/* back */}
      <button onClick={() => setLocation('/spare-parts')}
        className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-indigo-600 transition-colors">
        <ChevronLeft className="w-4 h-4" />Back to Spare Parts
      </button>

      {/* step bar */}
      <div className="flex gap-8 border-b border-gray-200 pb-0">
        <span className={stepCls(1)}>1 — Upload file</span>
        <span className={stepCls(2)}>2 — Preview</span>
        <span className={stepCls(3)}>3 — Confirm</span>
      </div>

      {/* step 1 — upload */}
      {step === 1 && (
        <div className="space-y-4">
          {/* info box */}
          <div className="bg-green-50 border border-green-200 rounded-lg p-4 text-sm space-y-1.5">
            <p className="font-semibold text-green-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              Required columns: <code className="bg-white border border-green-300 px-1.5 py-0.5 rounded text-xs font-mono">Part Name</code>
              <code className="bg-white border border-green-300 px-1.5 py-0.5 rounded text-xs font-mono">Quantity</code>
            </p>
            <p className="text-green-700">
              <span className="font-semibold">Optional columns</span> (column names are flexible — the importer auto-detects them):{' '}
              {OPTIONAL.map(o => <code key={o} className="bg-white border border-green-300 px-1.5 py-0.5 rounded text-xs font-mono mr-1">{o}</code>)}
            </p>
            <p className="text-green-700 text-xs">
              If a part name already exists, its stock will be <strong>increased</strong> by the imported quantity. Rate/GST/Low/Supplier will be updated only if provided.
            </p>
            <button onClick={downloadSample}
              className="mt-1 flex items-center gap-1.5 px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white text-xs font-semibold rounded-md transition-colors">
              <Download className="w-3.5 h-3.5" />Download sample CSV
            </button>
          </div>

          {/* drop zone */}
          <div
            onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
            onClick={() => fileRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-16 text-center cursor-pointer transition-colors ${isDragging ? 'border-indigo-500 bg-indigo-50' : 'border-indigo-200 bg-indigo-50/40 hover:bg-indigo-50'}`}
          >
            <FileText className="w-10 h-10 mx-auto mb-3 text-indigo-500" />
            <p className="text-indigo-600 font-semibold">Drop your CSV here or click to browse</p>
            <p className="text-indigo-400 text-sm mt-1">Accepted: .csv files only</p>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) loadFile(f); }} />
          </div>
          {error && <p className="text-red-600 text-sm flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" />{error}</p>}
        </div>
      )}

      {/* step 2 — preview */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-semibold text-gray-800">{fileName}</p>
              <p className="text-sm text-gray-500">{preview.length} row{preview.length !== 1 ? 's' : ''} ready to import</p>
            </div>
            <div className="flex gap-2">
              <button onClick={reset} className="px-4 py-1.5 border border-gray-300 text-gray-600 text-sm font-medium rounded-md hover:bg-gray-50">Back</button>
              <button onClick={handleConfirm} disabled={importing}
                className="px-5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-md disabled:opacity-60 transition-colors">
                {importing ? 'Importing…' : `Confirm import (${preview.length} rows)`}
              </button>
            </div>
          </div>
          {error && <p className="text-red-600 text-sm flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" />{error}</p>}
          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-gray-500 uppercase bg-gray-50 border-b border-gray-100">
                  {['Part Name','Qty','Category','Unit','Alert','Supplier','Rate','GST%'].map(h =>
                    <th key={h} className="px-4 py-2.5 text-left font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {preview.slice(0, 50).map((r, i) => (
                  <tr key={i} className="hover:bg-gray-50">
                    <td className="px-4 py-2 font-medium text-gray-800">{r.partName}</td>
                    <td className="px-4 py-2 font-bold text-gray-700">{r.inStock || '—'}</td>
                    <td className="px-4 py-2 text-gray-600">{r.category || '—'}</td>
                    <td className="px-4 py-2 text-gray-600">{r.unit || '—'}</td>
                    <td className="px-4 py-2 text-gray-600">{r.alertAt || '—'}</td>
                    <td className="px-4 py-2 text-gray-600">{r.supplier || '—'}</td>
                    <td className="px-4 py-2 text-gray-600">{r.rate ? `₹${r.rate}` : '—'}</td>
                    <td className="px-4 py-2 text-gray-600">{r.gstPercent !== undefined ? `${r.gstPercent}%` : '—'}</td>
                  </tr>
                ))}
                {preview.length > 50 && (
                  <tr><td colSpan={8} className="px-4 py-2 text-center text-gray-400 text-xs">…and {preview.length - 50} more rows</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* step 3 — success */}
      {step === 3 && result && (
        <div className="bg-white border border-gray-200 rounded-xl p-10 text-center space-y-4">
          <CheckCircle2 className="w-14 h-14 mx-auto text-green-500" />
          <h2 className="text-xl font-bold text-gray-800">Import complete!</h2>
          <div className="flex justify-center gap-8 text-sm">
            <div><p className="text-2xl font-bold text-indigo-600">{result.rows}</p><p className="text-gray-500">Total rows</p></div>
            <div><p className="text-2xl font-bold text-green-600">{result.newCount}</p><p className="text-gray-500">New parts added</p></div>
            <div><p className="text-2xl font-bold text-amber-600">{result.updatedCount}</p><p className="text-gray-500">Parts updated</p></div>
          </div>
          <div className="flex justify-center gap-3">
            <button onClick={reset} className="px-5 py-2 border border-gray-300 rounded-md text-sm font-medium hover:bg-gray-50">Import another</button>
            <button onClick={() => setLocation('/spare-parts')} className="px-5 py-2 bg-indigo-600 text-white rounded-md text-sm font-semibold hover:bg-indigo-700">View Spare Parts</button>
          </div>
        </div>
      )}

      {/* ── Import history ── */}
      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        <p className="px-5 py-3 font-semibold text-gray-800 text-sm border-b border-gray-200">Import history</p>
        {logsLoading ? (
          <p className="px-5 py-8 text-center text-gray-400 text-sm">Loading…</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-500 uppercase bg-gray-50 border-b border-gray-100">
                {['Date','Rows','Note'].map(h => <th key={h} className="px-5 py-2.5 text-left font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {logs.map(l => (
                <tr key={l.id} className="hover:bg-gray-50">
                  <td className="px-5 py-2.5 text-gray-700">{new Date(l.importedAt).toLocaleDateString('en-IN')}</td>
                  <td className="px-5 py-2.5 font-semibold text-gray-800">{l.rows}</td>
                  <td className="px-5 py-2.5 text-gray-600">{l.note ?? '—'}</td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr><td colSpan={3} className="px-5 py-10 text-center text-gray-400">No imports yet.</td></tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
