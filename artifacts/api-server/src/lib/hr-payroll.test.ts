import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateAbsenceDeduction,
  calculateEmploymentPay,
  calculatePayrollPaymentTotals,
  calculatePayrollTotals,
  getEmploymentDays,
  getPayrollPaymentsForEmployeeMonth,
  getPayrollProratedSalary,
  getPayrollSalaryRate,
} from "./hr-payroll";

const monthlySalary = 3_100;

test("multiple dated payments reconcile by employee and payroll month", () => {
  const payments = [
    {
      id: 4,
      employeeId: 12,
      month: "2025-05-01",
      paymentDate: "2025-05-20",
      amount: "250",
    },
    {
      id: 2,
      employeeId: 12,
      month: "2025-05-01",
      paymentDate: "2025-05-05",
      amount: "400.25",
    },
    {
      id: 3,
      employeeId: 19,
      month: "2025-05-01",
      paymentDate: "2025-05-10",
      amount: "900",
    },
    {
      id: 5,
      employeeId: 12,
      month: "2025-06-01",
      paymentDate: "2025-06-02",
      amount: "100",
    },
  ];
  const mayPayments = getPayrollPaymentsForEmployeeMonth(
    payments,
    12,
    "2025-05",
  );

  assert.deepEqual(
    mayPayments.map(({ employeeId, month, paymentDate, amount }) => ({
      employeeId,
      month,
      paymentDate,
      amount: Number(amount),
    })),
    [
      {
        employeeId: 12,
        month: "2025-05-01",
        paymentDate: "2025-05-05",
        amount: 400.25,
      },
      {
        employeeId: 12,
        month: "2025-05-01",
        paymentDate: "2025-05-20",
        amount: 250,
      },
    ],
  );

  assert.deepEqual(calculatePayrollPaymentTotals(1_000, mayPayments.slice(0, 1)), {
    paidTotal: 400.25,
    balanceDue: 599.75,
  });
  assert.deepEqual(calculatePayrollPaymentTotals(1_000, mayPayments), {
    paidTotal: 650.25,
    balanceDue: 349.75,
  });
});

test("joining mid-month counts the start date and prorates by calendar days", () => {
  const result = calculateEmploymentPay(
    monthlySalary,
    [],
    { dateOfJoining: "2025-05-15", lastWorkingDay: null },
    "2025-05",
  );

  assert.equal(result.calendarDays, 31);
  assert.equal(result.employmentDays, 17);
  assert.equal(result.proratedSalary, 1_700);
});

test("leaving mid-month counts the last working day inclusively", () => {
  const result = calculateEmploymentPay(
    monthlySalary,
    [],
    { dateOfJoining: null, lastWorkingDay: "2025-05-15" },
    "2025-05",
  );

  assert.equal(result.employmentDays, 15);
  assert.equal(result.proratedSalary, 1_500);
});

test("both employment boundaries are inclusive", () => {
  const result = calculateEmploymentPay(
    monthlySalary,
    [],
    { dateOfJoining: "2025-05-10", lastWorkingDay: "2025-05-20" },
    "2025-05",
  );

  assert.equal(result.employmentDays, 11);
  assert.equal(result.proratedSalary, 1_100);
});

test("blank last working day means employment continues through month end", () => {
  const result = calculateEmploymentPay(
    monthlySalary,
    [],
    { dateOfJoining: null, lastWorkingDay: null },
    "2025-05",
  );

  assert.equal(result.employmentDays, 31);
  assert.equal(result.proratedSalary, monthlySalary);
});

test("dated salary changes recalculate the month from their effective day", () => {
  const employee = { dateOfJoining: null, lastWorkingDay: null };
  const beforeEdit = calculateEmploymentPay(
    monthlySalary,
    [{ effectiveDate: "2025-05-16", monthlySalary: 6_200 }],
    employee,
    "2025-05",
  );
  const afterDateEdit = calculateEmploymentPay(
    monthlySalary,
    [{ effectiveDate: "2025-05-01", monthlySalary: 6_200 }],
    employee,
    "2025-05",
  );
  const afterSalaryEdit = calculateEmploymentPay(
    monthlySalary,
    [{ effectiveDate: "2025-05-16", monthlySalary: 5_000 }],
    employee,
    "2025-05",
  );

  assert.equal(beforeEdit.proratedSalary, 4_700);
  assert.equal(afterDateEdit.proratedSalary, 6_200);
  assert.equal(afterSalaryEdit.proratedSalary, 4_080.65);
});

