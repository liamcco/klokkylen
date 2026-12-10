import { inArray } from "drizzle-orm";
import { isWriteOffProduct, type WriteOffKind } from "@klokkylen/contracts/write-offs";
import type { WriteOffInput } from "@klokkylen/contracts/write-off-wire";
import { products } from "../db/schema";
import { RequestError } from "../http-input";
import type { InventoryTransaction } from "../inventory/transaction";
import { post } from "../ledger";

/**
 * Saves Svinn or Representation: posts each line as a negative movement at the drink's average cost on hand.
 * The lines state positive quantities; the ledger rule makes them outgoing. Returns the record ID.
 */
export async function saveWriteOff(tx: InventoryTransaction, kind: WriteOffKind, input: WriteOffInput, accountId: string | null) {
  const productIds = [...new Set(input.lines.map(({ productId }) => productId))];
  const registered = await tx.select({ id: products.id, kind: products.kind }).from(products).where(inArray(products.id, productIds));
  if (registered.length !== productIds.length) throw new RequestError("Choose a registered drink for each line.");
  if (!registered.every(isWriteOffProduct)) throw new RequestError("Only drinks sold by the can or bottle can be written off for now.");

  const posted = await post(tx, {
    kind,
    effectiveAt: input.effectiveAt,
    backdatingReason: input.backdatingReason,
    note: input.note,
    accountId,
    wasteReason: input.reason,
    lines: input.lines.map(({ productId, quantity, note }) => ({ productId, quantity, unitCostMinor: null, note })),
  });
  return posted.id;
}
