import { Router, type IRouter } from "express";
import { desc } from "drizzle-orm";
import { db, stockActivityTable } from "@workspace/db";
import { requireRole } from "../middlewares/auth";

const router: IRouter = Router();
const canRead = requireRole("admin", "production", "accounts");

function serialize(r: typeof stockActivityTable.$inferSelect) {
  return {
    id: r.id,
    actionType: r.actionType,
    partId: r.partId,
    partName: r.partName,
    quantity: Number(r.quantity),
    previousStock: Number(r.previousStock),
    newStock: Number(r.newStock),
    performedBy: r.performedBy,
    remarks: r.remarks,
    createdAt: r.createdAt.toISOString(),
  };
}

router.get("/stock-activity", canRead, async (_req, res): Promise<void> => {
  const rows = await db.select().from(stockActivityTable).orderBy(desc(stockActivityTable.createdAt)).limit(200);
  res.json(rows.map(serialize));
});

export default router;
