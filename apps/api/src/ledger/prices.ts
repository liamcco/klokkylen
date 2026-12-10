import { sql } from "drizzle-orm";
import { priceRecords, records } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";
import { databaseTime } from "./posting";

export type PriceToSave = {
  productId: string;
  /** The Oslo calendar date the price applies from. It may be past or future. */
  effectiveDate: string;
  amountMinor: number;
  accountId: string | null;
};

/**
 * Saves a price record: per unit for unit drinks, per shot for liquor. A price posts no stock movements and is
 * effective from midnight in Oslo on its effective date. Call it inside the inventory transaction.
 */
export async function savePrice(tx: InventoryTransaction, price: PriceToSave) {
  const recordedAt = await databaseTime(tx);
  const [saved] = await tx.insert(records).values({
    kind: "price", effectiveAt: sql`${price.effectiveDate}::date::timestamp at time zone 'Europe/Oslo'`, recordedAt, accountId: price.accountId,
  }).returning({ id: records.id });
  if (!saved) throw new Error("The price record insert returned no row.");
  await tx.insert(priceRecords).values({
    recordId: saved.id, productId: price.productId, effectiveDate: price.effectiveDate, amountMinor: price.amountMinor,
  });
  return { id: saved.id };
}
