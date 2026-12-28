import React from 'react';
import { Link, useLocation } from 'wouter';
import { useLogout, AuthUser } from '@workspace/api-client-react';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { 
  LayoutDashboard, 
  ShoppingCart, 
  Wrench, 
  Truck, 
  IndianRupee, 
  Receipt, 
  FileText, 
  Calculator, 
  LogOut,
  Package,
  Settings2,
  Activity,
  ClipboardList,
  ShieldCheck,
  Users2,
  Briefcase,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { cn } from './ui';
import { useRealtimeSync } from '../hooks/useRealtimeSync';

interface ShellProps {
  user: AuthUser;
  children: React.ReactNode;
}

// Nav modules: permission-managed ids match route path and API moduleId.
// HR is intentionally restricted to admin because it contains salary data.
export const MODULES = [
  { id: 'dashboard',         label: 'Dashboard',          icon: LayoutDashboard },
  { id: 'spare-parts',       label: 'Spare Parts',         icon: Package },
  { id: 'machines',          label: 'Machines',            icon: Settings2 },
  { id: 'orders',            label: 'Orders',              icon: ShoppingCart },
  { id: 'customer-payments', label: 'Customer Payments',   icon: IndianRupee },
  { id: 'production',        label: 'Production Tracker',  icon: Wrench },
  { id: 'dispatch',          label: 'Dispatch Register',   icon: Truck },
  { id: 'expenses',          label: 'Expenses',            icon: Receipt },
  { id: 'hr',                label: 'HR & Payroll',         icon: Briefcase },
  { id: 'vendor-ledger',     label: 'Vendor Ledger',       icon: FileText },
  { id: 'gst-register',      label: 'GST Register',        icon: Calculator },
  { id: 'to-order',          label: 'To Order',            icon: ClipboardList },
  { id: 'stock-activity',    label: 'Stock Activity',      icon: Activity },
  { id: 'crm',               label: 'CRM',                 icon: Users2 },
  { id: 'admin',             label: 'Admin Panel',         icon: ShieldCheck },
  // import-csv intentionally omitted — accessible via link in Spare Parts tab
];

type RolePermission = { id: number; role: string; moduleId: string };

function fetchPermissions(): Promise<RolePermission[]> {
  return fetch('/api/role-permissions', { credentials: 'include' }).then(r => {
    if (!r.ok) throw new Error('Failed');
    return r.json();
  });
}

export function Shell({ user, children }: ShellProps) {
  const [location, setLocation] = useLocation();
  const logout = useLogout();
  const queryClient = useQueryClient();
  const { connected, onlineUsers } = useRealtimeSync(user);

  // Load role permissions from DB (seeded on first call)
  const { data: permissions } = useQuery<RolePermission[]>({
    queryKey: ['role-permissions'],
    queryFn: fetchPermissions,
    staleTime: 5 * 60_000, // recheck every 5 min
  });

  const handleLogout = () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        queryClient.clear();
        setLocation('/login');
      }
    });
  };

  // Build set of allowed moduleIds for this user's role
  const allowedModuleIds: Set<string> = React.useMemo(() => {
    if (!permissions) return new Set<string>();
    return new Set(
      permissions.filter(p => p.role === user.role).map(p => p.moduleId)
    );
  }, [permissions, user.role]);

  const availableModules = permissions
    ? MODULES.filter(m => m.id === 'hr'
      ? user.role === 'admin'
      : allowedModuleIds.has(m.id))
    : []; // show nothing while loading to avoid flicker

  const activeLabel = availableModules.find(
    m => location === `/${m.id}` || (location === '/' && m.id === 'dashboard')
  )?.label ?? '';

  return (
    <div className="flex h-screen w-full bg-slate-100 overflow-hidden">
      <aside className="w-64 bg-sidebar text-sidebar-foreground flex flex-col shadow-xl z-20">
        <div className="p-6 flex items-center gap-3 border-b border-sidebar-border">
          <div className="w-8 h-8 rounded bg-primary flex items-center justify-center font-bold text-white shadow-inner">
            R
          </div>
          <div>
            <h1 className="font-bold text-lg leading-tight tracking-tight">RAYAAN ERP</h1>
            <p className="text-[10px] text-sidebar-foreground/60 uppercase tracking-widest font-semibold">Factory Command</p>
          </div>
        </div>
        
        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1 custom-scrollbar">
          {availableModules.map(module => {
            const isActive = location === `/${module.id}` || (location === '/' && module.id === 'dashboard');
            const Icon = module.icon;
            
            return (
              <Link key={module.id} href={`/${module.id}`} className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-all duration-200",
                isActive 
                  ? "bg-primary text-primary-foreground shadow-md" 
                  : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              )}>
                <Icon className={cn("w-4 h-4", isActive ? "text-primary-foreground" : "text-sidebar-foreground/50")} />
                {module.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-sidebar-border bg-sidebar-accent/30">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-9 h-9 rounded-full bg-sidebar-border flex items-center justify-center font-semibold text-sm">
              {user.name.charAt(0).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold truncate">{user.name}</p>
              <p className="text-xs text-sidebar-foreground/60 capitalize">{user.role}</p>
            </div>
          </div>
          <button 
            onClick={handleLogout}
            className="flex items-center gap-2 w-full px-3 py-2 rounded-md text-sm font-medium text-red-400 hover:bg-red-400/10 hover:text-red-300 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Logout
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col overflow-hidden relative">
        <header className="h-16 bg-white border-b flex items-center justify-between px-8 shrink-0 shadow-sm z-10">
          <h2 className="text-lg font-semibold text-slate-800 tracking-tight">
            {activeLabel}
          </h2>
          <div className="flex items-center gap-4">
            {onlineUsers.length > 0 && (
              <div
                className="flex items-center gap-2"
                title={onlineUsers.map(u => `${u.name} (${u.role})`).join(', ')}
              >
                <div className="flex -space-x-2">
                  {onlineUsers.slice(0, 5).map(u => (
                    <div
                      key={u.id}
                      title={`${u.name} • ${u.role}`}
                      className={cn(
                        "w-7 h-7 rounded-full border-2 border-white flex items-center justify-center text-[11px] font-bold text-white shadow-sm",
                        u.role === 'admin' ? 'bg-violet-600' :
                        u.role === 'accounts' ? 'bg-blue-600' :
                        u.role === 'production' ? 'bg-amber-500' :
                        'bg-emerald-600'
                      )}
                    >
                      {u.name.charAt(0).toUpperCase()}
                    </div>
                  ))}
                  {onlineUsers.length > 5 && (
                    <div className="w-7 h-7 rounded-full border-2 border-white bg-slate-600 flex items-center justify-center text-[10px] font-bold text-white shadow-sm">
                      +{onlineUsers.length - 5}
                    </div>
                  )}
                </div>
                <span className="text-xs font-medium text-slate-500 hidden sm:inline">
                  {onlineUsers.length} online
                </span>
              </div>
            )}
            <div
              className={cn(
                "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border",
                connected
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              )}
              title={connected ? "Real-time sync connected" : "Reconnecting to live sync..."}
            >
              <span
                className={cn(
                  "w-2 h-2 rounded-full",
                  connected ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
                )}
              />
              {connected ? "Live" : "Syncing..."}
            </div>
          </div>
        </header>
        <div className="flex-1 overflow-auto p-8 relative custom-scrollbar">
          {children}
        </div>
      </main>
    </div>
  );
}
