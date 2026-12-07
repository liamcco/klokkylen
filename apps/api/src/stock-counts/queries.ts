import { and, desc, eq, sql, type SQLWrapper } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { products, stockCountItems, stockCounts } from "../db/schema";

export function countChronology(count: Record<"countedAt" | "savedAt" | "id", SQLWrapper>) {
  return [count.countedAt, count.savedAt, count.id];
}

export const latestCountFirst = countChronology(stockCounts).map(desc);

export function expectedStock(db: PostgresJsDatabase) {
  const latestCount = db.select({ quantity: stockCountItems.quantity }).from(stockCountItems)
    .innerJoin(stockCounts, eq(stockCountItems.countId, stockCounts.id))
    .where(and(eq(stockCountItems.productId, products.id), sql`${stockCounts.countedAt} <= now()`))
    .orderBy(...latestCountFirst)
    .limit(1);
  return sql<number>`coalesce((${latestCount}), 0)`;
}
