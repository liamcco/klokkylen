import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { StockCountInput } from "@klokkylen/contracts/stock-count-wire";
import { products, stockCountRecords } from "../db/schema";
import { RequestError } from "../http-input";
import type { InventoryTransaction } from "../inventory/transaction";
import { bottlesAt, databaseTime, lastMovementAsOf, post, type LineToPost } from "../ledger";
import { supersedePendingReports } from "../reports/reports";

/** A full count left out a drink its Zero check covers. */
export class ZeroCheckRequired extends Error {
  readonly code = "ZERO_CHECK_REQUIRED";
}

/**
 * Throws unless the full count at the given time counted every drink its Zero check covers: each drink sold by the
 * can or bottle with expected stock then, inactive ones only while some is expected. Call it after posting the count,
 * so drinks it left out still show the balance just before it.
 */
async function requireZeroCheck(tx: InventoryTransaction, effectiveAt: Date, counted: string[]) {
  const [missing] = await tx.select({ id: products.id }).from(products)
    .crossJoinLateral(sql`(${lastMovementAsOf(products.id, sql`${effectiveAt.toISOString()}::timestamptz`)}) expected`)
    .where(and(
      eq(products.kind, "unit"), notInArray(products.id, counted), sql`(${products.active} or expected.balance_after > 0)`,
    ))
    .limit(1);
  if (missing) throw new ZeroCheckRequired("Confirm zero or enter a quantity for every drink in the Zero check.");
}

/**
 * Saves a stock count: each counted drink moves `counted − balance just before the count` on the stock ledger. A
 * surplus falls back to the Opening stock cost entered on the line, else the drink's Förvalt inköpspris now. A full
 * count must cover its Zero check. Pending Empty reports of the counted drinks are superseded, unless the count
 * resolves one. Returns the record ID.
 */
export async function saveStockCount(
  tx: InventoryTransaction, input: StockCountInput, accountId: string | null, { resolvesReport = false } = {},
) {
  const productIds = input.items.map(({ productId }) => productId);
  const registered = await tx.select({ id: products.id, kind: products.kind, purchasePriceMinor: products.defaultPurchasePriceMinor })
    .from(products).where(inArray(products.id, productIds));
  if (registered.length !== productIds.length || registered.some(({ kind }) => kind !== "unit")) {
    throw new RequestError("Stock counts only accept registered drinks sold by the can or bottle.");
  }
  const purchasePrices = new Map(registered.map(({ id, purchasePriceMinor }) => [id, purchasePriceMinor]));

  const bottleLines: LineToPost[] = [];
  const observed = input.bottles ?? [];
  let uncountedBottles = false;
  if (observed.length || !input.partial) {
    const now = await databaseTime(tx);
    const at = input.effectiveAt && input.effectiveAt < now ? input.effectiveAt : now;
    const present = new Map((await bottlesAt(tx, at)).map((bottle) => [bottle.bottleId, bottle]));
    for (const { bottleId, remainingMl } of observed) {
      const bottle = present.get(bottleId);
      if (!bottle || remainingMl > bottle.volumeMl) throw new RequestError("Choose a present bottle and a fill within its volume.");
      bottleLines.push({ productId: bottle.productId, bottleId, quantity: remainingMl, note: null, unitCostMinor: null });
      present.delete(bottleId);
    }
    uncountedBottles = present.size > 0;
  }

  if (input.foundBottles?.length) {
    const found = await tx.select({
      id: products.id, volumeMl: products.volumeMl, costMinor: products.defaultPurchasePriceMinor,
    }).from(products).where(and(eq(products.kind, "liquor"), inArray(products.id, input.foundBottles.map(({ productId }) => productId))));
    const byId = new Map(found.map((product) => [product.id, product]));
    for (const { productId, remainingMl } of input.foundBottles) {
      const product = byId.get(productId);
      if (!product?.volumeMl || remainingMl > product.volumeMl) {
        throw new RequestError("Choose a liquor product with a bottle volume and enter a fill within that volume.");
      }
      bottleLines.push({
        productId, note: null, bottles: { count: 1, volumeMl: product.volumeMl, costMinor: product.costMinor ?? 0, countedMl: remainingMl },
      });
    }
  }

  const posted = await post(tx, {
    kind: "stock-count",
    effectiveAt: input.effectiveAt,
    backdatingReason: input.backdatingReason,
    note: input.note,
    accountId,
    lines: [
      ...input.items.map(({ productId, quantity, note, openingUnitCostMinor }) => ({
        productId, quantity, note, unitCostMinor: openingUnitCostMinor ?? purchasePrices.get(productId) ?? null,
      })),
      ...bottleLines,
    ],
  });
  if (!input.partial) {
    await requireZeroCheck(tx, posted.effectiveAt, productIds);
    if (uncountedBottles) {
      throw new ZeroCheckRequired("Confirm zero or enter a fill for every bottle in the Zero check.");
    }
  }
  await tx.insert(stockCountRecords).values({ recordId: posted.id, partial: input.partial });
  if (!resolvesReport) await supersedePendingReports(tx, productIds, { countId: posted.id });
  return posted.id;
}
