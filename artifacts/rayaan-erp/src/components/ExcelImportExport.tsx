import React, { useRef, useState } from 'react';
import { Download, Upload, FileSpreadsheet, X, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  downloadTemplate,
  parseWorkbookFile,
  type SheetDef,
} from '../lib/excelSheets';

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  warnings: string[];
}

export interface ParsedWorkbook {
  fileName: string;
  sheetNames: string[];
  sheets: Record<string, Record<string, unknown>[]>;
}

export async function postImport(url: string, payload: unknown): Promise<ImportResult> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Import failed (HTTP ${res.status})`);
  }
  return {
    created: Number(data.created ?? 0),
    updated: Number(data.updated ?? 0),
    skipped: Number(data.skipped ?? 0),
    warnings: Array.isArray(data.warnings) ? data.warnings : [],
  };
}

interface ExcelImportExportProps {
  /** Human label used in modal title, e.g. "Orders" */
  title: string;
  /** Filename prefix for template download, e.g. "Orders" */
  templateFilename: string;
  /** Sheet definitions for Download Template */
  templateSheets: SheetDef[];
  /** Called when Export button is clicked */
  onExport: () => Promise<void> | void;
  /** Called when user confirms importing the parsed workbook */
  onImport: (wb: ParsedWorkbook, extraOption?: string) => Promise<ImportResult>;
  /** Hide Import button (e.g., read-only role) */
  canImport?: boolean;
  /** Optional guidance shown inside the Import modal */
  importHint?: string;
  /** Optional mode selector inside Import modal (e.g. Spare Parts set vs add stock) */
  modeOptions?: { label: string; value: string; description?: string }[];
  defaultMode?: string;
  /** Label overrides */
  exportLabel?: string;
  importLabel?: string;
  /** Visual size */
  compact?: boolean;
}

export function ExcelImportExport({
  title,
  templateFilename,
  templateSheets,
  onExport,
  onImport,
  canImport = true,
  importHint,
  modeOptions,
  defaultMode,
  exportLabel = 'Export',
  importLabel = 'Import',
  compact = false,
}: ExcelImportExportProps) {
  const [exporting, setExporting] = useState(false);
  const [open, setOpen] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      await onExport();
    } catch (e) {
      toast.error('Export failed', {
        description: e instanceof Error ? e.message : 'Please try again.',
      });
    } finally {
      setExporting(false);
    }
  };

  const btnBase = compact
    ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap disabled:opacity-50'
    : 'inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-md border transition-colors whitespace-nowrap disabled:opacity-50';

  return (
    <>
      <div className="inline-flex items-center gap-2">
        {canImport && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className={`${btnBase} border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50`}
          >
            <Upload className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
            {importLabel}
          </button>
        )}
        <button
          type="button"
          onClick={handleExport}
          disabled={exporting}
          className={`${btnBase} border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50`}
        >
          {exporting ? (
            <Loader2 className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} animate-spin`} />
          ) : (
            <Download className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
          )}
          {exporting ? 'Exporting…' : exportLabel}
        </button>
      </div>

      {open && (
        <ImportModal
          title={title}
          templateFilename={templateFilename}
          templateSheets={templateSheets}
          importHint={importHint}
          modeOptions={modeOptions}
          defaultMode={defaultMode}
          onImport={onImport}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function ImportModal({
  title,
  templateFilename,
  templateSheets,
  importHint,
  modeOptions,
  defaultMode,
  onImport,
  onClose,
}: {
  title: string;
  templateFilename: string;
  templateSheets: SheetDef[];
  importHint?: string;
  modeOptions?: { label: string; value: string; description?: string }[];
  defaultMode?: string;
  onImport: (wb: ParsedWorkbook, extraOption?: string) => Promise<ImportResult>;
  onClose: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ParsedWorkbook | null>(null);
  const [activeSheet, setActiveSheet] = useState('');
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [mode, setMode] = useState(defaultMode ?? modeOptions?.[0]?.value ?? '');

  const loadFile = async (file: File) => {
    setError('');
    setResult(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls') && !lower.endsWith('.csv')) {
      setError('Please select an .xlsx, .xls, or .csv file.');
      return;
    }
    try {
      const wb = await parseWorkbookFile(file);
      const totalRows = wb.sheetNames.reduce((s, n) => s + (wb.sheets[n]?.length ?? 0), 0);
      if (totalRows === 0) {
        setError('This file has no data rows. Check your headers and try again.');
        return;
      }
      setParsed({ fileName: file.name, ...wb });
      setActiveSheet(wb.sheetNames[0] ?? '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to read spreadsheet.');
    }
  };

  const handleConfirm = async () => {
    if (!parsed) return;
    setImporting(true);
    setError('');
    try {
      const res = await onImport(parsed, mode || undefined);
      setResult(res);
      const summary = `${res.created} added, ${res.updated} updated${res.skipped ? `, ${res.skipped} skipped` : ''}`;
      if (res.skipped > 0) {
        toast.warning(`${title} import finished with notes`, { description: summary });
      } else {
        toast.success(`${title} imported`, { description: summary });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const previewRows = parsed && activeSheet ? parsed.sheets[activeSheet] ?? [] : [];
  const previewCols = previewRows.length > 0 ? Object.keys(previewRows[0]) : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-indigo-50 flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-base">Import {title}</h3>
              <p className="text-xs text-slate-500">Upload an Excel (.xlsx / .xls) or CSV file</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {/* Template & guidance */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 space-y-1 flex-1 min-w-[220px]">
              <p className="font-semibold text-slate-800">
                Sheets expected: {templateSheets.map(s => s.name).join(', ')}
              </p>
              {importHint && <p>{importHint}</p>}
            </div>
            <button
              type="button"
              onClick={() => downloadTemplate(`${templateFilename}-Template.xlsx`, templateSheets)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-md transition-colors shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download Template
            </button>
          </div>

          {/* Optional mode selector */}
          {modeOptions && modeOptions.length > 0 && !result && (
            <div className="flex flex-wrap gap-3">
              {modeOptions.map(opt => (
                <label
                  key={opt.value}
                  className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border text-xs cursor-pointer transition-colors flex-1 min-w-[200px] ${
                    mode === opt.value
                      ? 'border-indigo-400 bg-indigo-50 text-indigo-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="import-mode"
                    value={opt.value}
                    checked={mode === opt.value}
                    onChange={() => setMode(opt.value)}
                    className="mt-0.5 accent-indigo-600"
                  />
                  <div>
                    <p className="font-semibold">{opt.label}</p>
                    {opt.description && <p className="text-[11px] opacity-80 mt-0.5">{opt.description}</p>}
                  </div>
                </label>
              ))}
            </div>
          )}

          {/* Result state */}
          {result ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-6 text-center space-y-4">
              <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
              <h4 className="text-lg font-bold text-slate-900">Import complete</h4>
              <div className="flex justify-center gap-8 text-sm">
                <div>
                  <p className="text-2xl font-bold text-emerald-600">{result.created}</p>
                  <p className="text-slate-500">Added</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-indigo-600">{result.updated}</p>
                  <p className="text-slate-500">Updated</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-amber-600">{result.skipped}</p>
                  <p className="text-slate-500">Skipped / Notes</p>
                </div>
              </div>
              {result.warnings.length > 0 && (
                <div className="text-left bg-amber-50 border border-amber-200 rounded-lg p-3 max-h-40 overflow-y-auto">
                  <p className="text-xs font-semibold text-amber-800 mb-1">Notes / Warnings:</p>
                  <ul className="text-xs text-amber-700 list-disc pl-4 space-y-0.5">
                    {result.warnings.slice(0, 30).map((w, i) => <li key={i}>{w}</li>)}
                    {result.warnings.length > 30 && <li>…and {result.warnings.length - 30} more</li>}
                  </ul>
                </div>
              )}
            </div>
          ) : !parsed ? (
            /* Dropzone */
            <div
              onDragOver={e => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={e => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files[0];
                if (f) void loadFile(f);
              }}
              onClick={() => fileRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-12 text-center cursor-pointer transition-colors ${
                dragging
                  ? 'border-indigo-500 bg-indigo-50'
                  : 'border-indigo-200 bg-indigo-50/40 hover:bg-indigo-50'
              }`}
            >
              <Upload className="w-10 h-10 text-indigo-500 mx-auto mb-3" />
              <p className="font-semibold text-indigo-700">Drop your Excel or CSV file here, or click to browse</p>
              <p className="text-xs text-indigo-400 mt-1">Supports .xlsx, .xls, and .csv — including exported files & Dashboard backup workbook</p>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv,text/csv"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (f) void loadFile(f);
                  e.target.value = '';
                }}
              />
            </div>
          ) : (
            /* Preview */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-800">{parsed.fileName}</p>
                  <p className="text-xs text-slate-500">
                    {parsed.sheetNames.length} sheet{parsed.sheetNames.length !== 1 ? 's' : ''} detected
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setParsed(null); setActiveSheet(''); setError(''); }}
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  Choose another file
                </button>
              </div>

              {parsed.sheetNames.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {parsed.sheetNames.map(name => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setActiveSheet(name)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                        activeSheet === name
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {name} ({parsed.sheets[name]?.length ?? 0})
                    </button>
                  ))}
                </div>
              )}

              <div className="border border-slate-200 rounded-lg overflow-auto max-h-64">
                {previewRows.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-400">No rows in this sheet.</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                      <tr>
                        {previewCols.map(c => (
                          <th key={c} className="px-3 py-2 text-left font-semibold text-slate-600 whitespace-nowrap">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {previewRows.slice(0, 15).map((r, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          {previewCols.map(c => (
                            <td key={c} className="px-3 py-1.5 text-slate-700 whitespace-nowrap max-w-[200px] truncate">
                              {r[c] == null || r[c] === '' ? '—' : String(r[c])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              {previewRows.length > 15 && (
                <p className="text-[11px] text-slate-400 text-center">
                  Showing first 15 of {previewRows.length} rows in "{activeSheet}"
                </p>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg p-3">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-slate-200 bg-slate-50">
          {result ? (
            <>
              <button
                type="button"
                onClick={() => { setParsed(null); setResult(null); setError(''); }}
                className="px-4 py-2 text-sm font-medium border border-slate-300 rounded-md bg-white text-slate-700 hover:bg-slate-50"
              >
                Import another
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 text-sm font-semibold rounded-md bg-indigo-600 text-white hover:bg-indigo-700"
              >
                Done
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium border border-slate-300 rounded-md bg-white text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!parsed || importing}
                onClick={handleConfirm}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-md bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {importing && <Loader2 className="w-4 h-4 animate-spin" />}
                {importing ? 'Importing…' : `Confirm Import`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
