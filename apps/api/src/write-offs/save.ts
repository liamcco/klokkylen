import { inArray } from "drizzle-orm";
import type { WriteOffKind } from "@klokkylen/contracts/write-offs";
import type { WriteOffInput } from "@klokkylen/contracts/write-off-wire";
import { products } from "../db/schema";
import { RequestError } from "../http-input";
import type { InventoryTransaction } from "../inventory/transaction";
import { bottlesAt, databaseTime, post } from "../ledger";

/**
 * Saves Svinn or Representation: posts each line at the average unit cost or the bottle’s own cost per ml.
 * The lines state positive quantities; the ledger rule makes them outgoing. Returns the record ID.
 */
export async function saveWriteOff(tx: InventoryTransaction, kind: WriteOffKind, input: WriteOffInput, accountId: string | null) {
  const productIds = [...new Set(input.lines.map(({ productId }) => productId))];
  const registered = await tx.select({ id: products.id, kind: products.kind }).from(products).where(inArray(products.id, productIds));
  if (registered.length !== productIds.length) throw new RequestError("Choose a registered drink for each line.");
  const kinds = new Map(registered.map(({ id, kind }) => [id, kind]));
  if (input.lines.some(({ productId, bottleId }) => (kinds.get(productId) === "liquor") !== Boolean(bottleId))) {
    throw new RequestError("Choose a bottle and an amount in cl for liquor, or a quantity for a unit drink.");
  }
  if (input.lines.some(({ bottleId }) => bottleId !== undefined)) {
    const now = await databaseTime(tx);
    const at = input.effectiveAt < now ? input.effectiveAt : now;
    const bottles = new Map((await bottlesAt(tx, at, "write-off")).map((bottle) => [bottle.bottleId, bottle]));
    for (const { productId, bottleId, quantity } of input.lines) {
      if (!bottleId) continue;
      const bottle = bottles.get(bottleId);
      if (bottle?.productId !== productId || quantity > bottle.volumeMl) {
        throw new RequestError("Choose a present bottle of this product and an amount within its full volume.");
      }
    }
  }

  const posted = await post(tx, {
    kind,
    effectiveAt: input.effectiveAt,
    backdatingReason: input.backdatingReason,
    note: input.note,
    accountId,
    wasteReason: input.reason,
    lines: input.lines.map((line) => ({ ...line, unitCostMinor: null })),
  });
  return posted.id;
}
