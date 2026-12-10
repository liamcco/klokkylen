import { and, asc, isNotNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type { ShoppingList } from "@klokkylen/contracts/shopping-list";
import type { ViewerEnv } from "../auth/viewer";
import { products } from "../db/schema";
import { currentBalance } from "../ledger/reads";
import { activeWishes } from "../wishes/queries";

export function shoppingListRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Det gick inte att nå inköpslistan." }, 503));

  routes.get("/", async (c) => {
    c.header("Cache-Control", "no-store");
    const balance = currentBalance(products.id);
    const belowMinimum = await db.select({
      productId: products.id,
      name: products.name,
      kind: products.kind,
      balance,
      minLevel: sql<number>`${products.minLevel}`,
      parLevel: products.parLevel,
      suggestedQuantity: sql<number | null>`case when ${products.parLevel} is null then null else ${products.parLevel}::double precision - ${balance} end`,
    }).from(products)
      .where(and(isNotNull(products.minLevel), sql`${products.active} and ${balance} <= ${products.minLevel}`))
      .orderBy(asc(sql`lower(${products.name})`), asc(products.id));
    return c.json({ belowMinimum, wishes: await activeWishes(db) } satisfies ShoppingList);
  });

  return routes;
}
