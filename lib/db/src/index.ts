import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

export const isEmbeddedDb = !process.env.DATABASE_URL;

let pool: pg.Pool | null = null;
let pgliteClient: PGlite | null = null;
let dbInstance: NodePgDatabase<typeof schema>;

if (process.env.DATABASE_URL) {
  // Explicitly control SSL instead of relying on the `sslmode` query param in
  // DATABASE_URL: newer versions of pg-connection-string treat `sslmode=require`
  // (and `prefer`/`verify-ca`) as an alias for `verify-full`, which validates the
  // server certificate against Node's default CA bundle. Managed Postgres certs
  // aren't always in that bundle, so verify-full can hang during TLS handshake.
  const useSsl =
    process.env.DB_SSL === "true" ||
    (process.env.DB_SSL !== "false" && process.env.NODE_ENV === "production");

  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });
  dbInstance = drizzlePg(pool, { schema });
} else {
  const dataDir =
    process.env.PGLITE_DATA_DIR ||
    path.resolve(process.cwd(), "data", "pgdata");
  fs.mkdirSync(dataDir, { recursive: true });
  pgliteClient = new PGlite(dataDir);
  // Both node-postgres and pglite expose identical Drizzle query builder APIs
  // for select/insert/update/delete/transaction/execute.
  dbInstance = drizzlePglite(pgliteClient, { schema }) as unknown as NodePgDatabase<
    typeof schema
  >;
}

export { pool, pgliteClient };
export const db = dbInstance;

export async function waitForDb(): Promise<void> {
  if (pgliteClient) {
    await pgliteClient.waitReady;
  }
}

export * from "./schema";
