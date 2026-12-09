import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

export type InventoryTransaction = Parameters<Parameters<PostgresJsDatabase["transaction"]>[0]>[0];

export function withInventoryTransaction<T>(db: PostgresJsDatabase, command: (tx: InventoryTransaction) => Promise<T>) {
  return db.transaction(async (tx) => {
    // Acquire the inventory lock before taking any row locks. Keep the ID stable across releases.
    await tx.execute(sql`select pg_advisory_xact_lock(2032627381)`);
    return command(tx);
  });
}
