import React from 'react';
import { useGetStockActivity } from '@workspace/api-client-react';
import { Badge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui';
import { TrendingUp, TrendingDown, SlidersHorizontal, Activity } from 'lucide-react';

type StockActivity = {
  id: number; actionType: string; partId?: number | null;
  partName: string; quantity: number; previousStock: number;
  newStock: number; performedBy?: string | null; remarks?: string | null; createdAt: string;
};

function actionBadge(type: string) {
  if (type === 'StockIn') return <Badge variant="success" className="gap-1 text-xs"><TrendingUp className="w-3 h-3" />Stock In</Badge>;
  if (type === 'StockOut') return <Badge variant="destructive" className="gap-1 text-xs"><TrendingDown className="w-3 h-3" />Stock Out</Badge>;
  return <Badge variant="info" className="gap-1 text-xs"><SlidersHorizontal className="w-3 h-3" />{type}</Badge>;
}

function formatTs(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
}

export default function StockActivity() {
  const { data: logs = [], isLoading } = useGetStockActivity();

  if (isLoading) return <div className="flex items-center justify-center h-full">Loading...</div>;

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl shadow-sm border border-slate-100">
        <div className="flex items-center gap-3 p-5 border-b border-slate-100">
          <div className="p-2 rounded-lg bg-violet-50"><Activity className="w-4 h-4 text-violet-500" /></div>
          <div>
            <h3 className="font-semibold text-slate-800">Stock Activity Log</h3>
            <p className="text-xs text-muted-foreground mt-0.5">Last 200 stock movements, most recent first</p>
          </div>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date & Time</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Part</TableHead>
              <TableHead>Qty Changed</TableHead>
              <TableHead>Previous</TableHead>
              <TableHead>New Stock</TableHead>
              <TableHead>By</TableHead>
              <TableHead>Remarks</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(logs as StockActivity[]).map(log => (
              <TableRow key={log.id}>
                <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{formatTs(log.createdAt)}</TableCell>
                <TableCell>{actionBadge(log.actionType)}</TableCell>
                <TableCell className="font-medium">{log.partName}</TableCell>
                <TableCell>
                  <span className={`font-semibold ${log.actionType === 'StockOut' ? 'text-red-500' : 'text-emerald-600'}`}>
                    {log.actionType === 'StockOut' ? '−' : '+'}{log.quantity}
                  </span>
                </TableCell>
                <TableCell className="text-muted-foreground">{log.previousStock}</TableCell>
                <TableCell className="font-semibold">{log.newStock}</TableCell>
                <TableCell className="text-muted-foreground">{log.performedBy ?? '—'}</TableCell>
                <TableCell className="text-muted-foreground text-xs">{log.remarks ?? '—'}</TableCell>
              </TableRow>
            ))}
            {(logs as StockActivity[]).length === 0 && (
              <TableRow><TableCell colSpan={8} className="text-center py-10 text-muted-foreground">No stock activity yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
