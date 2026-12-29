import React, { useState } from 'react';
import { Link } from 'wouter';
import { useGetDashboardSummary, useGetMe } from '@workspace/api-client-react';
import { Card, CardContent, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Badge, formatINR, formatDate } from '../components/ui';
import { Button } from '../components/ui';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import {
  ShoppingCart, Wrench, Truck, Clock, CheckCircle2,
  TrendingUp, IndianRupee, AlertCircle, Package,
  Settings2, Activity, ClipboardList, FileText,
  Receipt, Calculator, AlertTriangle, TrendingDown,
  ArrowRight, Factory, Zap, Download,
} from 'lucide-react';
import { cn } from '../components/ui';
import { exportAllData } from '../lib/exportAllData';
import { RestoreWorkbookButton } from '../components/RestoreWorkbookButton';

export default function Dashboard() {
  const { data: me } = useGetMe();
  const { data, isLoading } = useGetDashboardSummary();
  const [isExporting, setIsExporting] = useState(false);

  async function handleExport() {
    setIsExporting(true);
    try {
      await exportAllData();
    } finally {
      setIsExporting(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full gap-3 text-muted-foreground">
        <Zap className="w-5 h-5 animate-pulse text-primary" />
        Loading dashboard…
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center h-full gap-3 text-muted-foreground">
        <AlertCircle className="w-5 h-5 text-red-400" />
        Failed to load dashboard data.
      </div>
    );
  }

  return (
    <div className="space-y-6">

      {/* ── Page header with export & restore buttons ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-800">Dashboard</h1>
        <div className="flex items-center gap-2">
          {me?.role === 'admin' && <RestoreWorkbookButton />}
          <Button
            variant="outline"
            onClick={handleExport}
            disabled={isExporting}
            className="text-emerald-700 border-emerald-300 hover:bg-emerald-50"
          >
            <Download className="w-4 h-4 mr-2" />
            {isExporting ? 'Exporting…' : 'Download All Data'}
          </Button>
        </div>
      </div>

      {/* ── Alerts bar ── */}
      {(data.overdueOrders > 0 || data.lowStockCount > 0) && (
        <div className="flex flex-wrap gap-3">
          {data.overdueOrders > 0 && (
            <Link href="/orders">
              <div className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm font-medium cursor-pointer hover:bg-red-100 transition-colors">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {data.overdueOrders} order{data.overdueOrders > 1 ? 's' : ''} overdue — action needed
                <ArrowRight className="w-3.5 h-3.5 ml-1 opacity-60" />
              </div>
            </Link>
          )}
          {data.lowStockCount > 0 && (
            <Link href="/to-order">
              <div className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-sm font-medium cursor-pointer hover:bg-amber-100 transition-colors">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {data.lowStockCount} part{data.lowStockCount > 1 ? 's' : ''} at/below buffer stock
                <ArrowRight className="w-3.5 h-3.5 ml-1 opacity-60" />
              </div>
            </Link>
          )}
        </div>
      )}

      {/* ── KPI grid — two rows ── */}
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-3">Operations</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <KpiCard title="Total Orders"  value={data.totalOrders}        icon={ShoppingCart}  color="text-slate-600"    bg="bg-slate-50" />
          <KpiCard title="Pending"        value={data.pendingOrders}      icon={Clock}         color="text-amber-500"   bg="bg-amber-50" />
          <KpiCard title="In Production"  value={data.inProductionOrders} icon={Factory}       color="text-blue-500"    bg="bg-blue-50" />
          <KpiCard title="Dispatched"     value={data.dispatchedOrders}   icon={Truck}         color="text-purple-500"  bg="bg-purple-50" />
          <KpiCard title="Completed"      value={data.completedOrders}    icon={CheckCircle2}  color="text-emerald-500" bg="bg-emerald-50" />
          <KpiCard
            title="Overdue"
            value={data.overdueOrders}
            icon={AlertTriangle}
            color={data.overdueOrders > 0 ? "text-red-500" : "text-slate-400"}
            bg={data.overdueOrders > 0 ? "bg-red-50" : "bg-slate-50"}
          />
        </div>
      </div>

      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-3">Finance</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <KpiCard title="Revenue"           value={formatINR(data.totalRevenue)}         icon={TrendingUp}   color="text-emerald-600" bg="bg-emerald-50" />
          <KpiCard title="Expenses"          value={formatINR(data.totalExpenses)}        icon={TrendingDown} color="text-rose-500"    bg="bg-rose-50" />
          <KpiCard
            title="Net Profit"
            value={formatINR(data.netProfit)}
            icon={IndianRupee}
            color={data.netProfit >= 0 ? "text-emerald-600" : "text-red-500"}
            bg={data.netProfit >= 0 ? "bg-emerald-50" : "bg-red-50"}
          />
          <KpiCard title="Cust. Outstanding" value={formatINR(data.customerOutstanding)} icon={AlertCircle}  color="text-amber-500"   bg="bg-amber-50" />
          <KpiCard title="Vend. Outstanding" value={formatINR(data.vendorOutstanding)}   icon={FileText}     color="text-purple-500"  bg="bg-purple-50" />
          <KpiCard
            title="Low Stock Parts"
            value={data.lowStockCount}
            icon={Package}
            color={data.lowStockCount > 0 ? "text-red-500" : "text-slate-400"}
            bg={data.lowStockCount > 0 ? "bg-red-50" : "bg-slate-50"}
          />
        </div>
      </div>

      {/* ── Module Hub ── */}
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-3">Quick Access</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

          {/* Operations column */}
          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">Operations</p>
            <ModuleCard href="/orders"     icon={ShoppingCart} label="Orders"             meta={`${data.pendingOrders} pending · ${data.inProductionOrders} in production`} color="blue" />
            <ModuleCard href="/production" icon={Wrench}       label="Production Tracker" meta={`${data.inProductionOrders} active jobs`} color="indigo" />
            <ModuleCard href="/dispatch"   icon={Truck}        label="Dispatch Register"  meta={`${data.pendingDispatch} awaiting · ${data.totalDispatched} dispatched`} color="purple" />
          </div>

          {/* Inventory column */}
          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">Inventory</p>
            <ModuleCard href="/spare-parts"    icon={Package}       label="Spare Parts"    meta={`${data.totalSparePartsCount} parts · ${data.lowStockCount} low stock`} color="orange" />
            <ModuleCard href="/machines"       icon={Settings2}     label="Machines"       meta="Machine register & BOM" color="slate" />
            <ModuleCard href="/to-order"       icon={ClipboardList} label="To Order"       meta={`${data.lowStockCount} part${data.lowStockCount !== 1 ? 's' : ''} to procure`} color="red" />
            <ModuleCard href="/stock-activity" icon={Activity}      label="Stock Activity" meta="Movement log" color="teal" />
          </div>

          {/* Finance column */}
          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">Finance & Compliance</p>
            <ModuleCard href="/customer-payments" icon={IndianRupee} label="Customer Payments" meta={`${formatINR(data.customerOutstanding)} outstanding`} color="emerald" />
            <ModuleCard href="/vendor-ledger"     icon={FileText}    label="Vendor Ledger"     meta={`${formatINR(data.vendorOutstanding)} payable`} color="violet" />
            <ModuleCard href="/expenses"          icon={Receipt}     label="Expenses"           meta={formatINR(data.totalExpenses)} color="rose" />
            <ModuleCard href="/gst-register"      icon={Calculator}  label="GST Register"       meta="GSTR-1 & GSTR-2 auto-sync" color="sky" />
          </div>
        </div>
      </div>

      {/* ── Charts + Recent Orders ── */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Revenue vs Expenses</CardTitle>
          </CardHeader>
          <CardContent className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.monthlyRevenue} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 11 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11 }} tickFormatter={(v: number) => `₹${v >= 1000 ? `${(v/1000).toFixed(0)}k` : v}`} width={48} />
                <Tooltip
                  cursor={{ fill: '#f1f5f9' }}
                  contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '12px' }}
                  formatter={(val: number) => formatINR(val)}
                />
                <Legend iconType="circle" wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="revenue" name="Revenue" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Bar dataKey="expenses" name="Expenses" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Recent Orders</CardTitle>
            <Link href="/orders">
              <span className="text-xs text-primary font-medium hover:underline cursor-pointer flex items-center gap-1">
                View all <ArrowRight className="w-3 h-3" />
              </span>
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order No</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Items</TableHead>
                  <TableHead>Expected</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.recentOrders.map(order => (
                  <TableRow key={order.id}>
                    <TableCell className="font-semibold text-primary">{order.orderNo}</TableCell>
                    <TableCell className="max-w-[120px] truncate">{order.customerName}</TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {order.items && order.items.length > 0
                        ? order.items.map(it => `${it.product} ×${it.qty}`).join(', ')
                        : <span>—</span>}
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap">{formatDate(order.expectedDeliveryDate)}</TableCell>
                    <TableCell>
                      <Badge variant={
                        order.status === 'Completed' ? 'success' :
                        order.status === 'InProduction' ? 'info' :
                        order.status === 'Dispatched' ? 'purple' :
                        order.status === 'Cancelled' ? 'destructive' : 'warning'
                      }>
                        {order.status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
                {data.recentOrders.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-8 text-muted-foreground text-sm">
                      No orders yet
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────

function KpiCard({ title, value, icon: Icon, color, bg }: {
  title: string; value: string | number; icon: any; color: string; bg: string;
}) {
  return (
    <Card className="hover:shadow-md transition-shadow">
      <CardContent className="p-4 flex flex-col gap-3">
        <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center', bg)}>
          <Icon className={cn('w-4 h-4', color)} />
        </div>
        <div>
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider leading-none mb-1">{title}</p>
          <p className="text-xl font-bold tracking-tight">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

const colorMap: Record<string, { bg: string; icon: string; border: string }> = {
  blue:    { bg: 'bg-blue-50',    icon: 'text-blue-500',    border: 'border-blue-100' },
  indigo:  { bg: 'bg-indigo-50',  icon: 'text-indigo-500',  border: 'border-indigo-100' },
  purple:  { bg: 'bg-purple-50',  icon: 'text-purple-500',  border: 'border-purple-100' },
  orange:  { bg: 'bg-orange-50',  icon: 'text-orange-500',  border: 'border-orange-100' },
  slate:   { bg: 'bg-slate-50',   icon: 'text-slate-500',   border: 'border-slate-100' },
  red:     { bg: 'bg-red-50',     icon: 'text-red-500',     border: 'border-red-100' },
  teal:    { bg: 'bg-teal-50',    icon: 'text-teal-500',    border: 'border-teal-100' },
  emerald: { bg: 'bg-emerald-50', icon: 'text-emerald-600', border: 'border-emerald-100' },
  violet:  { bg: 'bg-violet-50',  icon: 'text-violet-500',  border: 'border-violet-100' },
  rose:    { bg: 'bg-rose-50',    icon: 'text-rose-500',    border: 'border-rose-100' },
  sky:     { bg: 'bg-sky-50',     icon: 'text-sky-500',     border: 'border-sky-100' },
};

function ModuleCard({ href, icon: Icon, label, meta, color }: {
  href: string; icon: any; label: string; meta: string; color: string;
}) {
  const c = colorMap[color] ?? colorMap.slate;
  return (
    <Link href={href}>
      <div className={cn(
        'flex items-center gap-3 p-3 rounded-lg border bg-white cursor-pointer',
        'hover:shadow-sm hover:border-primary/30 transition-all duration-150 group',
        c.border,
      )}>
        <div className={cn('w-9 h-9 rounded-lg flex items-center justify-center shrink-0', c.bg)}>
          <Icon className={cn('w-4 h-4', c.icon)} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-slate-800 leading-tight">{label}</p>
          <p className="text-xs text-muted-foreground truncate mt-0.5">{meta}</p>
        </div>
        <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
      </div>
    </Link>
  );
}
