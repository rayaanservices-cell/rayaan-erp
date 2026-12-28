export type EmploymentDates = {
  dateOfJoining: string | null;
  lastWorkingDay: string | null;
};

export type SalaryIncrement = {
  effectiveDate: string;
  monthlySalary: number | string;
};

export type PayrollPayment = {
  id: number;
  employeeId: number;
  month: string;
  paymentDate: string;
  amount: number | string;
};

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function getPayrollPaymentsForEmployeeMonth(
  payments: PayrollPayment[],
  employeeId: number,
  month: string,
): PayrollPayment[] {
  return payments
    .filter(
      (payment) =>
        payment.employeeId === employeeId &&
        payment.month.slice(0, 7) === month,
    )
    .sort(
      (a, b) =>
        a.paymentDate.localeCompare(b.paymentDate) || a.id - b.id,
    );
}

export function calculatePayrollPaymentTotals(
  totalPayable: number,
  payments: Pick<PayrollPayment, "amount">[],
) {
  const paidTotal = roundMoney(
    payments.reduce((total, payment) => total + Number(payment.amount), 0),
  );
  return {
    paidTotal,
    balanceDue: roundMoney(totalPayable - paidTotal),
  };
}

export function getMonthStart(month: string): string {
  return `${month}-01`;
}

export function getCalendarDays(month: string): number {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
}

export function getMonthEnd(month: string): string {
  return `${month}-${String(getCalendarDays(month)).padStart(2, "0")}`;
}

export function getEmploymentDays(
  employee: EmploymentDates,
  month: string,
): number {
  const monthStart = getMonthStart(month);
  const monthEnd = getMonthEnd(month);
  const effectiveStart =
    employee.dateOfJoining && employee.dateOfJoining > monthStart
      ? employee.dateOfJoining
      : monthStart;
  const effectiveEnd =
    employee.lastWorkingDay && employee.lastWorkingDay < monthEnd
      ? employee.lastWorkingDay
      : monthEnd;
  if (effectiveStart > effectiveEnd) return 0;

  const startTime = Date.parse(`${effectiveStart}T00:00:00Z`);
  const endTime = Date.parse(`${effectiveEnd}T00:00:00Z`);
  return Math.floor((endTime - startTime) / 86_400_000) + 1;
}

export function getSalaryOnDate(
  baseSalary: number,
  increments: SalaryIncrement[],
  date: string,
): number {
  let salary = baseSalary;
  for (const increment of increments) {
    if (increment.effectiveDate > date) break;
    salary = Number(increment.monthlySalary);
  }
  return salary;
}

export function calculateEmploymentPay(
  baseSalary: number,
  increments: SalaryIncrement[],
  employee: EmploymentDates,
  month: string,
) {
  const calendarDays = getCalendarDays(month);
  const employmentDays = getEmploymentDays(employee, month);
  let salaryTotal = 0;
  let salaryRateTotal = 0;

  if (employmentDays > 0) {
    const monthStart = getMonthStart(month);
    const monthEnd = getMonthEnd(month);
    const effectiveStart =
      employee.dateOfJoining && employee.dateOfJoining > monthStart
        ? employee.dateOfJoining
        : monthStart;
    const effectiveEnd =
      employee.lastWorkingDay && employee.lastWorkingDay < monthEnd
        ? employee.lastWorkingDay
        : monthEnd;
    for (
      let day = Date.parse(`${effectiveStart}T00:00:00Z`);
      day <= Date.parse(`${effectiveEnd}T00:00:00Z`);
      day += 86_400_000
    ) {
      const date = new Date(day).toISOString().slice(0, 10);
      const rate = getSalaryOnDate(baseSalary, increments, date);
      salaryTotal += rate / calendarDays;
      salaryRateTotal += rate;
    }
  }

  return {
    calendarDays,
    employmentDays,
    monthlySalary: roundMoney(
      employmentDays > 0
        ? salaryRateTotal / employmentDays
        : getSalaryOnDate(baseSalary, increments, getMonthEnd(month)),
    ),
    proratedSalary: roundMoney(salaryTotal),
  };
}

export function getPayrollSalaryRate(
  savedMonthlySalary: number | string | null | undefined,
  baseSalary: number,
  increments: SalaryIncrement[],
  employee: EmploymentDates,
  month: string,
): number {
  if (savedMonthlySalary != null) {
    return Number(savedMonthlySalary);
  }
  return calculateEmploymentPay(baseSalary, increments, employee, month).monthlySalary;
}

export function getPayrollProratedSalary(
  savedProratedSalary: number | string | null | undefined,
  calculatedProratedSalary: number,
): number {
  return savedProratedSalary == null
    ? calculatedProratedSalary
    : Number(savedProratedSalary);
}

export function calculateAbsenceDeduction(
  monthlySalary: number,
  absentDays: number,
  employmentDays: number,
): number {
  const deductibleDays = Math.min(
    Math.max(0, absentDays),
    Math.max(0, employmentDays),
  );
  return roundMoney((monthlySalary / 30) * deductibleDays);
}

export function calculatePayrollTotals({
  monthlySalary,
  proratedSalary,
  absentDays,
  employmentDays,
  overtimeHours,
  otherExpenses,
}: {
  monthlySalary: number;
  proratedSalary: number;
  absentDays: number;
  employmentDays: number;
  overtimeHours: number;
  otherExpenses: number;
}) {
  const dailyRate = monthlySalary / 30;
  const hourlyRate = dailyRate / 8;
  const absenceDeduction = calculateAbsenceDeduction(
    monthlySalary,
    absentDays,
    employmentDays,
  );
  const salaryAfterAbsence = roundMoney(proratedSalary - absenceDeduction);
  const overtimePay = roundMoney(hourlyRate * overtimeHours);
  const roundedOtherExpenses = roundMoney(otherExpenses);
  const totalPayable = roundMoney(
    salaryAfterAbsence + overtimePay + roundedOtherExpenses,
  );

  return {
    dailyRate: roundMoney(dailyRate),
    hourlyRate: roundMoney(hourlyRate),
    absenceDeduction,
    salaryAfterAbsence,
    overtimePay,
    otherExpenses: roundedOtherExpenses,
    totalPayable,
  };
}
