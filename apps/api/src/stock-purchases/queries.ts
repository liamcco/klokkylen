import { asc, desc, eq, getColumns, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { auditActorName } from "../auth/audit-actor-name";
import { stockPurchaseAudit, stockPurchaseLines, stockPurchases } from "../db/schema";
import { StockPurchaseError } from "./errors";
import { lineDetails } from "./lines";
import { serializeReceipt, serializeStockPurchaseRevision, type StoredInventorySnapshot, type StoredInventoryValue } from "./storage";

import { sellingPriceAt } from "../catalogue/pricing";
import { purchaseCostAt, reconciledCounts, stockAt } from "../inventory/stock";

function valuesAtEvents() {
  const product = sql`event.product_id`;
  const time = sql`event.at`;
  return sql`
    select event.product_id as "productId", event.at, stock.quantity,
      stock.quantity::numeric * ${purchaseCostAt(product, time)} as "purchaseValueMinor",
      stock.quantity::numeric * ${sellingPriceAt(product, "per-container", time)} as "sellingValueMinor"
    from events event
    cross join lateral (select ${stockAt(product, time)} as quantity) stock
  `;
}

function affectedDrinks(productIds: string[]) {
  const ids = sql.join(productIds.map((id) => sql`${id}::uuid`), sql`, `);
  return sql`select id as product_id from klokkylen.products where kind = 'unit' and id in (${ids})`;
}

async function inventoryAt(db: PostgresJsDatabase, productIds: string[], at: Date) {
  const [result] = await db.execute<{ values: StoredInventoryValue[] }>(sql`
    with events as (
      select product_id, ${at.toISOString()}::timestamptz as at from (${affectedDrinks(productIds)}) affected
    )
    select coalesce(jsonb_agg(to_jsonb(value) order by value."productId"), '[]') as values
    from (${valuesAtEvents()}) value
  `);
  return result?.values ?? [];
}

// Capture the existing event points before replacing stock purchase facts. Counts keep their physical observations.
export async function snapshotInventory(db: PostgresJsDatabase, productIds: string[], from: Date) {
  const start = sql`${from.toISOString()}::timestamptz`;
  const [snapshot] = await db.execute<StoredInventorySnapshot>(sql`
    with affected as (
      ${affectedDrinks(productIds)}
    ), reconciliation as (
      ${reconciledCounts(sql`select product_id from affected`, start)}
    ), events as (
      select product_id, ${start} as at from affected
      union
      select product_id, now() from affected where now() >= ${start}
      union
      select product_id, counted_at from reconciliation
      union
      select line.product_id, stockPurchase.arrived_at
      from affected join klokkylen.stock_purchase_lines line using (product_id)
      join klokkylen.stock_purchases stockPurchase on stockPurchase.id = line.stock_purchase_id
      where stockPurchase.arrived_at >= ${start}
      union
      select price.product_id, price.effective_date::timestamp at time zone 'Europe/Oslo'
      from affected join klokkylen.selling_prices price using (product_id)
      where price.price_basis = 'per-container' and price.effective_date::timestamp at time zone 'Europe/Oslo' >= ${start}
    ), inventory as (
      ${valuesAtEvents()}
    )
    select
      coalesce((select jsonb_agg(jsonb_build_object(
        'productId', product_id, 'countId', count_id, 'countedAt', counted_at,
        'expectedQuantity', expected_quantity, 'inferredSales', inferred_sales,
        'stockAdjustment', stock_adjustment
      ) order by counted_at, count_id, product_id) from reconciliation), '[]') as counts,
      coalesce((select jsonb_agg(to_jsonb(inventory) order by at, "productId") from inventory), '[]') as values
  `);
  if (!snapshot) throw new Error("Could not capture inventory before the stock purchase change.");
  return snapshot;
}

export function readLines(db: PostgresJsDatabase, id: string) {
  return db.select().from(stockPurchaseLines).where(eq(stockPurchaseLines.stockPurchaseId, id)).orderBy(asc(stockPurchaseLines.position));
}

export function stockPurchaseDetails(db: PostgresJsDatabase, id: string) {
  return db.transaction(async (tx) => {
    const [stockPurchase] = await tx.select({ ...getColumns(stockPurchases), savedBy: auditActorName(stockPurchases.actorName) }).from(stockPurchases).where(eq(stockPurchases.id, id));
    if (!stockPurchase) throw new StockPurchaseError("Stock purchase not found.", 404);
    const lines = (await readLines(tx, id)).map((line) => ({ id: line.id, ...lineDetails(line) }));
    const audit = await tx.select({ ...getColumns(stockPurchaseAudit), recordedBy: auditActorName(stockPurchaseAudit.actorName, stockPurchaseAudit.recordedBy) }).from(stockPurchaseAudit).where(eq(stockPurchaseAudit.stockPurchaseId, id))
      .orderBy(desc(stockPurchaseAudit.revision));
    const inventoryAtArrival = await inventoryAt(tx, [...new Set(lines.map((line) => line.productId))], stockPurchase.arrivedAt);
    return { id, savedAt: stockPurchase.savedAt, savedBy: stockPurchase.savedBy, revision: stockPurchase.revision, ...serializeReceipt(stockPurchase, lines), audit: audit.map(serializeStockPurchaseRevision), inventoryAtArrival };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
