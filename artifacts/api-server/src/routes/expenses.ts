import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, expensesTable } from "@workspace/db";
import { requireRole, parseId } from "../middlewares/auth";

const router: IRouter = Router();
const canAccess = requireRole("admin", "accounts");

function serialize(r: typeof expensesTable.$inferSelect) {
  return {
    id: r.id,
    date: r.date,
    category: r.category,
    company: r.company,
    invNo: r.invNo,
    description: r.description,
    amount: Number(r.amount),
    paidBy: r.paidBy,
    remarks: r.remarks,
    createdAt: r.createdAt.toISOString(),
  };
}

const ALLOWED = new Set(["date","category","company","invNo","description","amount","paidBy","remarks"]);

router.get("/expenses/summary", canAccess, async (_req, res): Promise<void> => {
  const rows = await db.select().from(expensesTable);
  const summary: Record<string, number> = {};
  for (const r of rows) {
    summary[r.category] = (summary[r.category] || 0) + Number(r.amount);
  }
  res.json(Object.entries(summary).map(([category, total]) => ({ category, total, month: null })));
});

router.get("/expenses", canAccess, async (req, res): Promise<void> => {
  const { category, month } = req.query;
  const rows = await db.select().from(expensesTable).orderBy(expensesTable.date);
  let filtered = rows;
  if (category && typeof category === "string") {
    filtered = filtered.filter(r => r.category === category);
  }
  if (month && typeof month === "string") {
    filtered = filtered.filter(r => r.date.startsWith(month));
  }
  res.json(filtered.map(serialize));
});

router.post("/expenses", canAccess, async (req, res): Promise<void> => {
  const { date, category, company, invNo, description, amount, paidBy, remarks } = req.body;
  if (!date || !category || amount == null) {
    res.status(400).json({ error: "date, category, amount required" });
    return;
  }
  const [row] = await db.insert(expensesTable).values({
    date, category,
    company: company ?? null,
    invNo: invNo ?? null,
    description: description ?? null,
    amount: String(amount),
    paidBy: paidBy ?? null,
    remarks: remarks ?? null,
  }).returning();
  res.status(201).json(serialize(row));
});

router.patch("/expenses/:id", canAccess, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.body)) {
    if (!ALLOWED.has(k)) continue;
    updates[k] = k === "amount" && v != null ? String(v) : v;
  }
  const [row] = await db.update(expensesTable).set(updates).where(eq(expensesTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(serialize(row));
});

router.delete("/expenses/:id", canAccess, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(expensesTable).where(eq(expensesTable.id, id));
  res.sendStatus(204);
});

export default router;
