import { Router, type IRouter } from "express";
import { db, rolePermissionsTable } from "@workspace/db";
import { requireAuth, requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

// Default permissions — mirrors the MODULES definition in Shell.tsx
const DEFAULT_PERMISSIONS: { role: string; moduleId: string }[] = [
  { role: "admin",      moduleId: "dashboard" },
  { role: "accounts",   moduleId: "dashboard" },
  { role: "admin",      moduleId: "spare-parts" },
  { role: "production", moduleId: "spare-parts" },
  { role: "accounts",   moduleId: "spare-parts" },
  { role: "admin",      moduleId: "machines" },
  { role: "production", moduleId: "machines" },
  { role: "sales",      moduleId: "machines" },
  { role: "accounts",   moduleId: "machines" },
  { role: "admin",      moduleId: "orders" },
  { role: "production", moduleId: "orders" },
  { role: "sales",      moduleId: "orders" },
  { role: "admin",      moduleId: "customer-payments" },
  { role: "accounts",   moduleId: "customer-payments" },
  { role: "sales",      moduleId: "customer-payments" },
  { role: "admin",      moduleId: "production" },
  { role: "production", moduleId: "production" },
  { role: "admin",      moduleId: "dispatch" },
  { role: "production", moduleId: "dispatch" },
  { role: "admin",      moduleId: "expenses" },
  { role: "accounts",   moduleId: "expenses" },
  { role: "admin",      moduleId: "vendor-ledger" },
  { role: "accounts",   moduleId: "vendor-ledger" },
  { role: "admin",      moduleId: "gst-register" },
  { role: "accounts",   moduleId: "gst-register" },
  { role: "admin",      moduleId: "to-order" },
  { role: "accounts",   moduleId: "to-order" },
  { role: "production", moduleId: "to-order" },
  { role: "admin",      moduleId: "stock-activity" },
  { role: "production", moduleId: "stock-activity" },
  { role: "accounts",   moduleId: "stock-activity" },
  { role: "admin",      moduleId: "crm" },
  { role: "sales",      moduleId: "crm" },
  // admin panel — only admin can ever see this
  { role: "admin",      moduleId: "admin" },
];

// GET /api/role-permissions — available to any authenticated user (Shell needs it for nav)
router.get("/role-permissions", requireAuth, async (_req, res): Promise<void> => {
  let rows = await db.select().from(rolePermissionsTable);

  // Seed defaults on first run
  if (rows.length === 0) {
    await db.insert(rolePermissionsTable).values(DEFAULT_PERMISSIONS);
    rows = await db.select().from(rolePermissionsTable);
  }

  res.json(rows);
});

// PUT /api/role-permissions — admin only; full replace of all permissions
// Body: [{ role, moduleId }, ...]
router.put("/role-permissions", requireAdmin, async (req, res): Promise<void> => {
  const incoming: unknown = req.body;
  if (!Array.isArray(incoming)) {
    res.status(400).json({ error: "Body must be an array of { role, moduleId }" });
    return;
  }

  const VALID_ROLES    = ["admin", "accounts", "production", "sales"];
  const VALID_MODULES  = [
    "dashboard", "spare-parts", "machines", "orders", "customer-payments",
    "production", "dispatch", "expenses", "vendor-ledger", "gst-register",
    "to-order", "stock-activity", "crm", "admin",
  ];

  const entries: { role: string; moduleId: string }[] = [];
  for (const item of incoming) {
    if (
      typeof item !== "object" || item === null ||
      typeof (item as Record<string, unknown>).role !== "string" ||
      typeof (item as Record<string, unknown>).moduleId !== "string"
    ) {
      res.status(400).json({ error: "Each entry must have { role: string, moduleId: string }" });
      return;
    }
    const { role, moduleId } = item as { role: string; moduleId: string };
    if (!VALID_ROLES.includes(role) || !VALID_MODULES.includes(moduleId)) {
      res.status(400).json({ error: `Invalid role '${role}' or moduleId '${moduleId}'` });
      return;
    }
    // admin module can only ever be assigned to the admin role
    if (moduleId === "admin" && role !== "admin") {
      res.status(400).json({ error: "Admin Panel module can only be assigned to the admin role" });
      return;
    }
    entries.push({ role, moduleId });
  }

  // Admin must always keep access to the admin panel — enforce it even if omitted
  if (!entries.some(e => e.role === "admin" && e.moduleId === "admin")) {
    entries.push({ role: "admin", moduleId: "admin" });
  }

  // Full replace inside a transaction — prevents partial writes
  await db.transaction(async (tx) => {
    await tx.delete(rolePermissionsTable);
    if (entries.length > 0) {
      await tx.insert(rolePermissionsTable).values(entries);
    }
  });

  const rows = await db.select().from(rolePermissionsTable);
  res.json(rows);
});

export default router;
