import { asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { drinkWishes, wishGroups } from "../db/schema";

/** Active wishes grouped by product, with each member counted once. */
export function activeWishes(db: PostgresJsDatabase) {
  const memberCount = sql<number>`count(distinct ${drinkWishes.accountId})::int`;
  return db.select({
    id: wishGroups.id,
    productNumber: wishGroups.productNumber,
    productUrl: wishGroups.productUrl,
    memberCount,
  }).from(wishGroups).innerJoin(drinkWishes, eq(drinkWishes.groupId, wishGroups.id))
    .where(isNull(wishGroups.archivedAt)).groupBy(wishGroups.id)
    .orderBy(desc(memberCount), asc(wishGroups.createdAt), asc(wishGroups.id));
}
