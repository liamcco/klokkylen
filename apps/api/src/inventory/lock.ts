import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

// Keep the same lock ID across database schema changes.
export function lockInventory(db: PostgresJsDatabase) {
  return db.execute(sql`select pg_advisory_xact_lock(2032627381)`);
}
