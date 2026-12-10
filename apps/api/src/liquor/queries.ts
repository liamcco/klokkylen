import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import { bottleStatus, type LiquorBottle, type LiquorProduct } from "@klokkylen/contracts/liquor";
import { catalogueTags } from "../catalogue/queries";
import { liquorBottles, products, recordLines, records } from "../db/schema";
import { currentBalance, type LedgerReader } from "../ledger/reads";

const inStock = sql`${liquorBottles.remainingMl} > 0`;

/** The latest saved Öppna or Töm record of the bottle. */
function bottleRecord(kind: "bottle-opening" | "bottle-emptying") {
  return sql<string | null>`(
    select action.id from klokkylen.record_lines action_line
    join klokkylen.records action on action.id = action_line.record_id
    where action_line.bottle_id = ${liquorBottles.id} and action.kind = ${kind} and action.status = 'saved'
    order by action.effective_at desc, action.recorded_at desc limit 1
  )`;
}

/** Liquor products with their balance and bottles in stock, by name. */
export async function listLiquor(db: LedgerReader): Promise<LiquorProduct[]> {
  const bottles = (condition: SQL) => sql<number>`(
    select count(*) from ${liquorBottles} where ${liquorBottles.productId} = ${products.id} and ${condition}
  )`.mapWith(Number);
  return db.select({
    id: products.id,
    name: products.name,
    imageUrl: products.imageUrl,
    tags: catalogueTags,
    volumeMl: products.volumeMl,
    remainingMl: currentBalance(products.id).mapWith(Number),
    opened: bottles(sql`${inStock} and ${liquorBottles.openedAt} is not null`),
    unopened: bottles(sql`${inStock} and ${liquorBottles.openedAt} is null`),
    hasPastStock: sql<boolean>`exists (
      select 1 from ${liquorBottles}
      join ${recordLines} on ${recordLines.id} = ${liquorBottles.recordLineId}
      join ${records} on ${records.id} = ${recordLines.recordId}
      where ${liquorBottles.productId} = ${products.id} and ${liquorBottles.remainingMl} <= 0 and ${records.status} = 'saved'
    )`,
  }).from(products)
    .where(eq(products.kind, "liquor"))
    .orderBy(asc(sql`lower(${products.name})`), asc(products.id));
}

/** Bottles from purchases or counts, including stock confirmed by a count after its origin was voided. */
export async function liquorBottlesWhere(db: LedgerReader, condition: SQL | undefined): Promise<LiquorBottle[]> {
  const rows = await db.select({
    id: liquorBottles.id,
    productId: liquorBottles.productId,
    originId: records.id,
    originKind: records.kind,
    arrivedAt: records.effectiveAt,
    volumeMl: liquorBottles.volumeMl,
    remainingMl: liquorBottles.remainingMl,
    costMinor: liquorBottles.costMinor,
    openedAt: liquorBottles.openedAt,
    openingId: bottleRecord("bottle-opening"),
    emptyingId: bottleRecord("bottle-emptying"),
  }).from(liquorBottles)
    .innerJoin(recordLines, eq(recordLines.id, liquorBottles.recordLineId))
    .innerJoin(records, eq(records.id, recordLines.recordId))
    .where(and(sql`(${records.status} = 'saved' or ${inStock})`, condition))
    .orderBy(asc(records.effectiveAt), asc(recordLines.position), asc(liquorBottles.id));
  return rows.map(({ productId: _productId, originId, originKind, arrivedAt, openedAt, emptyingId, ...bottle }) => ({
    ...bottle,
    stockPurchaseId: originKind === "stock-purchase" ? originId : null,
    ...(originKind === "stock-count" && { stockCountId: originId }),
    arrivedAt: arrivedAt.toISOString(),
    openedAt: openedAt?.toISOString() ?? null,
    status: bottleStatus({ remainingMl: bottle.remainingMl, openedAt }),
    emptyingId: bottle.remainingMl <= 0 ? emptyingId : null,
  }));
}

export function productLiquorBottles(db: LedgerReader, productId: string) {
  return liquorBottlesWhere(db, eq(liquorBottles.productId, productId));
}

export async function liquorBottle(db: LedgerReader, bottleId: string) {
  const [bottle] = await liquorBottlesWhere(db, eq(liquorBottles.id, bottleId));
  return bottle;
}

export async function bottleProduct(db: LedgerReader, bottleId: string) {
  const [bottle] = await db.select({ productId: liquorBottles.productId }).from(liquorBottles).where(eq(liquorBottles.id, bottleId));
  return bottle?.productId;
}

export async function isLiquorProduct(db: LedgerReader, productId: string) {
  const [product] = await db.select({ id: products.id }).from(products)
    .where(and(eq(products.id, productId), eq(products.kind, "liquor")));
  return product !== undefined;
}
