import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { serializeBottleState, type StoredBottleAction } from "./storage";
import { liquorBottleHistory, liquorBottles } from "../db/schema";

export type Bottle = typeof liquorBottles.$inferSelect;

export async function updateBottle(
  db: PostgresJsDatabase,
  bottle: Bottle,
  changes: Partial<Pick<Bottle, "openedAt" | "emptiedAt" | "costMinor" | "removedAt">>,
  action: StoredBottleAction,
  accountId: string | null,
  reason: string | null = null,
) {
  const revision = bottle.revision + 1;
  await db.update(liquorBottles).set({ ...changes, revision }).where(eq(liquorBottles.id, bottle.id));
  await db.insert(liquorBottleHistory).values({
    bottleId: bottle.id, revision, action, reason, accountId, recordedAt: new Date(),
    previous: serializeBottleState(bottle),
  });
}
