import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { drinkHearts, products } from "../db/schema";
import { visibleFridgeDrink } from "../fridge/visibility";
import { RequestError } from "../http-input";

export function drinkHeartFields(accountId: string | null) {
  return {
    heartCount: sql<number>`(select count(*)::int from ${drinkHearts} where ${drinkHearts.productId} = ${products.id})`,
    hearted: sql<boolean>`exists (select 1 from ${drinkHearts}
      where ${drinkHearts.productId} = ${products.id} and ${drinkHearts.accountId} = ${accountId})`,
  };
}

export function setDrinkHeart(db: PostgresJsDatabase, productId: string, accountId: string, hearted: boolean) {
  return db.transaction(async (tx) => {
    const [drink] = await tx.select({ id: products.id }).from(products)
      .where(and(eq(products.id, productId), visibleFridgeDrink)).for("share");
    if (!drink) throw new RequestError("Drycken finns inte i kylen.", 404);
    if (hearted) {
      await tx.insert(drinkHearts).values({ productId, accountId }).onConflictDoNothing();
    } else {
      await tx.delete(drinkHearts).where(and(eq(drinkHearts.productId, productId), eq(drinkHearts.accountId, accountId)));
    }
  });
}
