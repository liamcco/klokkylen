import { and, asc, eq, inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { StockObservation } from "../../../../shared/stock-counts";
import { products, stockCountItems, stockCounts } from "../db/schema";
import { RequestError } from "../http-input";

export async function saveStockCount(
  db: PostgresJsDatabase,
  items: (StockObservation & { productId: string })[],
  accountId: string | null,
  countedAt?: Date,
) {
  const availableProducts = await db.select({ id: products.id }).from(products)
    .where(and(eq(products.kind, "unit"), inArray(products.id, items.map(({ productId }) => productId))))
    .orderBy(asc(products.id)).for("share");
  if (availableProducts.length !== items.length) {
    throw new RequestError("Stock counts only accept registered drinks sold by the can or bottle.");
  }
  const [count] = await db.insert(stockCounts).values({ countedAt, accountId }).returning();
  if (!count) throw new Error("Stock count insert returned no record.");
  await db.insert(stockCountItems).values(items.map((item) => ({ ...item, countId: count.id })));
  return count;
}
