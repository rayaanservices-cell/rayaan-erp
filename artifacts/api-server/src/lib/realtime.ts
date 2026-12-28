import type { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";

export interface OnlineUser {
  id: number;
  username: string;
  name: string;
  role: string;
  connections: number;
  connectedAt: string;
}

export interface RealtimeChangeEvent {
  entity: string;
  label: string;
  action: "created" | "updated" | "deleted" | "changed";
  method: string;
  path: string;
  queryKeys: string[];
  actorId: number | null;
  actorName: string;
  actorRole: string | null;
  timestamp: string;
}

interface ClientConnection {
  id: number;
  res: Response;
  userId: number;
  username: string;
  name: string;
  role: string;
  connectedAt: string;
}

let nextClientId = 1;
const clients = new Set<ClientConnection>();
const userNameCache = new Map<number, { name: string; role: string; expiresAt: number }>();

const HEARTBEAT_MS = 25_000;
const CACHE_TTL_MS = 30_000;

setInterval(() => {
  for (const client of clients) {
    try {
      client.res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clients.delete(client);
    }
  }
}, HEARTBEAT_MS).unref();

export function getOnlineUsers(): OnlineUser[] {
  const byUser = new Map<number, OnlineUser>();
  for (const c of clients) {
    const existing = byUser.get(c.userId);
    if (existing) {
      existing.connections += 1;
    } else {
      byUser.set(c.userId, {
        id: c.userId,
        username: c.username,
        name: c.name,
        role: c.role,
        connections: 1,
        connectedAt: c.connectedAt,
      });
    }
  }
  return Array.from(byUser.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function sendEvent(res: Response, eventName: string, data: unknown): void {
  res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function broadcastPresence(): void {
  const users = getOnlineUsers();
  const payload = { users, count: users.length, timestamp: new Date().toISOString() };
  for (const client of clients) {
    try {
      sendEvent(client.res, "presence", payload);
    } catch {
      clients.delete(client);
    }
  }
}

export function broadcastChange(event: RealtimeChangeEvent): void {
  for (const client of clients) {
    try {
      sendEvent(client.res, "change", event);
    } catch {
      clients.delete(client);
    }
  }
}

export function invalidateUserCache(userId?: number): void {
  if (userId != null) {
    userNameCache.delete(userId);
  } else {
    userNameCache.clear();
  }
}

async function resolveActor(userId: number | undefined, role: string | undefined): Promise<{ name: string; role: string | null }> {
  if (!userId) return { name: "System", role: role ?? null };
  const cached = userNameCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return { name: cached.name, role: cached.role };
  }
  try {
    const [u] = await db
      .select({ name: usersTable.name, role: usersTable.role })
      .from(usersTable)
      .where(eq(usersTable.id, userId));
    if (u) {
      userNameCache.set(userId, { name: u.name, role: u.role, expiresAt: Date.now() + CACHE_TTL_MS });
      return { name: u.name, role: u.role };
    }
  } catch {
    // ignore lookup failure
  }
  return { name: role ? `${role} user` : "Team member", role: role ?? null };
}

export function subscribeEvents(
  req: Request,
  res: Response,
  user: { id: number; username: string; name: string; role: string },
): void {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const client: ClientConnection = {
    id: nextClientId++,
    res,
    userId: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    connectedAt: new Date().toISOString(),
  };
  clients.add(client);

  sendEvent(res, "connected", {
    clientId: client.id,
    user: { id: user.id, username: user.username, name: user.name, role: user.role },
    timestamp: client.connectedAt,
  });

  broadcastPresence();

  const cleanup = () => {
    if (clients.delete(client)) {
      broadcastPresence();
    }
  };
  req.on("close", cleanup);
  req.on("error", cleanup);
}

interface EntityMapping {
  prefix: string;
  entity: string;
  label: string;
  queryKeys: string[];
}

const ENTITY_MAPPINGS: EntityMapping[] = [
  {
    prefix: "/orders",
    entity: "orders",
    label: "Orders",
    queryKeys: ["/api/orders", "to-order", "/api/dashboard", "/api/dispatch", "/api/spare-parts", "/api/stock-activity"],
  },
  {
    prefix: "/production",
    entity: "production",
    label: "Production Tracker",
    queryKeys: ["/api/production", "/api/dashboard"],
  },
  {
    prefix: "/dispatch",
    entity: "dispatch",
    label: "Dispatch Register",
    queryKeys: ["/api/dispatch", "/api/dashboard"],
  },
  {
    prefix: "/customer-payments",
    entity: "customer-payments",
    label: "Customer Payments",
    queryKeys: ["/api/customer-payments", "/api/gst-entries", "/api/dashboard"],
  },
  {
    prefix: "/expenses",
    entity: "expenses",
    label: "Expenses",
    queryKeys: ["/api/expenses", "/api/dashboard"],
  },
  {
    prefix: "/vendor-ledger",
    entity: "vendor-ledger",
    label: "Vendor Ledger",
    queryKeys: ["/api/vendor-ledger", "/api/gst-entries", "/api/dashboard"],
  },
  {
    prefix: "/gst-entries",
    entity: "gst-register",
    label: "GST Register",
    queryKeys: ["/api/gst-entries", "/api/dashboard"],
  },
  {
    prefix: "/spare-parts",
    entity: "spare-parts",
    label: "Spare Parts",
    queryKeys: ["/api/spare-parts", "to-order", "/api/stock-activity", "/api/dashboard", "machine-bom"],
  },
  {
    prefix: "/import-csv",
    entity: "spare-parts",
    label: "Spare Parts (CSV Import)",
    queryKeys: ["/api/spare-parts", "to-order", "/api/stock-activity", "/api/dashboard", "machine-bom"],
  },
  {
    prefix: "/machines",
    entity: "machines",
    label: "Machines",
    queryKeys: ["/api/machines", "machine-bom", "machine-expenses", "to-order"],
  },
  {
    prefix: "/stock-activity",
    entity: "stock-activity",
    label: "Stock Activity",
    queryKeys: ["/api/stock-activity"],
  },
  {
    prefix: "/to-order",
    entity: "spare-parts",
    label: "To Order Stock Receipt",
    queryKeys: ["/api/spare-parts", "to-order", "/api/stock-activity", "/api/dashboard"],
  },
  {
    prefix: "/crm",
    entity: "crm",
    label: "CRM",
    queryKeys: ["crm-customers", "crm-comms"],
  },
  {
    prefix: "/hr",
    entity: "hr",
    label: "HR & Payroll",
    queryKeys: ["/api/hr/employees", "/api/hr/payroll", "/api/hr/salary-increments", "/api/dashboard"],
  },
  {
    prefix: "/users",
    entity: "users",
    label: "Users",
    queryKeys: ["/api/users", "/api/auth/me"],
  },
  {
    prefix: "/role-permissions",
    entity: "role-permissions",
    label: "Role Permissions",
    queryKeys: ["role-permissions"],
  },
];

function inferAction(method: string): RealtimeChangeEvent["action"] {
  if (method === "POST") return "created";
  if (method === "DELETE") return "deleted";
  if (method === "PATCH" || method === "PUT") return "updated";
  return "changed";
}

/**
 * Automatically broadcasts every successful mutating API request to all
 * connected team members via SSE so fields stay live in real time.
 */
export function realtimeBroadcastMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    next();
    return;
  }

  const reqPath = req.path;
  if (
    reqPath.startsWith("/auth/") ||
    reqPath === "/events" ||
    reqPath === "/presence" ||
    reqPath === "/healthz"
  ) {
    next();
    return;
  }

  const mapping = ENTITY_MAPPINGS.find(
    (m) => reqPath === m.prefix || reqPath.startsWith(`${m.prefix}/`),
  );
  if (!mapping) {
    next();
    return;
  }

  const actorId = req.session?.userId;
  const actorRole = req.session?.role;

  res.on("finish", () => {
    if (res.statusCode < 200 || res.statusCode >= 400) return;

    if (mapping.entity === "users") {
      invalidateUserCache();
    }

    void resolveActor(actorId, actorRole).then((actor) => {
      broadcastChange({
        entity: mapping.entity,
        label: mapping.label,
        action: inferAction(method),
        method,
        path: `/api${reqPath}`,
        queryKeys: mapping.queryKeys,
        actorId: actorId ?? null,
        actorName: actor.name,
        actorRole: actor.role,
        timestamp: new Date().toISOString(),
      });
    });
  });

  next();
}
