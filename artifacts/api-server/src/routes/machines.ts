import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import { db, machinesTable, machineBomTable, machineExpensesTable, sparePartsTable, usersTable } from "@workspace/db";
import { requireRole, parseId } from "../middlewares/auth";

const router: IRouter = Router();
const canRead  = requireRole("admin", "production", "accounts", "sales");
const canWrite = requireRole("admin", "production");

function serializeMachine(r: typeof machinesTable.$inferSelect) {
  return {
    id: r.id,
    machineName: r.machineName,
    machineType: r.machineType,
    model: r.model,
    description: r.description,
    status: r.status,
    notes: r.notes,
    createdBy: r.createdBy,
    createdAt: r.createdAt.toISOString(),
  };
}

const ALLOWED = new Set(["machineName","machineType","model","description","status","notes","createdBy"]);

// ---- Machine CRUD ----
router.get("/machines", canRead, async (_req, res): Promise<void> => {
  const rows = await db.select().from(machinesTable).orderBy(machinesTable.createdAt);
  res.json(rows.map(serializeMachine));
});

router.post("/machines", canWrite, async (req, res): Promise<void> => {
  const { machineName, machineType, model, description, notes } = req.body;
  if (!machineName) { res.status(400).json({ error: "machineName required" }); return; }
  // Look up creator name from DB using session userId
  let createdBy: string | null = null;
  if (req.session.userId) {
    const users = await db.select({ name: usersTable.name }).from(usersTable).where(eq(usersTable.id, req.session.userId));
    createdBy = users[0]?.name ?? null;
  }
  const [row] = await db.insert(machinesTable).values({
    machineName,
    machineType: machineType ?? null,
    model: model ?? null,
    description: description ?? null,
    status: "Active",
    notes: notes ?? null,
    createdBy,
  }).returning();
  res.status(201).json(serializeMachine(row));
});

router.patch("/machines/:id", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.body)) {
    if (ALLOWED.has(k)) updates[k] = v;
  }
  const [row] = await db.update(machinesTable).set(updates).where(eq(machinesTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(serializeMachine(row));
});

// ---- Clone machine (copy BOM + expenses) ----
router.post("/machines/:id/clone", canWrite, async (req, res): Promise<void> => {
  const sourceId = parseId(req.params.id);
  if (!sourceId) { res.status(400).json({ error: "Invalid id" }); return; }

  // Fetch the source machine
  const [source] = await db.select().from(machinesTable).where(eq(machinesTable.id, sourceId));
  if (!source) { res.status(404).json({ error: "Machine not found" }); return; }

  const { machineName, machineType, model, description, notes } = req.body;
  if (!machineName || !String(machineName).trim()) {
    res.status(400).json({ error: "machineName required" }); return;
  }

  // Resolve creator name from session
  let createdBy: string | null = null;
  if (req.session.userId) {
    const users = await db.select({ name: usersTable.name }).from(usersTable).where(eq(usersTable.id, req.session.userId));
    createdBy = users[0]?.name ?? null;
  }

  // Create new machine
  const [newMachine] = await db.insert(machinesTable).values({
    machineName: String(machineName).trim(),
    machineType: machineType !== undefined ? machineType : source.machineType,
    model: model !== undefined ? model : source.model,
    description: description !== undefined ? description : source.description,
    status: "Active",
    notes: notes !== undefined ? notes : source.notes,
    createdBy,
  }).returning();

  // Copy BOM rows
  const sourceBom = await db.select().from(machineBomTable).where(eq(machineBomTable.machineId, sourceId));
  if (sourceBom.length > 0) {
    await db.insert(machineBomTable).values(
      sourceBom.map(row => ({ machineId: newMachine.id, sparePartId: row.sparePartId, qty: row.qty }))
    );
  }

  // Copy expense rows
  const sourceExpenses = await db.select().from(machineExpensesTable).where(eq(machineExpensesTable.machineId, sourceId));
  if (sourceExpenses.length > 0) {
    await db.insert(machineExpensesTable).values(
      sourceExpenses.map(row => ({ machineId: newMachine.id, name: row.name, amount: row.amount }))
    );
  }

  res.status(201).json(serializeMachine(newMachine));
});

router.delete("/machines/:id", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  // Cascade delete BOM and expenses
  await db.delete(machineBomTable).where(eq(machineBomTable.machineId, id));
  await db.delete(machineExpensesTable).where(eq(machineExpensesTable.machineId, id));
  await db.delete(machinesTable).where(eq(machinesTable.id, id));
  res.sendStatus(204);
});

