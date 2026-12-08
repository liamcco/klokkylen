import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { InventoryValue, StockPurchase } from "../../../../shared/stock-purchases";

const units = sql`line.quantity::bigint * coalesce(line.units_per_pack, 1)`;

export function unitsArrived(productId: SQLWrapper, after: SQLWrapper, through: SQLWrapper) {
  return sql<number>`(
    select coalesce(sum(${units}), 0)::double precision
    from klokkylen.stock_purchase_lines line
    join klokkylen.stock_purchases stockPurchase on stockPurchase.id = line.stock_purchase_id
    where line.product_id = ${productId}
      and (${after} is null or stockPurchase.arrived_at > ${after})
      and stockPurchase.arrived_at <= ${through}
  )`;
}

export function stockAt(productId: SQLWrapper, through: SQLWrapper): SQL<number>;
export function stockAt(productId: SQLWrapper, through: SQLWrapper, unknownWhenUntracked: true): SQL<number | null>;
export function stockAt(productId: SQLWrapper, through: SQLWrapper, unknownWhenUntracked = false) {
  const unobserved = unknownWhenUntracked ? sql`nullif(arrivals.quantity, 0)` : sql`arrivals.quantity`;
  return sql<number | null>`(
    select coalesce(latest.quantity + arrivals.quantity, ${unobserved})
    from (values (1)) as inventory(seed)
    left join lateral (
      select item.quantity, count.counted_at
      from klokkylen.stock_count_items item join klokkylen.stock_counts count on count.id = item.count_id
      where item.product_id = ${productId} and count.counted_at <= ${through}
      order by count.counted_at desc, count.saved_at desc, count.id desc limit 1
    ) latest on true
    cross join lateral (select ${unitsArrived(productId, sql`latest.counted_at`, through)} as quantity) arrivals
  )`;
}

export function purchaseCostAt(productId: SQLWrapper, through: SQLWrapper) {
  return sql`coalesce((
    select sum(line.net_amount_minor)::numeric / sum(${units})
    from klokkylen.stock_purchase_lines line
    join klokkylen.stock_purchases stockPurchase on stockPurchase.id = line.stock_purchase_id
    where line.product_id = ${productId} and stockPurchase.arrived_at <= ${through}
    group by stockPurchase.id
    order by stockPurchase.arrived_at desc, stockPurchase.saved_at desc, stockPurchase.id desc
    limit 1
  ), (
    select item.opening_unit_cost_minor
    from klokkylen.stock_count_items item
    where item.product_id = ${productId} and item.opening_unit_cost_minor is not null
  ))`;
}

export function sellingPriceAt(productId: SQLWrapper, through: SQLWrapper) {
  return sql`(
    select price.amount_minor from klokkylen.selling_prices price
    where price.product_id = ${productId} and price.basis = 'unit'
      and price.effective_date <= (${through} at time zone 'Europe/Oslo')::date
    order by price.effective_date desc limit 1
  )`;
}

function valuesAtEvents() {
  const product = sql`event.product_id`;
  const time = sql`event.at`;
  return sql`
    select event.product_id as "productId", event.at, stock.quantity,
      stock.quantity::numeric * ${purchaseCostAt(product, time)} as "purchaseValueMinor",
      stock.quantity::numeric * ${sellingPriceAt(product, time)} as "sellingValueMinor"
    from events event
    cross join lateral (select ${stockAt(product, time)} as quantity) stock
  `;
}

function affectedDrinks(productIds: string[]) {
  const ids = sql.join(productIds.map((id) => sql`${id}::uuid`), sql`, `);
  return sql`select id as product_id from klokkylen.products where kind = 'unit' and id in (${ids})`;
}

export async function inventoryAt(db: PostgresJsDatabase, productIds: string[], at: Date) {
  const [result] = await db.execute<{ values: InventoryValue[] }>(sql`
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
  const countTime = sql`counted.counted_at`;
  const lowerBound = sql`counted.previous_at`;
  const incoming = unitsArrived(sql`counted.product_id`, lowerBound, countTime);

  const [snapshot] = await db.execute<StockPurchase["audit"][number]["previousInventory"]>(sql`
    with affected as (
      ${affectedDrinks(productIds)}
    ), observations as (
      select item.product_id, item.count_id, item.quantity, count.counted_at,
        lag(item.quantity) over chronological as previous_quantity,
        lag(count.counted_at) over chronological as previous_at
      from affected
      join klokkylen.stock_count_items item using (product_id)
      join klokkylen.stock_counts count on count.id = item.count_id
      window chronological as (partition by item.product_id order by count.counted_at, count.saved_at, count.id)
    ), reconciliation as (
      select counted.*, case when counted.previous_quantity is not null or delivery.units > 0
        then coalesce(counted.previous_quantity, 0) + delivery.units end as expected
      from observations counted
      cross join lateral (select ${incoming} as units) delivery
      where counted.counted_at >= ${start}
    ), events as (
      select product_id, ${start} as at from affected
      union
      select product_id, now() from affected where now() >= ${start}
      union
      select product_id, counted_at from observations where counted_at >= ${start}
      union
      select line.product_id, stockPurchase.arrived_at
      from affected join klokkylen.stock_purchase_lines line using (product_id)
      join klokkylen.stock_purchases stockPurchase on stockPurchase.id = line.stock_purchase_id
      where stockPurchase.arrived_at >= ${start}
      union
      select price.product_id, price.effective_date::timestamp at time zone 'Europe/Oslo'
      from affected join klokkylen.selling_prices price using (product_id)
      where price.basis = 'unit' and price.effective_date::timestamp at time zone 'Europe/Oslo' >= ${start}
    ), inventory as (
      ${valuesAtEvents()}
    )
    select
      coalesce((select jsonb_agg(jsonb_build_object(
        'productId', product_id, 'countId', count_id, 'countedAt', counted_at,
        'expectedQuantity', expected, 'inferredSales', greatest(expected - quantity, 0),
        'stockAdjustment', greatest(quantity - expected, 0)
      ) order by counted_at, count_id, product_id) from reconciliation), '[]') as counts,
      coalesce((select jsonb_agg(to_jsonb(inventory) order by at, "productId") from inventory), '[]') as values
  `);
  if (!snapshot) throw new Error("Could not capture inventory before the stock purchase change.");
  return snapshot;
}
