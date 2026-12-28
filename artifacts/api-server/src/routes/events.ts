import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { getOnlineUsers, subscribeEvents } from "../lib/realtime";

const router: IRouter = Router();

router.get("/events", requireAuth, async (req, res): Promise<void> => {
  const userId = req.session.userId!;
  const [user] = await db
    .select({
      id: usersTable.id,
      username: usersTable.username,
      name: usersTable.name,
      role: usersTable.role,
    })
    .from(usersTable)
    .where(eq(usersTable.id, userId));

  if (!user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  subscribeEvents(req, res, user);
});

router.get("/presence", requireAuth, (_req, res): void => {
  const users = getOnlineUsers();
  res.json({ users, count: users.length });
});

export default router;
