import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { db, crmCustomersTable, crmCommunicationsTable } from "@workspace/db";
import { requireRole, parseId } from "../middlewares/auth";

const router: IRouter = Router();
const canRead  = requireRole("admin", "production", "accounts", "sales");
const canWrite = requireRole("admin", "sales");

const ALLOWED_CUSTOMER = new Set([
  "companyName","contact1Name","contact1Phone","contact2Name","contact2Phone",
  "location","address","requirements","status","followUpDate","noFollowUp",
]);

function serializeCustomer(r: typeof crmCustomersTable.$inferSelect) {
  return {
    id: r.id,
    companyName: r.companyName,
    contact1Name: r.contact1Name,
    contact1Phone: r.contact1Phone,
    contact2Name: r.contact2Name,
    contact2Phone: r.contact2Phone,
    location: r.location,
    address: r.address,
    requirements: r.requirements,
    status: r.status,
    followUpDate: r.followUpDate ?? null,
    noFollowUp: r.noFollowUp,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function serializeComm(r: typeof crmCommunicationsTable.$inferSelect) {
  return {
    id: r.id,
    customerId: r.customerId,
    date: r.date,
    notes: r.notes,
    createdAt: r.createdAt.toISOString(),
  };
}

// ── Customers ──────────────────────────────────────────────────────────────────

router.get("/crm/customers", canRead, async (_req, res): Promise<void> => {
  const rows = await db.select().from(crmCustomersTable).orderBy(desc(crmCustomersTable.updatedAt));
  res.json(rows.map(serializeCustomer));
});

router.post("/crm/customers", canWrite, async (req, res): Promise<void> => {
  const { companyName, contact1Name, contact1Phone, contact2Name, contact2Phone,
          location, address, requirements, status, followUpDate, noFollowUp } = req.body;
  if (!companyName?.trim()) { res.status(400).json({ error: "companyName required" }); return; }
  if (noFollowUp !== undefined && typeof noFollowUp !== "boolean") {
    res.status(400).json({ error: "noFollowUp must be a boolean" });
    return;
  }
  const [row] = await db.insert(crmCustomersTable).values({
    companyName: companyName.trim(),
    contact1Name: contact1Name?.trim() || null,
    contact1Phone: contact1Phone?.trim() || null,
    contact2Name: contact2Name?.trim() || null,
    contact2Phone: contact2Phone?.trim() || null,
    location: location?.trim() || null,
    address: address?.trim() || null,
    requirements: requirements?.trim() || null,
    status: status ?? "Cold",
    followUpDate: noFollowUp ? null : (followUpDate?.trim() || null),
    noFollowUp: noFollowUp ?? false,
  }).returning();
  res.status(201).json(serializeCustomer(row));
});

router.patch("/crm/customers/:id", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (req.body?.noFollowUp !== undefined && typeof req.body.noFollowUp !== "boolean") {
    res.status(400).json({ error: "noFollowUp must be a boolean" });
    return;
  }
  for (const [k, v] of Object.entries(req.body)) {
    if (ALLOWED_CUSTOMER.has(k)) updates[k] = v;
  }
  if (updates.noFollowUp === true) {
    updates.followUpDate = null;
  } else if (typeof updates.followUpDate === "string" && updates.followUpDate.trim()) {
    updates.noFollowUp = false;
  }
  const [row] = await db.update(crmCustomersTable).set(updates).where(eq(crmCustomersTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(serializeCustomer(row));
});

router.delete("/crm/customers/:id", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(crmCommunicationsTable).where(eq(crmCommunicationsTable.customerId, id));
  await db.delete(crmCustomersTable).where(eq(crmCustomersTable.id, id));
  res.json({ ok: true });
});

// ── Communications ─────────────────────────────────────────────────────────────

router.get("/crm/customers/:id/communications", canRead, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const rows = await db.select().from(crmCommunicationsTable)
    .where(eq(crmCommunicationsTable.customerId, id))
    .orderBy(desc(crmCommunicationsTable.date));
  res.json(rows.map(serializeComm));
});

router.post("/crm/customers/:id/communications", canWrite, async (req, res): Promise<void> => {
  const id = parseId(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const { date, notes } = req.body;
  if (!date || !notes?.trim()) { res.status(400).json({ error: "date and notes required" }); return; }
  const [row] = await db.insert(crmCommunicationsTable).values({
    customerId: id, date, notes: notes.trim(),
  }).returning();
  // bump updatedAt on parent
  await db.update(crmCustomersTable).set({ updatedAt: new Date() }).where(eq(crmCustomersTable.id, id));
  res.status(201).json(serializeComm(row));
});

router.patch("/crm/customers/:customerId/communications/:commId", canWrite, async (req, res): Promise<void> => {
  const customerId = parseId(req.params.customerId);
  const commId = parseId(req.params.commId);
  if (!customerId || !commId) { res.status(400).json({ error: "Invalid id" }); return; }
  const { date, notes } = req.body;
  const updates: Record<string, unknown> = {};
  if (date) updates.date = date;
  if (notes?.trim()) updates.notes = notes.trim();
  const [row] = await db.update(crmCommunicationsTable).set(updates)
    .where(eq(crmCommunicationsTable.id, commId)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(serializeComm(row));
});

router.delete("/crm/customers/:customerId/communications/:commId", canWrite, async (req, res): Promise<void> => {
  const commId = parseId(req.params.commId);
  if (!commId) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(crmCommunicationsTable).where(eq(crmCommunicationsTable.id, commId));
  res.json({ ok: true });
});

export default router;
