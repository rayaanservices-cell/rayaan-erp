import { Fragment, useEffect, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  getGetHrEmployeesQueryKey,
  getGetHrPayrollQueryKey,
  getGetHrSalaryIncrementsQueryKey,
  useCreateHrEmployee,
  useCreateHrSalaryIncrement,
  useCreateHrSalaryPayment,
  useDeleteHrSalaryIncrement,
  useGetHrEmployees,
  useGetHrPayroll,
  useGetHrSalaryIncrements,
  useUpdateHrEmployee,
  useUpdateHrSalaryIncrement,
  useUpsertHrPayroll,
} from '@workspace/api-client-react';
import type {
  HrEmployee,
  HrEmployeeInput,
  HrEmployeeUpdate,
  HrPayrollInput,
  HrPayrollRow,
  HrSalaryIncrement,
  HrSalaryIncrementInput,
  HrSalaryIncrementUpdate,
  HrSalaryPaymentInput,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import {
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  Edit2,
  History,
  Plus,
  UserRound,
  UsersRound,
  Wallet,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  formatDate,
  formatINR,
} from '../components/ui';
import { SlideOver } from '../components/SlideOver';
import { ExcelImportExport, postImport } from '../components/ExcelImportExport';
import {
  HR_EMPLOYEES_SHEET,
  HR_INCREMENTS_SHEET,
  HR_PAYROLL_SHEET,
  HR_PAYMENTS_SHEET,
  downloadWorkbook,
  findSheet,
  mapSheetRows,
} from '../lib/excelSheets';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function currentMonthString() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function currentDateString() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function monthDays(month: string) {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(year, monthNumber, 0).getDate();
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export default function HR() {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(currentMonthString);
  const [employeeFormOpen, setEmployeeFormOpen] = useState(false);
  const [incrementEmployeeId, setIncrementEmployeeId] = useState('');
  const [incrementEffectiveDate, setIncrementEffectiveDate] = useState(currentDateString);
  const [incrementSalary, setIncrementSalary] = useState('');
  const [incrementNote, setIncrementNote] = useState('');
  const [editingIncrement, setEditingIncrement] = useState<HrSalaryIncrement | null>(null);
  const [editingEmployee, setEditingEmployee] = useState<HrEmployee | null>(null);
  const [paymentEmployee, setPaymentEmployee] = useState<HrPayrollRow | null>(null);
  const [attendanceDrafts, setAttendanceDrafts] = useState<Record<string, {
    absentDays: string;
    overtimeHours: string;
    otherExpenses: string;
  }>>({});
  const [employmentDateDrafts, setEmploymentDateDrafts] = useState<Record<number, {
    dateOfJoining: string;
    lastWorkingDay: string;
  }>>({});
  const [expandedRows, setExpandedRows] = useState<Record<number, boolean>>({});

  const employeeQuery = useGetHrEmployees({
    query: { queryKey: getGetHrEmployeesQueryKey(), refetchOnMount: 'always' },
  });
  const payrollQuery = useGetHrPayroll({ month }, {
    query: { queryKey: getGetHrPayrollQueryKey({ month }), refetchOnMount: 'always' },
  });
  const incrementsQuery = useGetHrSalaryIncrements({
    query: { queryKey: getGetHrSalaryIncrementsQueryKey(), refetchOnMount: 'always' },
  });
  const employees = employeeQuery.data ?? [];
  const payrollRows = payrollQuery.data ?? [];
  const increments = incrementsQuery.data ?? [];
  const activeCount = employees.filter(employee => employee.isActive).length;

  const refreshHrData = () => {
    queryClient.invalidateQueries({ queryKey: getGetHrEmployeesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetHrPayrollQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetHrSalaryIncrementsQueryKey() });
  };

  const createEmployee = useCreateHrEmployee();
  const updateEmployee = useUpdateHrEmployee();
  const createIncrement = useCreateHrSalaryIncrement();
  const updateIncrement = useUpdateHrSalaryIncrement();
  const deleteIncrement = useDeleteHrSalaryIncrement();
  const saveIncrement = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const employeeId = Number(incrementEmployeeId || employees.find(employee => employee.isActive)?.id);
    const monthlySalary = Number(incrementSalary);
    if (!Number.isSafeInteger(employeeId) || employeeId <= 0) {
      toast.error('Choose an active employee');
      return;
    }
    if (!incrementEffectiveDate) {
      toast.error('Choose an effective date');
      return;
    }
    if (!Number.isFinite(monthlySalary) || monthlySalary <= 0) {
      toast.error('Enter a monthly salary greater than zero');
      return;
    }
    const onSaved = () => {
      refreshHrData();
      setIncrementEmployeeId('');
      setIncrementSalary('');
      setIncrementNote('');
      setIncrementEffectiveDate(currentDateString());
      setEditingIncrement(null);
      toast.success(editingIncrement ? 'Salary change updated; payroll has been recalculated' : 'Salary increment added');
    };
    const onError = (error: unknown) => toast.error(errorMessage(error));
    if (editingIncrement) {
      const data: HrSalaryIncrementUpdate = {
        effectiveDate: incrementEffectiveDate,
        monthlySalary,
        note: incrementNote.trim() || null,
      };
      updateIncrement.mutate({ id: editingIncrement.id, data }, { onSuccess: onSaved, onError });
      return;
    }
    const data: HrSalaryIncrementInput = {
      employeeId,
      effectiveDate: incrementEffectiveDate,
      monthlySalary,
      note: incrementNote.trim() || null,
    };
    createIncrement.mutate({ data }, {
      onSuccess: onSaved,
      onError,
    });
  };
  const startEditingIncrement = (increment: HrSalaryIncrement) => {
    setEditingIncrement(increment);
    setIncrementEmployeeId(String(increment.employeeId));
    setIncrementEffectiveDate(increment.effectiveDate);
    setIncrementSalary(String(increment.monthlySalary));
    setIncrementNote(increment.note ?? '');
  };
  const stopEditingIncrement = () => {
    setEditingIncrement(null);
    setIncrementEmployeeId('');
    setIncrementEffectiveDate(currentDateString());
    setIncrementSalary('');
    setIncrementNote('');
  };
  const cancelIncrement = (increment: HrSalaryIncrement) => {
    if (!window.confirm(`Cancel the salary change for ${increment.employeeName} on ${formatDate(increment.effectiveDate)}?`)) return;
    deleteIncrement.mutate({ id: increment.id }, {
      onSuccess: () => {
        refreshHrData();
        toast.success('Scheduled salary increment cancelled');
      },
      onError: error => toast.error(errorMessage(error)),
    });
  };
  const saveEmploymentDates = (row: HrPayrollRow) => {
    const draft = employmentDateDrafts[row.employeeId] ?? {
      dateOfJoining: row.dateOfJoining ?? '',
      lastWorkingDay: row.lastWorkingDay ?? '',
    };
    if (
      draft.dateOfJoining &&
      draft.lastWorkingDay &&
      draft.lastWorkingDay < draft.dateOfJoining
    ) {
      toast.error('Last working day cannot be before the date of joining');
      return;
    }

    const data: HrEmployeeUpdate = {
      dateOfJoining: draft.dateOfJoining || null,
      lastWorkingDay: draft.lastWorkingDay || null,
    };
    updateEmployee.mutate({ id: row.employeeId, data }, {
      onSuccess: () => {
        setEmploymentDateDrafts(previous => {
          const next = { ...previous };
          delete next[row.employeeId];
          return next;
        });
        refreshHrData();
        toast.success(`Employment dates saved for ${row.name}`);
      },
      onError: error => toast.error(errorMessage(error)),
    });
  };
  const deactivateOrActivate = (employee: HrEmployee) => {
    const data: HrEmployeeUpdate = { isActive: !employee.isActive };
    updateEmployee.mutate({ id: employee.id, data }, {
      onSuccess: () => {
        refreshHrData();
        toast.success(employee.isActive ? 'Employee deactivated' : 'Employee activated');
      },
      onError: error => toast.error(errorMessage(error)),
    });
  };

  const savePayroll = useUpsertHrPayroll();
  const saveAttendance = (row: HrPayrollRow) => {
    const key = `${month}:${row.employeeId}`;
    const draft = attendanceDrafts[key] ?? {
      absentDays: String(row.absentDays),
      overtimeHours: String(row.overtimeHours),
      otherExpenses: String(row.otherExpenses),
    };
    const absentDays = Number(draft.absentDays);
    const overtimeHours = Number(draft.overtimeHours);
    const otherExpenses = Number(draft.otherExpenses);
    if (!Number.isInteger(absentDays) || absentDays < 0 || absentDays > row.employmentDays) {
      toast.error(`Absent days must be a whole number from 0 to ${row.employmentDays}`);
      return;
    }
    if (!Number.isFinite(overtimeHours) || overtimeHours < 0 || overtimeHours > 744) {
      toast.error('Overtime must be between 0 and 744 hours');
      return;
    }
    if (!Number.isFinite(otherExpenses) || otherExpenses < 0 || otherExpenses > 9999999999.99) {
      toast.error('Other expenses must be between ₹0 and ₹9,999,999,999.99');
      return;
    }
    const data: HrPayrollInput = { month, absentDays, overtimeHours, otherExpenses };
    savePayroll.mutate({ employeeId: row.employeeId, data }, {
      onSuccess: () => {
        setAttendanceDrafts(previous => {
          const next = { ...previous };
          delete next[key];
          return next;
        });
        queryClient.invalidateQueries({ queryKey: getGetHrPayrollQueryKey({ month }) });
        toast.success(`Attendance saved for ${row.name}`);
      },
      onError: error => toast.error(errorMessage(error)),
    });
  };

  const totals = useMemo(() => payrollRows.reduce((sum, row) => ({
    payable: sum.payable + row.totalPayable,
    paid: sum.paid + row.paidTotal,
    balance: sum.balance + row.balanceDue,
  }), { payable: 0, paid: 0, balance: 0 }), [payrollRows]);

  const [year, monthNumber] = month.split('-').map(Number);
  const yearOptions = Array.from({ length: 11 }, (_, index) => new Date().getFullYear() - 5 + index);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary">
            <UsersRound className="h-4 w-4" />
            PEOPLE & PAYROLL
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">HR & Payroll</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage employee records, attendance and monthly salary payments.</p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="payroll-month">Payroll month</Label>
            <Select
              id="payroll-month"
              aria-label="Select payroll month"
              data-testid="select-payroll-month"
              value={String(monthNumber)}
              onChange={event => setMonth(`${year}-${String(Number(event.target.value)).padStart(2, '0')}`)}
            >
              {MONTH_NAMES.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payroll-year">Year</Label>
            <Select
              id="payroll-year"
              aria-label="Select payroll year"
              data-testid="select-payroll-year"
              value={String(year)}
              onChange={event => setMonth(`${event.target.value}-${String(monthNumber).padStart(2, '0')}`)}
            >
              {yearOptions.map(option => <option key={option} value={option}>{option}</option>)}
            </Select>
          </div>
          <ExcelImportExport
            title="HR & Payroll"
            templateFilename="HR-Payroll"
            templateSheets={[HR_EMPLOYEES_SHEET, HR_INCREMENTS_SHEET, HR_PAYROLL_SHEET, HR_PAYMENTS_SHEET]}
            importHint="Supports HR Employees, HR Increments, HR Payroll, and HR Payments sheets. Matches employees by Name."
            onExport={async () => {
              const res = await fetch(`/api/hr/export-bundle?month=${encodeURIComponent(month)}`, { credentials: 'include' });
              if (!res.ok) throw new Error('Failed to export HR data');
              const bundle = await res.json();
              downloadWorkbook(`HR-Payroll-${month}.xlsx`, [
                { name: HR_EMPLOYEES_SHEET.name, headers: HR_EMPLOYEES_SHEET.headers, rows: HR_EMPLOYEES_SHEET.toRows(bundle.employees) },
                { name: HR_INCREMENTS_SHEET.name, headers: HR_INCREMENTS_SHEET.headers, rows: HR_INCREMENTS_SHEET.toRows(bundle.increments) },
                { name: HR_PAYROLL_SHEET.name, headers: HR_PAYROLL_SHEET.headers, rows: HR_PAYROLL_SHEET.toRows(bundle.payroll) },
                { name: HR_PAYMENTS_SHEET.name, headers: HR_PAYMENTS_SHEET.headers, rows: HR_PAYMENTS_SHEET.toRows(bundle.payments) },
              ]);
              toast.success('HR & Payroll exported (4 sheets)');
            }}
            onImport={async (wb) => {
              const empSheet = findSheet(wb.sheets, ['HR Employees', 'Employees']);
              const incSheet = findSheet(wb.sheets, ['HR Increments', 'Increments']);
              const paySheet = findSheet(wb.sheets, ['HR Payroll', 'Payroll']);
              const pmtSheet = findSheet(wb.sheets, ['HR Payments', 'Payments']);
              const fallback = !empSheet && !incSheet && !paySheet && !pmtSheet ? wb.sheetNames[0] : undefined;
              const res = await postImport('/api/hr/import', {
                employees: (empSheet ?? fallback) ? mapSheetRows(wb.sheets[(empSheet ?? fallback)!] ?? [], HR_EMPLOYEES_SHEET.aliases) : [],
                increments: incSheet ? mapSheetRows(wb.sheets[incSheet] ?? [], HR_INCREMENTS_SHEET.aliases) : [],
                payroll: paySheet ? mapSheetRows(wb.sheets[paySheet] ?? [], HR_PAYROLL_SHEET.aliases) : [],
                payments: pmtSheet ? mapSheetRows(wb.sheets[pmtSheet] ?? [], HR_PAYMENTS_SHEET.aliases) : [],
              });
              refreshHrData();
              return res;
            }}
          />
          <Button
            onClick={() => { setEditingEmployee(null); setEmployeeFormOpen(true); }}
            data-testid="button-add-employee"
          >
            <Plus className="mr-2 h-4 w-4" /> Add employee
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <SummaryCard title="Total payable" value={formatINR(totals.payable)} detail={`${payrollRows.length} payroll records`} icon={<Wallet className="h-4 w-4" />} testId="summary-total-payable" />
        <SummaryCard title="Paid to date" value={formatINR(totals.paid)} detail="Dated payments in selected month" icon={<Check className="h-4 w-4" />} testId="summary-paid-to-date" />
        <SummaryCard title="Salary balance" value={formatINR(totals.balance)} detail="Earned salary less paid total" icon={<CalendarDays className="h-4 w-4" />} testId="summary-salary-balance" />
      </div>

      <Card className="overflow-hidden" data-testid="card-salary-increments">
        <div className="border-b p-5">
          <h2 className="font-bold text-slate-900">Salary increments</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Add salary changes from past or future dates. Payroll recalculates from each effective date, including earlier months.
          </p>
          <form onSubmit={saveIncrement} className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[1.2fr_1fr_1fr_1.4fr_auto]">
            <div className="space-y-1.5">
              <Label htmlFor="increment-employee">Employee</Label>
              <Select
                id="increment-employee"
                value={incrementEmployeeId || String(employees.find(employee => employee.isActive)?.id ?? '')}
                onChange={event => setIncrementEmployeeId(event.target.value)}
                disabled={Boolean(editingIncrement)}
                required
                data-testid="select-increment-employee"
              >
                <option value="">Select employee</option>
                {employees.filter(employee => employee.isActive || employee.id === editingIncrement?.employeeId).map(employee => (
                  <option key={employee.id} value={employee.id}>{employee.name}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="increment-effective-date">Effective date</Label>
              <Input
                id="increment-effective-date"
                type="date"
                value={incrementEffectiveDate}
                onChange={event => setIncrementEffectiveDate(event.target.value)}
                required
                data-testid="input-increment-effective-date"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="increment-monthly-salary">New monthly salary (₹)</Label>
              <Input
                id="increment-monthly-salary"
                type="number"
                min="0.01"
                step="0.01"
                value={incrementSalary}
                onChange={event => setIncrementSalary(event.target.value)}
                required
                data-testid="input-increment-monthly-salary"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="increment-note">Commitment note <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input
                id="increment-note"
                value={incrementNote}
                onChange={event => setIncrementNote(event.target.value)}
                placeholder="Reason or promise details"
                data-testid="input-increment-note"
              />
            </div>
            <div className="flex items-end">
              <Button
                type="submit"
                className="w-full"
                disabled={
                  createIncrement.isPending ||
                  updateIncrement.isPending ||
                  (!editingIncrement && employees.every(employee => !employee.isActive))
                }
                data-testid="button-schedule-increment"
              >
                {createIncrement.isPending || updateIncrement.isPending
                  ? 'Saving…'
                  : editingIncrement ? 'Save salary change' : 'Add salary change'}
              </Button>
              {editingIncrement && (
                <Button type="button" variant="outline" className="mt-2 w-full" onClick={stopEditingIncrement}>
                  Stop editing
                </Button>
              )}
            </div>
          </form>
        </div>
        {incrementsQuery.isLoading ? (
          <div className="p-5 text-sm text-muted-foreground">Loading salary history…</div>
        ) : incrementsQuery.isError ? (
          <QueryError message={errorMessage(incrementsQuery.error)} onRetry={() => incrementsQuery.refetch()} testId="error-salary-increments" />
        ) : increments.length === 0 ? (
          <div className="p-5 text-sm text-muted-foreground" data-testid="empty-salary-increments">
            No salary changes recorded yet. Past changes and future commitments will appear here.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead>Effective date</TableHead>
                <TableHead>New monthly salary</TableHead>
                <TableHead>Commitment note</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...increments].sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate)).map(increment => {
                const today = currentDateString();
                const isPending = increment.effectiveDate >= today;
                return (
                  <TableRow key={increment.id} data-testid={`row-salary-increment-${increment.id}`}>
                    <TableCell className="font-semibold">{increment.employeeName}</TableCell>
                    <TableCell>{formatDate(increment.effectiveDate)}</TableCell>
                    <TableCell>{formatINR(increment.monthlySalary)}</TableCell>
                    <TableCell className="max-w-xs whitespace-normal text-muted-foreground">{increment.note || '—'}</TableCell>
                    <TableCell>
                      <Badge variant={increment.effectiveDate > today ? 'secondary' : 'success'}>
                        {increment.effectiveDate > today ? 'Scheduled' : increment.effectiveDate === today ? 'Effective today' : 'Applied'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => startEditingIncrement(increment)}
                          data-testid={`button-edit-increment-${increment.id}`}
                        >
                          <Edit2 className="mr-1 h-3.5 w-3.5" /> Edit
                        </Button>
                        {isPending && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={deleteIncrement.isPending}
                          onClick={() => cancelIncrement(increment)}
                          data-testid={`button-cancel-increment-${increment.id}`}
                        >
                          Cancel
                        </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      <div className="rounded-lg border border-primary/15 bg-primary/5 px-4 py-3 text-sm text-slate-700" data-testid="text-payroll-formula">
        <span className="font-semibold">Payroll calculation:</span> the salary rate and prorated pay are saved with each payroll month, so later salary changes do not rewrite historical totals. For new months, salary is prorated by actual employment days; dated increments apply from their effective date. Absence and overtime rates use the average salary for the employed days. Absence deduction = (monthly salary ÷ 30) × absent days. A blank last working day means employment continues through the month.
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-bold text-slate-900">Employee records</h2>
            <p className="mt-1 text-sm text-muted-foreground">{activeCount} active of {employees.length} employees</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <UserRound className="h-4 w-4" /> Inactive records remain available for payroll history
          </div>
        </div>
        {employeeQuery.isLoading ? (
          <div className="space-y-3 p-5" aria-label="Loading employees" data-testid="loading-employees">
            <div className="h-8 animate-pulse rounded bg-muted" />
            <div className="h-8 animate-pulse rounded bg-muted" />
            <div className="h-8 animate-pulse rounded bg-muted" />
          </div>
        ) : employeeQuery.isError ? (
          <QueryError message={errorMessage(employeeQuery.error)} onRetry={() => employeeQuery.refetch()} testId="error-employees" />
        ) : employees.length === 0 ? (
          <div className="p-10 text-center" data-testid="empty-employees">
            <UsersRound className="mx-auto h-8 w-8 text-muted-foreground/50" />
            <p className="mt-3 font-semibold">No employees recorded</p>
            <p className="mt-1 text-sm text-muted-foreground">Add an employee to begin managing payroll.</p>
            <Button className="mt-4" onClick={() => { setEditingEmployee(null); setEmployeeFormOpen(true); }} data-testid="button-add-first-employee">
              <Plus className="mr-2 h-4 w-4" /> Add employee
            </Button>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Current monthly salary</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {employees.map(employee => (
                <TableRow key={employee.id} data-testid={`row-employee-${employee.id}`}>
                  <TableCell className="font-sans font-semibold">{employee.name}</TableCell>
                  <TableCell className="font-sans text-muted-foreground">{employee.phone || '—'}</TableCell>
                  <TableCell className="font-semibold">{formatINR(employee.monthlySalary)}</TableCell>
                  <TableCell><Badge variant={employee.isActive ? 'success' : 'secondary'}>{employee.isActive ? 'Active' : 'Inactive'}</Badge></TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => { setEditingEmployee(employee); setEmployeeFormOpen(true); }} data-testid={`button-edit-employee-${employee.id}`}>
                        <Edit2 className="mr-1.5 h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={updateEmployee.isPending}
                        onClick={() => deactivateOrActivate(employee)}
                        data-testid={`button-${employee.isActive ? 'deactivate' : 'activate'}-employee-${employee.id}`}
                      >
                        {updateEmployee.isPending ? 'Saving…' : employee.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-bold text-slate-900">Monthly payroll</h2>
            <p className="mt-1 text-sm text-muted-foreground">{MONTH_NAMES[monthNumber - 1]} {year} · {monthDays(month)} calendar days</p>
          </div>
          <Badge variant="purple"><Clock3 className="mr-1.5 h-3.5 w-3.5" /> Overtime rate: monthly salary ÷ 240</Badge>
        </div>
        {payrollQuery.isLoading ? (
          <div className="space-y-3 p-5" aria-label="Loading payroll" data-testid="loading-payroll">
            <div className="h-10 animate-pulse rounded bg-muted" />
            <div className="h-10 animate-pulse rounded bg-muted" />
            <div className="h-10 animate-pulse rounded bg-muted" />
          </div>
        ) : payrollQuery.isError ? (
          <QueryError message={errorMessage(payrollQuery.error)} onRetry={() => payrollQuery.refetch()} testId="error-payroll" />
        ) : payrollRows.length === 0 ? (
          <div className="p-10 text-center" data-testid="empty-payroll">
            <CalendarDays className="mx-auto h-8 w-8 text-muted-foreground/50" />
            <p className="mt-3 font-semibold">No payroll records for this month</p>
            <p className="mt-1 text-sm text-muted-foreground">Payroll will appear here when employee records are available.</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead>Date of Joining</TableHead>
                <TableHead>Last working day</TableHead>
                <TableHead>Save dates</TableHead>
                <TableHead>Monthly rate used</TableHead>
                <TableHead>Absent days</TableHead>
                <TableHead>Over Time Hrs</TableHead>
                <TableHead>Absence Deduction</TableHead>
                <TableHead>Overtime hrs</TableHead>
                <TableHead>Overtime Amt Hr</TableHead>
                <TableHead>Other expenses</TableHead>
                <TableHead>Total payable</TableHead>
                <TableHead>Paid</TableHead>
                <TableHead>Balance</TableHead>
                <TableHead>Save</TableHead>
                <TableHead>Payments</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payrollRows.map(row => {
                const key = `${month}:${row.employeeId}`;
                const draft = attendanceDrafts[key] ?? {
                  absentDays: String(row.absentDays),
                  overtimeHours: String(row.overtimeHours),
                  otherExpenses: String(row.otherExpenses),
                };
                const employmentDateDraft = employmentDateDrafts[row.employeeId] ?? {
                  dateOfJoining: row.dateOfJoining ?? '',
                  lastWorkingDay: row.lastWorkingDay ?? '',
                };
                const expanded = !!expandedRows[row.employeeId];
                const savingThisRow = savePayroll.isPending && savePayroll.variables?.employeeId === row.employeeId;
                const savingDatesThisRow = updateEmployee.isPending && updateEmployee.variables?.id === row.employeeId;
                return (
                  <Fragment key={row.employeeId}>
                    <TableRow key={`payroll-${row.employeeId}`} data-testid={`row-payroll-${row.employeeId}`}>
                      <TableCell className="font-sans">
                        <div className="font-semibold text-slate-900">{row.name}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">{row.phone || 'No phone'}{row.isActive === false ? ' · Inactive' : ''}</div>
                      </TableCell>
                      <TableCell>
                        <Input
                          type="date"
                          className="h-9 w-40"
                          value={employmentDateDraft.dateOfJoining}
                          max={employmentDateDraft.lastWorkingDay || undefined}
                          aria-label={`Date of joining for ${row.name}`}
                          data-testid={`input-date-of-joining-${row.employeeId}`}
                          onChange={event => setEmploymentDateDrafts(previous => ({
                            ...previous,
                            [row.employeeId]: {
                              ...employmentDateDraft,
                              dateOfJoining: event.target.value,
                            },
                          }))}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="date"
                          className="h-9 w-40"
                          value={employmentDateDraft.lastWorkingDay}
                          min={employmentDateDraft.dateOfJoining || undefined}
                          aria-label={`Last working day for ${row.name}`}
                          data-testid={`input-last-working-day-${row.employeeId}`}
                          onChange={event => setEmploymentDateDrafts(previous => ({
                            ...previous,
                            [row.employeeId]: {
                              ...employmentDateDraft,
                              lastWorkingDay: event.target.value,
                            },
                          }))}
                        />
                        <span className="mt-1 block text-[11px] text-muted-foreground">Blank means still employed</span>
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={updateEmployee.isPending}
                          onClick={() => saveEmploymentDates(row)}
                          data-testid={`button-save-employment-dates-${row.employeeId}`}
                        >
                          {savingDatesThisRow ? 'Saving…' : 'Save dates'}
                        </Button>
                      </TableCell>
                      <TableCell>{formatINR(row.monthlySalary)}</TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          max={row.employmentDays}
                          step="1"
                          className="h-9 w-20"
                          value={draft.absentDays}
                          aria-label={`Absent days for ${row.name}`}
                          data-testid={`input-absent-days-${row.employeeId}`}
                          onChange={event => setAttendanceDrafts(previous => ({ ...previous, [key]: { ...draft, absentDays: event.target.value } }))}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          max="744"
                          step="0.25"
                          className="h-9 w-24"
                          value={draft.overtimeHours}
                          aria-label={`Overtime hours for ${row.name}`}
                          data-testid={`input-overtime-hours-${row.employeeId}`}
                          onChange={event => setAttendanceDrafts(previous => ({ ...previous, [key]: { ...draft, overtimeHours: event.target.value } }))}
                        />
                      </TableCell>
                      <TableCell>{formatINR(row.absenceDeduction)}</TableCell>
                      <TableCell>{formatINR(row.salaryAfterAbsence)}</TableCell>
                      <TableCell>{formatINR(row.overtimePay)}</TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          max="9999999999.99"
                          step="0.01"
                          className="h-9 w-32"
                          value={draft.otherExpenses}
                          aria-label={`Other expenses for ${row.name}`}
                          data-testid={`input-other-expenses-${row.employeeId}`}
                          onChange={event => setAttendanceDrafts(previous => ({
                            ...previous,
                            [key]: { ...draft, otherExpenses: event.target.value },
                          }))}
                        />
                      </TableCell>
                      <TableCell className="font-bold">{formatINR(row.totalPayable)}</TableCell>
                      <TableCell>{formatINR(row.paidTotal)}</TableCell>
                      <TableCell className={`font-bold ${row.balanceDue < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{formatINR(row.balanceDue)}</TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={savingThisRow || savePayroll.isPending}
                          onClick={() => saveAttendance(row)}
                          data-testid={`button-save-attendance-${row.employeeId}`}
                        >
                          {savingThisRow ? 'Saving…' : 'Save'}
                        </Button>
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button size="sm" onClick={() => setPaymentEmployee(row)} data-testid={`button-record-payment-${row.employeeId}`}>
                            <Plus className="mr-1 h-3.5 w-3.5" /> Record
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`${expanded ? 'Hide' : 'Show'} payment history for ${row.name}`}
                            onClick={() => setExpandedRows(previous => ({ ...previous, [row.employeeId]: !previous[row.employeeId] }))}
                            data-testid={`button-toggle-payment-history-${row.employeeId}`}
                          >
                            {expanded ? <ChevronDown className="h-4 w-4 rotate-180" /> : <History className="h-4 w-4" />}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    {expanded && (
                      <TableRow key={`history-${row.employeeId}`} data-testid={`row-payment-history-${row.employeeId}`}>
                        <TableCell colSpan={16} className="bg-slate-50/80 px-6 py-4">
                          <PaymentHistory row={row} />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      <EmployeeForm
        open={employeeFormOpen}
        initialEmployee={editingEmployee}
        saving={createEmployee.isPending || updateEmployee.isPending}
        onClose={() => setEmployeeFormOpen(false)}
        onSubmit={(employee, data) => {
          if (employee) {
            updateEmployee.mutate({ id: employee.id, data }, {
              onSuccess: () => {
                refreshHrData();
                setEmployeeFormOpen(false);
                setEditingEmployee(null);
                toast.success('Employee updated');
              },
              onError: error => toast.error(errorMessage(error)),
            });
          } else {
            createEmployee.mutate({ data: data as HrEmployeeInput }, {
              onSuccess: () => {
                refreshHrData();
                setEmployeeFormOpen(false);
                setEditingEmployee(null);
                toast.success('Employee added');
              },
              onError: error => toast.error(errorMessage(error)),
            });
          }
        }}
      />
      <PaymentForm
        open={!!paymentEmployee}
        row={paymentEmployee}
        month={month}
        onClose={() => setPaymentEmployee(null)}
      />
    </div>
  );
}

function SummaryCard({ title, value, detail, icon, testId }: { title: string; value: string; detail: string; icon: ReactNode; testId: string }) {
  return (
    <Card className="border-l-4 border-l-primary">
      <CardContent className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
            <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900" data-testid={testId}>{value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
          </div>
          <span className="rounded-md bg-primary/10 p-2 text-primary">{icon}</span>
        </div>
      </CardContent>
    </Card>
  );
}

function QueryError({ message, onRetry, testId }: { message: string; onRetry: () => void; testId: string }) {
  return (
    <div className="flex flex-col items-center gap-2 p-8 text-center" data-testid={testId}>
      <p className="font-semibold text-destructive">Unable to load data</p>
      <p className="max-w-md text-sm text-muted-foreground">{message}</p>
      <Button variant="outline" size="sm" onClick={onRetry} data-testid={`${testId}-retry`}>Try again</Button>
    </div>
  );
}

function EmployeeForm({
  open,
  initialEmployee,
  saving,
  onClose,
  onSubmit,
}: {
  open: boolean;
  initialEmployee: HrEmployee | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (employee: HrEmployee | null, data: HrEmployeeInput | HrEmployeeUpdate) => void;
}) {
  const { register, handleSubmit, reset, formState: { errors } } = useForm<{
    name: string;
    phone: string;
    monthlySalary: number;
    dateOfJoining: string;
    lastWorkingDay: string;
  }>({
    defaultValues: {
      name: '',
      phone: '',
      monthlySalary: 0,
      dateOfJoining: currentDateString(),
      lastWorkingDay: '',
    },
  });

  useEffect(() => {
    if (open) {
      reset(initialEmployee
        ? {
            name: initialEmployee.name,
            phone: initialEmployee.phone ?? '',
            monthlySalary: initialEmployee.monthlySalary,
            dateOfJoining: initialEmployee.dateOfJoining ?? '',
            lastWorkingDay: initialEmployee.lastWorkingDay ?? '',
          }
        : {
            name: '',
            phone: '',
            monthlySalary: 0,
            dateOfJoining: currentDateString(),
            lastWorkingDay: '',
          });
    }
  }, [initialEmployee, open, reset]);

  const submit = (values: HrEmployeeInput) => {
    const dateOfJoining = values.dateOfJoining || null;
    const lastWorkingDay = values.lastWorkingDay || null;
    if (!initialEmployee && !dateOfJoining) {
      toast.error('Date of joining is required for a new employee');
      return;
    }
    if (dateOfJoining && lastWorkingDay && lastWorkingDay < dateOfJoining) {
      toast.error('Last working day cannot be before the date of joining');
      return;
    }

    const employeeDetails = {
      name: values.name.trim(),
      phone: values.phone?.trim() || null,
      dateOfJoining,
      lastWorkingDay,
    };
    onSubmit(
      initialEmployee,
      initialEmployee
        ? employeeDetails as HrEmployeeUpdate
        : { ...employeeDetails, monthlySalary: Number(values.monthlySalary) } as HrEmployeeInput,
    );
  };

  return (
    <SlideOver open={open} onClose={onClose} title={initialEmployee ? 'Edit employee' : 'Add employee'}>
      <form onSubmit={handleSubmit(submit)} className="space-y-5" noValidate>
        <div className="space-y-2">
          <Label htmlFor="employee-name">Employee name</Label>
          <Input id="employee-name" autoFocus {...register('name', { required: 'Enter the employee name', minLength: 1 })} data-testid="input-employee-name" />
          {errors.name && <p className="text-xs text-destructive">{errors.name.message || 'Enter a valid name.'}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="employee-phone">Phone number <span className="font-normal text-muted-foreground">(optional)</span></Label>
          <Input id="employee-phone" type="tel" {...register('phone')} data-testid="input-employee-phone" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="employee-salary">{initialEmployee ? 'Current monthly salary (₹)' : 'Starting monthly salary (₹)'}</Label>
          <Input id="employee-salary" type="number" min="0" step="0.01" readOnly={!!initialEmployee} {...register('monthlySalary', { required: true, valueAsNumber: true, min: 0 })} data-testid="input-employee-monthly-salary" />
          {errors.monthlySalary && <p className="text-xs text-destructive">Enter a salary of zero or more.</p>}
          {initialEmployee && <p className="text-xs text-muted-foreground">Use Salary increments to change or schedule pay without changing earlier payroll.</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="employee-date-of-joining">Date of joining</Label>
          <Input
            id="employee-date-of-joining"
            type="date"
            required={!initialEmployee}
            {...register('dateOfJoining', { required: !initialEmployee ? 'Enter the date of joining' : false })}
            data-testid="input-employee-date-of-joining"
          />
          {errors.dateOfJoining && <p className="text-xs text-destructive">{errors.dateOfJoining.message}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="employee-last-working-day">Last working day <span className="font-normal text-muted-foreground">(optional)</span></Label>
          <Input
            id="employee-last-working-day"
            type="date"
            min={undefined}
            {...register('lastWorkingDay')}
            data-testid="input-employee-last-working-day"
          />
          <p className="text-xs text-muted-foreground">Leave blank if the employee is still working.</p>
        </div>
        <div className="flex justify-end gap-3 border-t pt-5">
          <Button type="button" variant="outline" onClick={onClose} data-testid="button-cancel-employee">Cancel</Button>
          <Button type="submit" disabled={saving} data-testid="button-submit-employee">{saving ? 'Saving…' : initialEmployee ? 'Save changes' : 'Add employee'}</Button>
        </div>
      </form>
    </SlideOver>
  );
}

function PaymentForm({ open, row, month, onClose }: { open: boolean; row: HrPayrollRow | null; month: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const createPayment = useCreateHrSalaryPayment();
  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm<{
    paymentDate: string;
    amount: number;
    paymentType: 'advance' | 'partial' | 'salary';
    note: string;
  }>({
    defaultValues: { paymentDate: `${month}-01`, amount: 0, paymentType: 'partial', note: '' },
  });
  const dateValue = watch('paymentDate');
  const paymentDateIsValid = !!dateValue && dateValue.startsWith(`${month}-`) && dateValue.length === 10;

  useEffect(() => {
    if (open) reset({ paymentDate: `${month}-01`, amount: 0, paymentType: 'partial', note: '' });
  }, [month, open, reset, row?.employeeId]);

  const submit = (values: { paymentDate: string; amount: number; paymentType: 'advance' | 'partial' | 'salary'; note: string }) => {
    if (!row) return;
    if (!values.paymentDate.startsWith(`${month}-`) || values.paymentDate.length !== 10) {
      toast.error('Payment date must be within the selected payroll month');
      return;
    }
    const data: HrSalaryPaymentInput = {
      employeeId: row.employeeId,
      month,
      paymentDate: values.paymentDate,
      amount: Number(values.amount),
      paymentType: values.paymentType,
      note: values.note.trim() || null,
    };
    createPayment.mutate({ data }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetHrEmployeesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetHrPayrollQueryKey({ month }) });
        reset({ paymentDate: `${month}-01`, amount: 0, paymentType: 'partial', note: '' });
        onClose();
        toast.success('Salary payment recorded');
      },
      onError: error => toast.error(errorMessage(error)),
    });
  };

  return (
    <SlideOver open={open} onClose={onClose} title={row ? `Record payment · ${row.name}` : 'Record payment'}>
      {row && (
        <form onSubmit={handleSubmit(submit)} className="space-y-5" noValidate>
          <div className="rounded-md border bg-muted/30 p-4">
            <div className="flex justify-between text-sm"><span className="text-muted-foreground">Total payable this month</span><strong>{formatINR(row.totalPayable)}</strong></div>
            <div className="mt-2 flex justify-between text-sm"><span className="text-muted-foreground">Already paid</span><strong>{formatINR(row.paidTotal)}</strong></div>
            <div className="mt-2 flex justify-between border-t pt-2 text-sm"><span className="font-semibold">Balance due</span><strong>{formatINR(row.balanceDue)}</strong></div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-date">Payment date</Label>
            <Input id="payment-date" type="date" min={`${month}-01`} max={`${month}-${String(monthDays(month)).padStart(2, '0')}`} {...register('paymentDate', { required: 'Choose a payment date' })} data-testid="input-payment-date" />
            {errors.paymentDate && <p className="text-xs text-destructive">{errors.paymentDate.message}</p>}
            {dateValue && !paymentDateIsValid && <p className="text-xs text-destructive">Choose a date within {month}.</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-amount">Amount (₹)</Label>
            <Input id="payment-amount" type="number" min="0.01" step="0.01" {...register('amount', { required: true, valueAsNumber: true, min: 0.01 })} data-testid="input-payment-amount" />
            {errors.amount && <p className="text-xs text-destructive">Payment amount must be greater than zero.</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-type">Payment type</Label>
            <Select id="payment-type" {...register('paymentType')} data-testid="select-payment-type">
              <option value="advance">Advance</option>
              <option value="partial">Partial payment</option>
              <option value="salary">Salary payment</option>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-note">Note <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input id="payment-note" {...register('note')} placeholder="Payment reference or details" data-testid="input-payment-note" />
          </div>
          <div className="flex justify-end gap-3 border-t pt-5">
            <Button type="button" variant="outline" onClick={onClose} data-testid="button-cancel-payment">Cancel</Button>
            <Button type="submit" disabled={createPayment.isPending || !paymentDateIsValid} data-testid="button-submit-payment">
              {createPayment.isPending ? 'Saving…' : 'Record payment'}
            </Button>
          </div>
        </form>
      )}
    </SlideOver>
  );
}

function PaymentHistory({ row }: { row: HrPayrollRow }) {
  const payments = [...row.payments].sort((first, second) =>
    second.paymentDate.localeCompare(first.paymentDate) || second.id - first.id,
  );

  if (payments.length === 0) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <History className="h-4 w-4" /> No payments recorded for this month.
      </div>
    );
  }

  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold text-slate-800">Payment history · {row.name}</h3>
      <div className="space-y-2">
        {payments.map(payment => (
          <div key={payment.id} className="flex flex-col gap-1 rounded-md border bg-white px-3 py-2 sm:flex-row sm:items-center sm:justify-between" data-testid={`payment-history-item-${payment.id}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={payment.paymentType === 'advance' ? 'warning' : payment.paymentType === 'salary' ? 'success' : 'info'}>
                {payment.paymentType === 'partial' ? 'Partial payment' : payment.paymentType[0].toUpperCase() + payment.paymentType.slice(1)}
              </Badge>
              <span className="text-sm text-muted-foreground">{formatDate(payment.paymentDate)}</span>
              {payment.note && <span className="text-sm text-muted-foreground">· {payment.note}</span>}
            </div>
            <span className="font-mono text-sm font-semibold" data-testid={`payment-amount-${payment.id}`}>{formatINR(payment.amount)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
