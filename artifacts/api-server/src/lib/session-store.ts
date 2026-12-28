import session from "express-session";
import { eq, lt } from "drizzle-orm";
import { db, sessionsTable } from "@workspace/db";

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Session store backed by Drizzle `sessions` table.
 * Works identically on both PostgreSQL (DATABASE_URL) and embedded PGlite.
 */
export class DrizzleSessionStore extends session.Store {
  constructor() {
    super();
  }

  private getExpire(sess: session.SessionData): Date {
    const cookieExpire = sess.cookie?.expires;
    if (cookieExpire) {
      const d = cookieExpire instanceof Date ? cookieExpire : new Date(cookieExpire);
      if (!Number.isNaN(d.getTime())) return d;
    }
    const maxAge = sess.cookie?.maxAge ?? DEFAULT_TTL_MS;
    return new Date(Date.now() + maxAge);
  }

  override get(
    sid: string,
    callback: (err: unknown, session?: session.SessionData | null) => void,
  ): void {
    db.select()
      .from(sessionsTable)
      .where(eq(sessionsTable.sid, sid))
      .then(([row]) => {
        if (!row) {
          callback(null, null);
          return;
        }
        if (row.expire.getTime() < Date.now()) {
          db.delete(sessionsTable)
            .where(eq(sessionsTable.sid, sid))
            .catch(() => {})
            .finally(() => callback(null, null));
          return;
        }
        callback(null, JSON.parse(row.sess) as session.SessionData);
      })
      .catch((err) => callback(err));
  }

  override set(
    sid: string,
    sess: session.SessionData,
    callback?: (err?: unknown) => void,
  ): void {
    const expire = this.getExpire(sess);
    const payload = JSON.stringify(sess);
    db.insert(sessionsTable)
      .values({ sid, sess: payload, expire })
      .onConflictDoUpdate({
        target: sessionsTable.sid,
        set: { sess: payload, expire },
      })
      .then(() => callback?.())
      .catch((err) => callback?.(err));
  }

  override touch(
    sid: string,
    sess: session.SessionData,
    callback?: (err?: unknown) => void,
  ): void {
    const expire = this.getExpire(sess);
    db.update(sessionsTable)
      .set({ expire })
      .where(eq(sessionsTable.sid, sid))
      .then(() => callback?.())
      .catch((err) => callback?.(err));
  }

  override destroy(sid: string, callback?: (err?: unknown) => void): void {
    db.delete(sessionsTable)
      .where(eq(sessionsTable.sid, sid))
      .then(() => callback?.())
      .catch((err) => callback?.(err));
  }

  async pruneExpired(): Promise<void> {
    await db.delete(sessionsTable).where(lt(sessionsTable.expire, new Date()));
  }
}
