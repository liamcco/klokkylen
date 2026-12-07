import { eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { LiquorBottle } from "../../../../shared/liquor";
import { liquorBottleHistory, liquorBottles } from "../db/schema";

export type Bottle = typeof liquorBottles.$inferSelect;

// Shipment edits and bottle actions must see one another's committed changes.
export function lockInventory(db: PostgresJsDatabase) {
  return db.execute(sql`select pg_advisory_xact_lock(hashtext('klokkylen.shipments'))`);
}

export async function updateBottle(
  db: PostgresJsDatabase,
  bottle: Bottle,
  changes: Partial<Pick<Bottle, "openedAt" | "emptiedAt" | "costMinor" | "removedAt">>,
  action: LiquorBottle["history"][number]["action"],
  accountId: string | null,
  reason: string | null = null,
) {
  const revision = bottle.revision + 1;
  await db.update(liquorBottles).set({ ...changes, revision }).where(eq(liquorBottles.id, bottle.id));
  await db.insert(liquorBottleHistory).values({
    bottleId: bottle.id, revision, action, reason, accountId, recordedAt: new Date(),
    previous: {
      openedAt: bottle.openedAt?.toISOString() ?? null,
      emptiedAt: bottle.emptiedAt?.toISOString() ?? null,
      costMinor: bottle.costMinor,
    },
  });
}
