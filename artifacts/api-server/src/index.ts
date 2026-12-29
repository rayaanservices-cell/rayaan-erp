import os from "node:os";
import { pgliteClient } from "@workspace/db";
import app from "./app";
import { bootstrapDatabase } from "./bootstrap";
import { logger } from "./lib/logger";

const rawPort = process.env["PORT"] ?? "8080";
const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

function getLanUrls(listenPort: number): string[] {
  const urls: string[] = [];
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === "IPv4" && !net.internal) {
        urls.push(`http://${net.address}:${listenPort}`);
      }
    }
  }
  return urls;
}

async function main() {
  await bootstrapDatabase();

  const server = app.listen(port, "0.0.0.0", (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      if (pgliteClient) {
        void pgliteClient.close().finally(() => process.exit(1));
      } else {
        process.exit(1);
      }
      return;
    }

    logger.info(
      {
        port,
        local: `http://localhost:${port}`,
        lan: getLanUrls(port),
      },
      "Rayaan ERP server listening",
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down gracefully...");
    server.close();
    if (pgliteClient) {
      try {
        await pgliteClient.close();
        logger.info("Embedded database closed cleanly");
      } catch (err) {
        logger.error({ err }, "Error closing embedded database");
      }
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGHUP", () => void shutdown("SIGHUP"));
}

main().catch((err) => {
  logger.error({ err }, "Failed to start server");
  process.exit(1);
});
