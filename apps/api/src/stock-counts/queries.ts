import { desc, sql, type SQLWrapper } from "drizzle-orm";
import { stockCounts } from "../db/schema";
import { stockAt } from "../stock-purchases/queries";

export function countChronology(count: Record<"countedAt" | "savedAt" | "id", SQLWrapper>) {
  return [count.countedAt, count.savedAt, count.id];
}

export const latestCountFirst = countChronology(stockCounts).map(desc);

export const expectedStock = stockAt(sql`"products"."id"`, sql`now()`);