test("uses the actual day count for leap, 28-, 30-, and 31-day months", () => {
  const fullMonthPay = (month: string, salary: number) =>
    calculateEmploymentPay(
      salary,
      [],
      { dateOfJoining: null, lastWorkingDay: null },
      month,
    );

  assert.deepEqual(
    [
      fullMonthPay("2024-02", 2_900),
      fullMonthPay("2025-02", 2_800),
      fullMonthPay("2025-04", 3_000),
      fullMonthPay("2025-05", 3_100),
    ].map(({ calendarDays, employmentDays, proratedSalary }) => ({
      calendarDays,
      employmentDays,
      proratedSalary,
    })),
    [
      { calendarDays: 29, employmentDays: 29, proratedSalary: 2_900 },
      { calendarDays: 28, employmentDays: 28, proratedSalary: 2_800 },
      { calendarDays: 30, employmentDays: 30, proratedSalary: 3_000 },
      { calendarDays: 31, employmentDays: 31, proratedSalary: 3_100 },
    ],
  );
});

test("absence deductions use monthly salary divided by 30", () => {
  assert.equal(calculateAbsenceDeduction(3_000, 4, 31), 400);
});

test("absence deductions cannot count more days than employment", () => {
  assert.equal(calculateAbsenceDeduction(3_000, 50, 12), 1_200);
  assert.equal(calculateAbsenceDeduction(3_000, 5, 0), 0);
  assert.equal(
    getEmploymentDays(
      { dateOfJoining: "2025-06-01", lastWorkingDay: null },
      "2025-05",
    ),
    0,
  );
});

test("hourly rate and overtime pay use the unrounded hourly rate", () => {
  const totals = calculatePayrollTotals({
    monthlySalary: 1_000,
    proratedSalary: 1_000,
    absentDays: 0,
    employmentDays: 30,
    overtimeHours: 3,
    otherExpenses: 0,
  });

  assert.equal(totals.hourlyRate, 4.17);
  assert.equal(totals.overtimePay, 12.5);
});

test("other expenses are rounded and included in total payable", () => {
  const totals = calculatePayrollTotals({
    monthlySalary: 3_100,
    proratedSalary: 1_700,
    absentDays: 1,
    employmentDays: 17,
    overtimeHours: 3,
    otherExpenses: 20.555,
  });

  assert.equal(totals.absenceDeduction, 103.33);
  assert.equal(totals.salaryAfterAbsence, 1_596.67);
  assert.equal(totals.overtimePay, 38.75);
  assert.equal(totals.otherExpenses, 20.56);
  assert.equal(totals.totalPayable, 1_655.98);
});

test("payroll amounts round consistently to cents", () => {
  const totals = calculatePayrollTotals({
    monthlySalary: 1_001,
    proratedSalary: 1_001,
    absentDays: 1,
    employmentDays: 30,
    overtimeHours: 1,
    otherExpenses: 0.105,
  });

  assert.equal(totals.hourlyRate, 4.17);
  assert.equal(totals.absenceDeduction, 33.37);
  assert.equal(totals.salaryAfterAbsence, 967.63);
  assert.equal(totals.overtimePay, 4.17);
  assert.equal(totals.otherExpenses, 0.11);
  assert.equal(totals.totalPayable, 971.91);
});

test("a saved monthly salary rate keeps historical payroll stable after a raise", () => {
  const employee = { dateOfJoining: null, lastWorkingDay: null };
  const oldRate = getPayrollSalaryRate(
    null,
    3_100,
    [],
    employee,
    "2025-05",
  );
  const oldAbsenceDeduction = calculateAbsenceDeduction(oldRate, 2, 31);
  const oldOvertimePay = Math.round((oldRate / 240) * 5 * 100) / 100;

  const historicalRateAfterRaise = getPayrollSalaryRate(
    oldRate,
    4_000,
    [{ effectiveDate: "2025-06-01", monthlySalary: 4_000 }],
    employee,
    "2025-05",
  );

  assert.equal(historicalRateAfterRaise, 3_100);
  assert.equal(calculateAbsenceDeduction(historicalRateAfterRaise, 2, 31), oldAbsenceDeduction);
  assert.equal(
    Math.round((historicalRateAfterRaise / 240) * 5 * 100) / 100,
    oldOvertimePay,
  );
  const savedProratedSalary = calculateEmploymentPay(
    3_100,
    [],
    employee,
    "2025-05",
  ).proratedSalary;
  const currentProratedSalaryAfterRaise = calculateEmploymentPay(
    4_000,
    [{ effectiveDate: "2025-06-01", monthlySalary: 4_000 }],
    employee,
    "2025-05",
  ).proratedSalary;
  assert.equal(
    getPayrollProratedSalary(savedProratedSalary, currentProratedSalaryAfterRaise),
    3_100,
  );
  assert.notEqual(currentProratedSalaryAfterRaise, savedProratedSalary);
});

test("legacy payroll without a saved rate derives it from effective salary history", () => {
  const rate = getPayrollSalaryRate(
    null,
    3_100,
    [{ effectiveDate: "2025-05-16", monthlySalary: 4_000 }],
    { dateOfJoining: null, lastWorkingDay: null },
    "2025-05",
  );

  assert.equal(rate, 3_564.52);
});
