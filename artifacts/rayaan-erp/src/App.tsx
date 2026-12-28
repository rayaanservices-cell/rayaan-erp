import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Route, Switch, Router as WouterRouter, useLocation } from 'wouter';
import { useGetMe } from '@workspace/api-client-react';
import type { AuthUser } from '@workspace/api-client-react';
import React from 'react';
import { Toaster } from 'sonner';

import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Orders from './pages/Orders';
import Production from './pages/Production';
import Dispatch from './pages/Dispatch';
import CustomerPayments from './pages/CustomerPayments';
import Expenses from './pages/Expenses';
import VendorLedger from './pages/VendorLedger';
import GstRegister from './pages/GstRegister';
import Users from './pages/Users';
import Admin from './pages/Admin';
import SpareParts from './pages/SpareParts';
import Machines from './pages/Machines';
import StockActivity from './pages/StockActivity';
import ImportCSV from './pages/ImportCSV';
import ToOrder from './pages/ToOrder';
import Crm from './pages/Crm';
import HR from './pages/HR';
import { Shell } from './components/Shell';
import { useEffect } from 'react';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { data: user, isLoading, error } = useGetMe();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (!isLoading && error) {
      setLocation('/login');
    }
  }, [isLoading, error, setLocation]);

  if (isLoading) {
    return <div className="h-screen w-full flex items-center justify-center bg-slate-900 text-white">Loading Command Center...</div>;
  }

  if (!user) return null;

  return <Shell user={user}>{children}</Shell>;
}

/** Hard route-level guard — redirects non-admins to / using its own session check */
function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { data: user, isLoading } = useGetMe();
  const [, setLocation] = useLocation();
  React.useEffect(() => {
    if (!isLoading && user && user.role !== 'admin') setLocation('/');
  }, [isLoading, user, setLocation]);
  if (isLoading || !user || user.role !== 'admin') return null;
  return <>{children}</>;
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      <Route path="/(.*)">
        <RequireAuth>
          <Switch>
            <Route path="/" component={Dashboard} />
            <Route path="/dashboard" component={Dashboard} />
            <Route path="/orders" component={Orders} />
            <Route path="/production" component={Production} />
            <Route path="/dispatch" component={Dispatch} />
            <Route path="/customer-payments" component={CustomerPayments} />
            <Route path="/expenses" component={Expenses} />
            <Route path="/vendor-ledger" component={VendorLedger} />
            <Route path="/gst-register" component={GstRegister} />
            <Route path="/users" component={Users} />
            <Route path="/admin">
              <RequireAdmin><Admin /></RequireAdmin>
            </Route>
            <Route path="/spare-parts" component={SpareParts} />
            <Route path="/import-csv" component={ImportCSV} />
            <Route path="/machines" component={Machines} />
            <Route path="/stock-activity" component={StockActivity} />
            <Route path="/to-order" component={ToOrder} />
            <Route path="/crm" component={Crm} />
            <Route path="/hr">
              <RequireAdmin><HR /></RequireAdmin>
            </Route>
            <Route>
              <div className="flex h-full items-center justify-center text-muted-foreground">Module not found or access denied.</div>
            </Route>
          </Switch>
        </RequireAuth>
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <Router />
      </WouterRouter>
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}

export default App;
