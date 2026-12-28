import { and, eq, isNull, or } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateHrEmployeeBody,
  CreateHrEmployeeResponse,
  CreateHrSalaryPaymentBody,
  CreateHrSalaryPaymentResponse,
  CreateHrSalaryIncrementBody,
  CreateHrSalaryIncrementResponse,
  GetHrSalaryIncrementsResponse,
  DeleteHrSalaryIncrementParams,
  UpdateHrSalaryIncrementBody,
  UpdateHrSalaryIncrementParams,
  UpdateHrSalaryIncrementResponse,
  GetHrEmployeesResponse,
  GetHrPayrollQueryParams,
  GetHrPayrollResponse,
  UpdateHrEmployeeBody,
  UpdateHrEmployeeParams,
  UpdateHrEmployeeResponse,
  UpsertHrPayrollBody,
  UpsertHrPayrollParams,
  UpsertHrPayrollResponse,
} from "@workspace/api-zod";
import {
  db,
  hrEmployeesTable,
  hrPayrollTable,
  hrSalaryPaymentsTable,
  hrSalaryIncrementsTable,
} from "@workspace/db";
import { requireAdmin } from "../middlewares/auth";
import {
  calculateEmploymentPay,
  calculatePayrollPaymentTotals,
  calculatePayrollTotals,
  getPayrollPaymentsForEmployeeMonth,
  getCalendarDays,
  getEmploymentDays,
  getMonthStart,
  getPayrollProratedSalary,
  getPayrollSalaryRate,
  getSalaryOnDate,
  roundMoney,
} from "../lib/hr-payroll";

const router: IRouter = Router();
const adminOnly = requireAdmin;

function getBusinessDate(): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const dateParts = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
}

