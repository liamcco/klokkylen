import { and, eq, sql } from "drizzle-orm";
import { catalogueChanges, products } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";

export async function updatePurchasePriceDefaults(
  tx: InventoryTransaction,
  prices: ReadonlyMap<string, number>,
  accountId: string | null,
) {
  for (const [productId, defaultPurchasePriceMinor] of prices) {
    const [changed] = await tx.update(products).set({ defaultPurchasePriceMinor }).where(and(
      eq(products.id, productId),
      sql`${products.defaultPurchasePriceMinor} is distinct from ${defaultPurchasePriceMinor}`,
    )).returning({ id: products.id });
    if (changed) await tx.insert(catalogueChanges).values({ productId, action: "purchase-price", accountId });
  }
}