// ---- Machine BOM ----
router.get("/machines/:id/bom", canRead, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }

  const rows = await db
    .select({
      id: machineBomTable.id,
      machineId: machineBomTable.machineId,
      sparePartId: machineBomTable.sparePartId,
      qty: machineBomTable.qty,
      partName: sparePartsTable.partName,
      unit: sparePartsTable.unit,
      rate: sparePartsTable.rate,
      gstPercent: sparePartsTable.gstPercent,
      inStock: sparePartsTable.inStock,
    })
    .from(machineBomTable)
    .innerJoin(sparePartsTable, eq(machineBomTable.sparePartId, sparePartsTable.id))
    .where(eq(machineBomTable.machineId, id));

  res.json(rows.map(r => ({
    id: r.id,
    machineId: r.machineId,
    sparePartId: r.sparePartId,
    qty: r.qty,
    partName: r.partName,
    unit: r.unit,
    rate: r.rate,
    gstPercent: r.gstPercent,
    inStock: r.inStock,
    lineCost: Number(r.qty) * Number(r.rate) * (1 + Number(r.gstPercent) / 100),
  })));
});

router.post("/machines/:id/bom", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const { sparePartId, qty } = req.body;
  if (!sparePartId) { res.status(400).json({ error: "sparePartId required" }); return; }
  const qtyNum = Number(qty ?? 1);
  if (!Number.isFinite(qtyNum) || qtyNum <= 0) { res.status(400).json({ error: "qty must be a positive number" }); return; }

  // Check if this part is already in the BOM
  const existing = await db
    .select({ id: machineBomTable.id })
    .from(machineBomTable)
    .where(and(eq(machineBomTable.machineId, id), eq(machineBomTable.sparePartId, Number(sparePartId))));
  if (existing.length > 0) {
    res.status(409).json({ error: "Part already in BOM — use PATCH to update qty" });
    return;
  }

  const [row] = await db.insert(machineBomTable).values({
    machineId: id,
    sparePartId: Number(sparePartId),
    qty: String(qty ?? 1),
  }).returning();

  // Return full row with spare part data
  const part = await db.select().from(sparePartsTable).where(eq(sparePartsTable.id, row.sparePartId));
  const p = part[0];
  res.status(201).json({
    id: row.id,
    machineId: row.machineId,
    sparePartId: row.sparePartId,
    qty: row.qty,
    partName: p?.partName ?? "",
    unit: p?.unit ?? "pcs",
    rate: p?.rate ?? "0",
    gstPercent: p?.gstPercent ?? "0",
    inStock: p?.inStock ?? "0",
    lineCost: Number(row.qty) * Number(p?.rate ?? 0) * (1 + Number(p?.gstPercent ?? 0) / 100),
  });
});

router.patch("/machines/:id/bom/:bomId", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  const bomId = parseId(req.params.bomId);
  if (!id || !bomId) { res.status(400).json({ error: "Invalid id" }); return; }
  const { qty } = req.body;
  const qtyNum = Number(qty);
  if (qty === undefined || !Number.isFinite(qtyNum) || qtyNum <= 0) {
    res.status(400).json({ error: "qty must be a positive number" }); return;
  }

  const [row] = await db
    .update(machineBomTable)
    .set({ qty: String(qty) })
    .where(and(eq(machineBomTable.id, bomId), eq(machineBomTable.machineId, id)))
    .returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json({ id: row.id, qty: row.qty });
});

router.delete("/machines/:id/bom/:bomId", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  const bomId = parseId(req.params.bomId);
  if (!id || !bomId) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(machineBomTable).where(and(eq(machineBomTable.id, bomId), eq(machineBomTable.machineId, id)));
  res.sendStatus(204);
});

// ---- Machine Expenses ----
router.get("/machines/:id/expenses", canRead, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const rows = await db
    .select()
    .from(machineExpensesTable)
    .where(eq(machineExpensesTable.machineId, id));
  res.json(rows.map(r => ({ id: r.id, machineId: r.machineId, name: r.name, amount: r.amount })));
});

// Replace all expenses for a machine
router.put("/machines/:id/expenses", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const { expenses } = req.body as { expenses: Array<{ name: string; amount: string | number }> };
  if (!Array.isArray(expenses)) { res.status(400).json({ error: "expenses array required" }); return; }

  // Filter out blank-name entries, delete existing and re-insert
  const valid = expenses.filter(e => e.name && e.name.trim().length > 0);
  await db.delete(machineExpensesTable).where(eq(machineExpensesTable.machineId, id));
  if (valid.length > 0) {
    await db.insert(machineExpensesTable).values(
      valid.map(e => ({ machineId: id, name: e.name.trim(), amount: String(Number(e.amount) || 0) }))
    );
  }
  const rows = await db.select().from(machineExpensesTable).where(eq(machineExpensesTable.machineId, id));
  res.json(rows.map(r => ({ id: r.id, machineId: r.machineId, name: r.name, amount: r.amount })));
});

export default router;