function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function serializeEmployee(
  row: typeof hrEmployeesTable.$inferSelect,
  salary = Number(row.monthlySalary),
) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    monthlySalary: salary,
    dateOfJoining: row.dateOfJoining,
    lastWorkingDay: row.lastWorkingDay,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializePayment(row: typeof hrSalaryPaymentsTable.$inferSelect) {
  return {
    id: row.id,
    employeeId: row.employeeId,
    month: row.month.slice(0, 7),
    paymentDate: row.paymentDate,
    amount: Number(row.amount),
    paymentType: row.paymentType,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

async function snapshotEmployeePayrollHistory(
  employee: Pick<typeof hrEmployeesTable.$inferSelect, "id" | "monthlySalary" | "dateOfJoining" | "lastWorkingDay">,
): Promise<void> {
  const [payrollRows, paymentRows, increments] = await Promise.all([
    db.select().from(hrPayrollTable).where(eq(hrPayrollTable.employeeId, employee.id)),
    db.select().from(hrSalaryPaymentsTable).where(eq(hrSalaryPaymentsTable.employeeId, employee.id)),
    db
      .select()
      .from(hrSalaryIncrementsTable)
      .where(eq(hrSalaryIncrementsTable.employeeId, employee.id))
      .orderBy(hrSalaryIncrementsTable.effectiveDate),
  ]);

  const payrollMonths = new Set(payrollRows.map((row) => row.month));
  for (const row of payrollRows) {
    if (row.monthlySalarySnapshot != null && row.proratedSalarySnapshot != null) continue;
    const month = row.month.slice(0, 7);
    const monthlySalarySnapshot = getPayrollSalaryRate(
      null,
      Number(employee.monthlySalary),
      increments,
      employee,
      month,
    );
    const proratedSalarySnapshot = calculateEmploymentPay(
      Number(employee.monthlySalary),
      increments,
      employee,
      month,
    ).proratedSalary;
    await db
      .update(hrPayrollTable)
      .set({
        monthlySalarySnapshot: row.monthlySalarySnapshot ?? String(monthlySalarySnapshot),
        proratedSalarySnapshot: row.proratedSalarySnapshot ?? String(proratedSalarySnapshot),
      })
      .where(and(
        eq(hrPayrollTable.id, row.id),
        or(isNull(hrPayrollTable.monthlySalarySnapshot), isNull(hrPayrollTable.proratedSalarySnapshot)),
      ));
  }

  const paymentMonths = new Set(paymentRows.map((row) => row.month));
  for (const monthStart of paymentMonths) {
    if (payrollMonths.has(monthStart)) continue;
    const month = monthStart.slice(0, 7);
    const monthlySalarySnapshot = getPayrollSalaryRate(
      null,
      Number(employee.monthlySalary),
      increments,
      employee,
      month,
    );
    const proratedSalarySnapshot = calculateEmploymentPay(
      Number(employee.monthlySalary),
      increments,
      employee,
      month,
    ).proratedSalary;
    await db
      .insert(hrPayrollTable)
      .values({
        employeeId: employee.id,
        month: monthStart,
        monthlySalarySnapshot: String(monthlySalarySnapshot),
        proratedSalarySnapshot: String(proratedSalarySnapshot),
      })
      .onConflictDoNothing({
        target: [hrPayrollTable.employeeId, hrPayrollTable.month],
      });
  }
}

async function getPayrollRows(month: string) {
  const monthStart = getMonthStart(month);
  const [employees, attendanceRows, paymentRows, salaryIncrements] = await Promise.all([
    db.select().from(hrEmployeesTable).orderBy(hrEmployeesTable.name),
    db.select().from(hrPayrollTable).where(eq(hrPayrollTable.month, monthStart)),
    db
      .select()
      .from(hrSalaryPaymentsTable)
      .where(eq(hrSalaryPaymentsTable.month, monthStart))
      .orderBy(hrSalaryPaymentsTable.paymentDate, hrSalaryPaymentsTable.id),
    db.select().from(hrSalaryIncrementsTable).orderBy(hrSalaryIncrementsTable.effectiveDate),
  ]);

  const attendanceByEmployee = new Map(
    attendanceRows.map((row) => [row.employeeId, row]),
  );
  const paymentsByEmployee = new Map<number, typeof paymentRows>();
  for (const payment of paymentRows) {
    const existing = paymentsByEmployee.get(payment.employeeId) ?? [];
    existing.push(payment);
    paymentsByEmployee.set(payment.employeeId, existing);
  }
  const incrementsByEmployee = new Map<number, typeof salaryIncrements>();
  for (const increment of salaryIncrements) {
    const existing = incrementsByEmployee.get(increment.employeeId) ?? [];
    existing.push(increment);
    incrementsByEmployee.set(increment.employeeId, existing);
  }

  const calendarDays = getCalendarDays(month);
  return Promise.all(
    employees.filter(
      (employee) => {
        const employmentDays = getEmploymentDays(employee, month);
        const employedInPeriod =
          employmentDays > 0 && (employee.isActive || employee.lastWorkingDay !== null);
        return (
          employedInPeriod ||
          attendanceByEmployee.has(employee.id) ||
          paymentsByEmployee.has(employee.id)
        );
      },
    ).map(async (employee) => {
      const attendance = attendanceByEmployee.get(employee.id);
      const absentDays = attendance?.absentDays ?? 0;
      const overtimeHours = Number(attendance?.overtimeHours ?? 0);
      const otherExpenses = roundMoney(Number(attendance?.otherExpenses ?? 0));
      const increments = incrementsByEmployee.get(employee.id) ?? [];
      const monthlySalary = getPayrollSalaryRate(
        attendance?.monthlySalarySnapshot,
        Number(employee.monthlySalary),
        increments,
        employee,
        month,
      );
      const calculatedEmploymentPay = calculateEmploymentPay(
        Number(employee.monthlySalary),
        increments,
        employee,
        month,
      );
      const proratedSalary = getPayrollProratedSalary(
        attendance?.proratedSalarySnapshot,
        calculatedEmploymentPay.proratedSalary,
      );
      if (
        attendance &&
        (attendance.monthlySalarySnapshot == null || attendance.proratedSalarySnapshot == null)
      ) {
        await db
          .update(hrPayrollTable)
          .set({
            monthlySalarySnapshot: attendance.monthlySalarySnapshot ?? String(monthlySalary),
            proratedSalarySnapshot: attendance.proratedSalarySnapshot ?? String(proratedSalary),
          })
          .where(and(
            eq(hrPayrollTable.id, attendance.id),
            or(isNull(hrPayrollTable.monthlySalarySnapshot), isNull(hrPayrollTable.proratedSalarySnapshot)),
          ));
      }
      const employmentDays = getEmploymentDays(employee, month);
      const payrollTotals = calculatePayrollTotals({
        monthlySalary,
        proratedSalary,
        absentDays,
        employmentDays,
        overtimeHours,
        otherExpenses,
      });
      const matchingPaymentRows = getPayrollPaymentsForEmployeeMonth(
        paymentsByEmployee.get(employee.id) ?? [],
        employee.id,
        month,
      );
      const payments = matchingPaymentRows.map(serializePayment);
      const { paidTotal, balanceDue } = calculatePayrollPaymentTotals(
        payrollTotals.totalPayable,
        matchingPaymentRows,
      );

      return {
        employeeId: employee.id,
        name: employee.name,
        phone: employee.phone,
        monthlySalary,
        month,
        calendarDays,
        employmentDays,
        dateOfJoining: employee.dateOfJoining,
        lastWorkingDay: employee.lastWorkingDay,
        absentDays,
        overtimeHours,
        ...payrollTotals,
        paidTotal,
        balanceDue,
        isActive: employee.isActive,
        payments,
      };
    }),
  );
}

router.get("/hr/employees", adminOnly, async (_req, res): Promise<void> => {
  const [rows, increments] = await Promise.all([
    db.select().from(hrEmployeesTable).orderBy(hrEmployeesTable.name),
    db.select().from(hrSalaryIncrementsTable).orderBy(hrSalaryIncrementsTable.effectiveDate),
  ]);
  const incrementsByEmployee = new Map<number, typeof increments>();
  for (const increment of increments) {
    const existing = incrementsByEmployee.get(increment.employeeId) ?? [];
    existing.push(increment);
    incrementsByEmployee.set(increment.employeeId, existing);
  }
  const today = getBusinessDate();
  const response = rows
    .sort((a, b) => Number(b.isActive) - Number(a.isActive))
    .map((row) => serializeEmployee(
      row,
      getSalaryOnDate(
        Number(row.monthlySalary),
        incrementsByEmployee.get(row.id) ?? [],
        today,
      ),
    ));
  res.json(GetHrEmployeesResponse.parse(response));
});

router.post("/hr/employees", adminOnly, async (req, res): Promise<void> => {
  const parsed = CreateHrEmployeeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid employee data" });
    return;
  }

  const name = parsed.data.name.trim();
  if (!name) {
    res.status(400).json({ error: "Employee name is required" });
    return;
  }

  const dateOfJoining = req.body?.dateOfJoining;
  const lastWorkingDay = req.body?.lastWorkingDay ?? null;
  if (!isValidDateOnly(dateOfJoining)) {
    res.status(400).json({ error: "Date of joining must be a valid YYYY-MM-DD date" });
    return;
  }
  if (lastWorkingDay !== null && !isValidDateOnly(lastWorkingDay)) {
    res.status(400).json({ error: "Last working day must be a valid YYYY-MM-DD date" });
    return;
  }
  if (lastWorkingDay && lastWorkingDay < dateOfJoining) {
    res.status(400).json({ error: "Last working day cannot be before the date of joining" });
    return;
  }

  const [row] = await db
    .insert(hrEmployeesTable)
    .values({
      name,
      phone: parsed.data.phone?.trim() || null,
      monthlySalary: String(parsed.data.monthlySalary),
      dateOfJoining,
      lastWorkingDay,
    })
    .returning();

  res.status(201).json(CreateHrEmployeeResponse.parse(serializeEmployee(row)));
});

router.get("/hr/salary-increments", adminOnly, async (_req, res): Promise<void> => {
  const [rows, employees] = await Promise.all([
    db.select().from(hrSalaryIncrementsTable).orderBy(hrSalaryIncrementsTable.effectiveDate),
    db.select({ id: hrEmployeesTable.id, name: hrEmployeesTable.name }).from(hrEmployeesTable),
  ]);
  const namesById = new Map(employees.map((employee) => [employee.id, employee.name]));
  const response = rows.map((row) => ({
    id: row.id,
    employeeId: row.employeeId,
    employeeName: namesById.get(row.employeeId) ?? "Employee",
    effectiveDate: row.effectiveDate,
    monthlySalary: Number(row.monthlySalary),
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  }));
  res.json(GetHrSalaryIncrementsResponse.parse(response));
});

router.post("/hr/salary-increments", adminOnly, async (req, res): Promise<void> => {
  const parsed = CreateHrSalaryIncrementBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid salary increment" });
    return;
  }
  const effectiveDate = req.body?.effectiveDate;
  if (!isValidDateOnly(effectiveDate)) {
    res.status(400).json({ error: "Effective date must be a valid YYYY-MM-DD date" });
    return;
  }
  const [employee] = await db
    .select()
    .from(hrEmployeesTable)
    .where(eq(hrEmployeesTable.id, parsed.data.employeeId))
    .limit(1);
  if (!employee) {
    res.status(404).json({ error: "Employee not found" });
    return;
  }
  if (!employee.isActive) {
    res.status(400).json({ error: "Salary increments can only be scheduled for active employees" });
    return;
  }
  if (employee.dateOfJoining && effectiveDate < employee.dateOfJoining) {
    res.status(400).json({ error: "Increment date cannot be before the date of joining" });
    return;
  }
  if (employee.lastWorkingDay && effectiveDate > employee.lastWorkingDay) {
    res.status(400).json({ error: "Increment date cannot be after the last working day" });
    return;
  }

  const increments = await db
    .select()
    .from(hrSalaryIncrementsTable)
    .where(eq(hrSalaryIncrementsTable.employeeId, employee.id))
    .orderBy(hrSalaryIncrementsTable.effectiveDate);
  if (increments.some((increment) => increment.effectiveDate === effectiveDate)) {
    res.status(409).json({ error: "An increment is already scheduled for this date" });
    return;
  }
  const previousRate = getSalaryOnDate(
    Number(employee.monthlySalary),
    increments,
    new Date(Date.parse(`${effectiveDate}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10),
  );
  const nextIncrement = increments.find((increment) => increment.effectiveDate > effectiveDate);
  if (parsed.data.monthlySalary <= previousRate) {
    res.status(400).json({ error: `New monthly salary must be greater than the current rate of ₹${previousRate}` });
    return;
  }
  if (nextIncrement && parsed.data.monthlySalary >= Number(nextIncrement.monthlySalary)) {
    res.status(400).json({ error: "The new salary must remain below any later scheduled increment" });
    return;
  }

  await snapshotEmployeePayrollHistory(employee);
  const [row] = await db
    .insert(hrSalaryIncrementsTable)
    .values({
      employeeId: employee.id,
      effectiveDate,
      monthlySalary: String(parsed.data.monthlySalary),
      note: parsed.data.note?.trim() || null,
    })
    .returning();
  res.status(201).json(CreateHrSalaryIncrementResponse.parse({
    id: row.id,
    employeeId: row.employeeId,
    employeeName: employee.name,
    effectiveDate: row.effectiveDate,
    monthlySalary: Number(row.monthlySalary),
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  }));
});

router.patch("/hr/salary-increments/:id", adminOnly, async (req, res): Promise<void> => {
  const params = UpdateHrSalaryIncrementParams.safeParse(req.params);
  if (!params.success || !Number.isSafeInteger(params.data.id) || params.data.id <= 0) {
    res.status(400).json({ error: "Invalid salary increment id" });
    return;
  }
  const parsed = UpdateHrSalaryIncrementBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid salary increment" });
    return;
  }
  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: "Provide a salary, effective date, or note to update" });
    return;
  }
  const [existing] = await db
    .select()
    .from(hrSalaryIncrementsTable)
    .where(eq(hrSalaryIncrementsTable.id, params.data.id))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Salary increment not found" });
    return;
  }

  const rawEffectiveDate: unknown = req.body?.effectiveDate;
  const effectiveDate =
    rawEffectiveDate === undefined ? existing.effectiveDate : rawEffectiveDate;
  const monthlySalary = parsed.data.monthlySalary ?? Number(existing.monthlySalary);
  if (!isValidDateOnly(effectiveDate)) {
    res.status(400).json({ error: "Effective date must be a valid YYYY-MM-DD date" });
    return;
  }
  const [employee] = await db
    .select()
    .from(hrEmployeesTable)
    .where(eq(hrEmployeesTable.id, existing.employeeId))
    .limit(1);
  if (!employee) {
    res.status(404).json({ error: "Employee not found" });
    return;
  }
  if (employee.dateOfJoining && effectiveDate < employee.dateOfJoining) {
    res.status(400).json({ error: "Increment date cannot be before the date of joining" });
    return;
  }
  if (employee.lastWorkingDay && effectiveDate > employee.lastWorkingDay) {
    res.status(400).json({ error: "Increment date cannot be after the last working day" });
    return;
  }

  const otherIncrements = await db
    .select()
    .from(hrSalaryIncrementsTable)
    .where(eq(hrSalaryIncrementsTable.employeeId, employee.id))
    .orderBy(hrSalaryIncrementsTable.effectiveDate);
  const increments = otherIncrements.filter((increment) => increment.id !== existing.id);
  if (increments.some((increment) => increment.effectiveDate === effectiveDate)) {
    res.status(409).json({ error: "An increment is already scheduled for this date" });
    return;
  }

  const update: {
    effectiveDate: string;
    monthlySalary: string;
    note?: string | null;
  } = {
    effectiveDate,
    monthlySalary: String(monthlySalary),
  };
  if (parsed.data.note !== undefined) update.note = parsed.data.note?.trim() || null;
  const [row] = await db
    .update(hrSalaryIncrementsTable)
    .set(update)
    .where(eq(hrSalaryIncrementsTable.id, existing.id))
    .returning();
  res.json(UpdateHrSalaryIncrementResponse.parse({
    id: row.id,
    employeeId: row.employeeId,
    employeeName: employee.name,
    effectiveDate: row.effectiveDate,
    monthlySalary: Number(row.monthlySalary),
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  }));
});

router.delete("/hr/salary-increments/:id", adminOnly, async (req, res): Promise<void> => {
  const params = DeleteHrSalaryIncrementParams.safeParse(req.params);
  if (!params.success || !Number.isSafeInteger(params.data.id) || params.data.id <= 0) {
    res.status(400).json({ error: "Invalid salary increment id" });
    return;
  }
  const [increment] = await db
    .select()
    .from(hrSalaryIncrementsTable)
    .where(eq(hrSalaryIncrementsTable.id, params.data.id))
    .limit(1);
  if (!increment) {
    res.status(404).json({ error: "Salary increment not found" });
    return;
  }
  if (increment.effectiveDate < getBusinessDate()) {
    res.status(400).json({ error: "An effective increment cannot be removed because it protects prior payroll history" });
    return;
  }
  const [employee] = await db
    .select()
    .from(hrEmployeesTable)
    .where(eq(hrEmployeesTable.id, increment.employeeId))
    .limit(1);
  if (employee) {
    await snapshotEmployeePayrollHistory(employee);
  }
  await db.delete(hrSalaryIncrementsTable).where(eq(hrSalaryIncrementsTable.id, increment.id));
  res.status(204).end();
});

router.patch("/hr/employees/:id", adminOnly, async (req, res): Promise<void> => {
  const params = UpdateHrEmployeeParams.safeParse(req.params);
  if (!params.success || !Number.isSafeInteger(params.data.id) || params.data.id <= 0) {
    res.status(400).json({ error: "Invalid employee id" });
    return;
  }

  const parsed = UpdateHrEmployeeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid employee data" });
    return;
  }
  if (req.body?.monthlySalary !== undefined) {
    res.status(400).json({ error: "Use a dated salary increment to change an employee's salary" });
    return;
  }
  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: "At least one employee field is required" });
    return;
  }
  if (parsed.data.name !== undefined && !parsed.data.name.trim()) {
    res.status(400).json({ error: "Employee name is required" });
    return;
  }

  const rawDateOfJoining = req.body?.dateOfJoining;
  const rawLastWorkingDay = req.body?.lastWorkingDay;
  if (
    rawDateOfJoining !== undefined &&
    rawDateOfJoining !== null &&
    !isValidDateOnly(rawDateOfJoining)
  ) {
    res.status(400).json({ error: "Date of joining must be a valid YYYY-MM-DD date" });
    return;
  }
  if (
    rawLastWorkingDay !== undefined &&
    rawLastWorkingDay !== null &&
    !isValidDateOnly(rawLastWorkingDay)
  ) {
    res.status(400).json({ error: "Last working day must be a valid YYYY-MM-DD date" });
    return;
  }

  const [currentEmployee] = await db
    .select()
    .from(hrEmployeesTable)
    .where(eq(hrEmployeesTable.id, params.data.id))
    .limit(1);
  if (!currentEmployee) {
    res.status(404).json({ error: "Employee not found" });
    return;
  }
  const nextDateOfJoining =
    rawDateOfJoining === undefined ? currentEmployee.dateOfJoining : rawDateOfJoining;
  const nextLastWorkingDay =
    rawLastWorkingDay === undefined ? currentEmployee.lastWorkingDay : rawLastWorkingDay;
  if (nextDateOfJoining && nextLastWorkingDay && nextLastWorkingDay < nextDateOfJoining) {
    res.status(400).json({ error: "Last working day cannot be before the date of joining" });
    return;
  }
  if (rawDateOfJoining !== undefined || rawLastWorkingDay !== undefined) {
    const scheduledIncrements = await db
      .select({ effectiveDate: hrSalaryIncrementsTable.effectiveDate })
      .from(hrSalaryIncrementsTable)
      .where(eq(hrSalaryIncrementsTable.employeeId, currentEmployee.id));
    const conflictingIncrement = scheduledIncrements.find((increment) =>
      (nextDateOfJoining && increment.effectiveDate < nextDateOfJoining) ||
      (nextLastWorkingDay && increment.effectiveDate > nextLastWorkingDay),
    );
    if (conflictingIncrement) {
      res.status(400).json({
        error: "Update or cancel the scheduled increment before changing these employment dates",
      });
      return;
    }
  }

  const updates: Partial<typeof hrEmployeesTable.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (parsed.data.name !== undefined) updates.name = parsed.data.name.trim();
  if (parsed.data.phone !== undefined) updates.phone = parsed.data.phone?.trim() || null;
  if (rawDateOfJoining !== undefined) updates.dateOfJoining = rawDateOfJoining;
  if (rawLastWorkingDay !== undefined) updates.lastWorkingDay = rawLastWorkingDay;
  if (parsed.data.isActive !== undefined) updates.isActive = parsed.data.isActive;

  const [row] = await db
    .update(hrEmployeesTable)
    .set(updates)
    .where(eq(hrEmployeesTable.id, params.data.id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Employee not found" });
    return;
  }

  const increments = await db
    .select()
    .from(hrSalaryIncrementsTable)
    .where(eq(hrSalaryIncrementsTable.employeeId, row.id))
    .orderBy(hrSalaryIncrementsTable.effectiveDate);
  res.json(UpdateHrEmployeeResponse.parse(serializeEmployee(
    row,
    getSalaryOnDate(Number(row.monthlySalary), increments, getBusinessDate()),
  )));
});

router.get("/hr/payroll", adminOnly, async (req, res): Promise<void> => {
  const parsed = GetHrPayrollQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "month must use YYYY-MM format" });
    return;
  }
  const rows = await getPayrollRows(parsed.data.month);
  res.json(GetHrPayrollResponse.parse(rows));
});

router.put("/hr/payroll/:employeeId", adminOnly, async (req, res): Promise<void> => {
  const params = UpsertHrPayrollParams.safeParse(req.params);
  if (!params.success || !Number.isSafeInteger(params.data.employeeId) || params.data.employeeId <= 0) {
    res.status(400).json({ error: "Invalid employee id" });
    return;
  }

  const parsed = UpsertHrPayrollBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid payroll data" });
    return;
  }
  if (!Number.isInteger(parsed.data.absentDays)) {
    res.status(400).json({ error: "Absent days must be a whole number" });
    return;
  }

  if (parsed.data.overtimeHours > 744) {
    res.status(400).json({ error: "Overtime hours cannot exceed 744 in one month" });
    return;
  }

  const [employee] = await db
    .select({
      id: hrEmployeesTable.id,
      monthlySalary: hrEmployeesTable.monthlySalary,
      dateOfJoining: hrEmployeesTable.dateOfJoining,
      lastWorkingDay: hrEmployeesTable.lastWorkingDay,
    })
    .from(hrEmployeesTable)
    .where(eq(hrEmployeesTable.id, params.data.employeeId))
    .limit(1);
  if (!employee) {
    res.status(404).json({ error: "Employee not found" });
    return;
  }

  const employmentDays = getEmploymentDays(employee, parsed.data.month);
  if (parsed.data.absentDays > employmentDays) {
    res.status(400).json({
      error: `Absent days cannot exceed ${employmentDays} employed days in this month`,
    });
    return;
  }

  const monthStart = getMonthStart(parsed.data.month);
  const [existingPayroll] = await db
    .select({
      monthlySalarySnapshot: hrPayrollTable.monthlySalarySnapshot,
      proratedSalarySnapshot: hrPayrollTable.proratedSalarySnapshot,
    })
    .from(hrPayrollTable)
    .where(and(
      eq(hrPayrollTable.employeeId, employee.id),
      eq(hrPayrollTable.month, monthStart),
    ))
    .limit(1);
  const increments = await db
    .select()
    .from(hrSalaryIncrementsTable)
    .where(eq(hrSalaryIncrementsTable.employeeId, employee.id))
    .orderBy(hrSalaryIncrementsTable.effectiveDate);
  const monthlySalarySnapshot = getPayrollSalaryRate(
    existingPayroll?.monthlySalarySnapshot,
    Number(employee.monthlySalary),
    increments,
    employee,
    parsed.data.month,
  );
  const calculatedEmploymentPay = calculateEmploymentPay(
    Number(employee.monthlySalary),
    increments,
    employee,
    parsed.data.month,
  );
  const proratedSalarySnapshot = getPayrollProratedSalary(
    existingPayroll?.proratedSalarySnapshot,
    calculatedEmploymentPay.proratedSalary,
  );
  await db
    .insert(hrPayrollTable)
    .values({
      employeeId: employee.id,
      month: monthStart,
      monthlySalarySnapshot: String(monthlySalarySnapshot),
      proratedSalarySnapshot: String(proratedSalarySnapshot),
      absentDays: parsed.data.absentDays,
      overtimeHours: String(parsed.data.overtimeHours),
      otherExpenses: String(roundMoney(parsed.data.otherExpenses)),
    })
    .onConflictDoUpdate({
      target: [hrPayrollTable.employeeId, hrPayrollTable.month],
      set: {
        absentDays: parsed.data.absentDays,
        overtimeHours: String(parsed.data.overtimeHours),
        otherExpenses: String(roundMoney(parsed.data.otherExpenses)),
        updatedAt: new Date(),
      },
    });

  const row = (await getPayrollRows(parsed.data.month)).find(
    (item) => item.employeeId === employee.id,
  );
  if (!row) {
    res.status(500).json({ error: "Payroll row could not be loaded after saving" });
    return;
  }
  res.json(UpsertHrPayrollResponse.parse(row));
});

router.post("/hr/salary-payments", adminOnly, async (req, res): Promise<void> => {
  const parsed = CreateHrSalaryPaymentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid salary payment" });
    return;
  }

  const paymentDate = req.body?.paymentDate;
  if (!isValidDateOnly(paymentDate)) {
    res.status(400).json({ error: "Payment date must be a valid YYYY-MM-DD date" });
    return;
  }
  if (paymentDate.slice(0, 7) !== parsed.data.month) {
    res.status(400).json({ error: "Payment date must be within the selected payroll month" });
    return;
  }

  const [employee] = await db
    .select()
    .from(hrEmployeesTable)
    .where(eq(hrEmployeesTable.id, parsed.data.employeeId))
    .limit(1);
  if (!employee) {
    res.status(404).json({ error: "Employee not found" });
    return;
  }

  await snapshotEmployeePayrollHistory(employee);
  const increments = await db
    .select()
    .from(hrSalaryIncrementsTable)
    .where(eq(hrSalaryIncrementsTable.employeeId, employee.id))
    .orderBy(hrSalaryIncrementsTable.effectiveDate);
  const paymentMonthPay = calculateEmploymentPay(
    Number(employee.monthlySalary),
    increments,
    employee,
    parsed.data.month,
  );
  await db
    .insert(hrPayrollTable)
    .values({
      employeeId: employee.id,
      month: getMonthStart(parsed.data.month),
      monthlySalarySnapshot: String(paymentMonthPay.monthlySalary),
      proratedSalarySnapshot: String(paymentMonthPay.proratedSalary),
    })
    .onConflictDoNothing({
      target: [hrPayrollTable.employeeId, hrPayrollTable.month],
    });
  const [row] = await db
    .insert(hrSalaryPaymentsTable)
    .values({
      employeeId: employee.id,
      month: getMonthStart(parsed.data.month),
      paymentDate,
      amount: String(parsed.data.amount),
      paymentType: parsed.data.paymentType,
      note: parsed.data.note?.trim() || null,
    })
    .returning();

  res.status(201).json(CreateHrSalaryPaymentResponse.parse(serializePayment(row)));
});

export default router;
