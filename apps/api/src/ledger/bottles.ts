import { asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { liquorBottles, recordLines, records, stockMovements } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";
import type { BottleRunning } from "./running";

// Liquor bottles on the ledger: each bottle's remaining ml is the sum of its own movements, cached on the bottle, and
// its opened status comes from its earliest saved opening or outflow.

/**
 * Every bottle of a product with the ml it had left before the given ledger position, in a fixed order. A product
 * with no bottles, such as a unit drink, gets an empty map.
 */
export async function bottlesBefore(tx: InventoryTransaction, productId: string, before: SQL) {
  const rows = await tx.select({
    id: liquorBottles.id,
    volumeMl: liquorBottles.volumeMl,
    costMinor: liquorBottles.costMinor,
    remainingMl: sql<number>`coalesce((
      select ${stockMovements.bottleRemainingAfterMl} from ${stockMovements}
      where ${stockMovements.bottleId} = ${liquorBottles.id} and ${before}
      order by ${stockMovements.effectiveAt} desc, ${stockMovements.precedence} desc, ${stockMovements.recordedAt} desc,
        ${stockMovements.recordId} desc, ${stockMovements.sequence} desc
      limit 1
    ), 0)`.mapWith(Number),
  }).from(liquorBottles).where(eq(liquorBottles.productId, productId)).orderBy(asc(liquorBottles.id));
  return new Map(rows.map(({ id, volumeMl, costMinor, remainingMl }): [string, BottleRunning] =>
    [id, { remainingMl, volumeMl, costPerMlMinor: costMinor / volumeMl }]));
}

/** Creates the bottles a liquor line brings, each with its volume and cost. They hold no ml until posted. */
export async function createBottles(tx: InventoryTransaction, { productId, recordLineId, count, volumeMl, costMinor }: {
  productId: string; recordLineId: string; count: number; volumeMl: number; costMinor: number;
}) {
  const created = await tx.insert(liquorBottles)
    .values(Array.from({ length: count }, () => ({ productId, recordLineId, volumeMl, costMinor })))
    .returning({ id: liquorBottles.id });
  return created.map(({ id }) => id).sort();
}

/** Caches each bottle's remaining ml after its last movement. */
export async function cacheBottleRemaining(tx: InventoryTransaction, remaining: Map<string, number>) {
  if (!remaining.size) return;
  const values = sql.join([...remaining].map(([id, ml]) => sql`(${id}::uuid, ${ml}::integer)`), sql`, `);
  await tx.execute(sql`
    update ${liquorBottles} set remaining_ml = cached.remaining_ml
    from (values ${values}) as cached (id, remaining_ml)
    where ${liquorBottles.id} = cached.id
  `);
}

/** Sets each bottle’s opened time from its earliest saved opening or outflow. */
export async function refreshOpenedBottles(tx: InventoryTransaction, bottleIds: string[]) {
  if (!bottleIds.length) return;
  await tx.update(liquorBottles).set({
    openedAt: sql`(
      select min(opened.at) from (
        select ${records.effectiveAt} as at from ${recordLines}
        join ${records} on ${records.id} = ${recordLines.recordId}
        where ${recordLines.bottleId} = ${liquorBottles.id} and ${records.kind} = 'bottle-opening' and ${records.status} = 'saved'
        union all
        select ${stockMovements.effectiveAt} from ${stockMovements}
        where ${stockMovements.bottleId} = ${liquorBottles.id}
          and (${stockMovements.quantity} < 0 or (
            ${stockMovements.recordLineId} = ${liquorBottles.recordLineId}
            and ${stockMovements.bottleRemainingAfterMl} < ${liquorBottles.volumeMl}
          ))
      ) opened
    )`,
  }).where(inArray(liquorBottles.id, bottleIds));
}
