import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import session from "express-session";
import { isEmbeddedDb } from "@workspace/db";
import router from "./routes";
import { logger } from "./lib/logger";
import { DrizzleSessionStore } from "./lib/session-store";
import { realtimeBroadcastMiddleware } from "./lib/realtime";

function resolveSessionSecret(): string {
  if (process.env.SESSION_SECRET) {
    return process.env.SESSION_SECRET;
  }
  if (process.env.NODE_ENV === "production" && !isEmbeddedDb) {
    throw new Error("SESSION_SECRET env var is required in production with external PostgreSQL");
  }
  // Persist a locally generated secret so sessions survive server restarts
  const dataDir = path.resolve(process.cwd(), "data");
  const secretFile = path.join(dataDir, ".session-secret");
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, "utf8").trim();
      if (existing.length >= 32) return existing;
    }
    fs.mkdirSync(dataDir, { recursive: true });
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString("hex");
  }
}

const app: Express = express();

app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    autoLogging: {
      ignore: (req) => (req.url ?? "").startsWith("/api/events"),
    },
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.text({ type: ["text/plain", "text/csv"], limit: "10mb" }));

export const sessionStore = new DrizzleSessionStore();

app.use(
  session({
    store: sessionStore,
    secret: resolveSessionSecret(),
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: process.env.COOKIE_SECURE === "true",
      httpOnly: true,
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      sameSite: "lax",
    },
  }),
);

app.use("/api", realtimeBroadcastMiddleware, router);

// Serve built React frontend in unified production mode when dist/public exists
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const staticDirCandidates = [
  path.resolve(process.cwd(), "artifacts/rayaan-erp/dist/public"),
  path.resolve(currentDir, "../../rayaan-erp/dist/public"),
];
const staticDir = staticDirCandidates.find((dir) =>
  fs.existsSync(path.join(dir, "index.html")),
);

if (staticDir) {
  app.use(express.static(staticDir));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) {
      next();
      return;
    }
    res.sendFile(path.join(staticDir, "index.html"));
  });
}

export default app;
