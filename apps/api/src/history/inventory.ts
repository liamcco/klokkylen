import { sql, type SQLWrapper } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { HistoryRange, InventoryHistory } from "@klokkylen/contracts/history";
import { defaultLiquorSellingPriceMinor } from "@klokkylen/contracts/catalogue";
import { sellingPriceAt } from "../catalogue/pricing";
import { inventoryFigures, liquorValue, standardDrinks } from "../valuation/figures";
import { estimatedProfitBetween } from "./profit";
import { topSellersBetween } from "./top-sellers";

function bucketAt(at: SQLWrapper, range: HistoryRange) {
  // Round up to a timestamp that Lagervärde can read without losing the last movement's microseconds.
  const millisecond = sql`date_trunc('milliseconds', ${at} + interval '999 microseconds')`;
  const dayClose = sql`(((${millisecond} at time zone 'Europe/Oslo')::date + 1)::timestamp
    at time zone 'Europe/Oslo') - interval '1 millisecond'`;
  return sql`case when ${at} <= bounds.starts_at then bounds.starts_at
    else least(bounds.ends_at, ${range === "24h" ? millisecond : dayClose}) end`;
}

export async function inventoryHistory(db: PostgresJsDatabase, range: HistoryRange): Promise<InventoryHistory> {
  const from = range === "all"
    ? sql`coalesce(
        (select date_trunc('day', min(effective_at), 'Europe/Oslo') - interval '1 millisecond' from movements),
        ends_at - interval '24 hours')`
    : sql`ends_at - ${range === "24h" ? 24 : Number(range) * 24} * interval '1 hour'`;

  const [history] = await db.execute<InventoryHistory>(sql`
    with clock as (
      select date_trunc('milliseconds', statement_timestamp()) as ends_at
    ), movements as (
      select movement.*
      from klokkylen.stock_movements movement cross join clock
      where movement.effective_at <= clock.ends_at
    ), bounds as (
      select ${from} as starts_at, ends_at from clock
    ), first_stock as (
      select product_id, min(effective_at) as at from movements group by product_id
    ), movement_values as (
      select movement.product_id, movement.bottle_id, movement.effective_at, movement.precedence,
        movement.recorded_at, movement.record_id, movement.sequence,
        ${bucketAt(sql`movement.effective_at`, range)} as at,
        case product.kind when 'unit' then movement.balance_after else volume.ml end as quantity,
        case product.kind when 'unit' then movement.balance_after::numeric * movement.average_cost_after_minor
          else volume.ml * bottle.cost_minor / bottle.volume_ml end as purchase,
        case when product.kind = 'unit' and movement.average_cost_known_after then movement.balance_after else 0 end as known_units,
        case when product.kind = 'unit' and not movement.average_cost_known_after then greatest(movement.balance_after, 0) else 0 end as unknown_units,
        case product.kind when 'unit' then movement.balance_after
          else coalesce(${standardDrinks(sql`volume.ml`)}, 0) end as stock,
        case when movement.bottle_id is not null and product.alcohol_by_volume > 0 then volume.ml * bottle.cost_minor / bottle.volume_ml else 0 end
          as measured_purchase,
        case when volume.ml > 0 then 1 else 0 end as bottles,
        case when volume.ml > 0 and product.alcohol_by_volume is null then 1 else 0 end as unknown_measurements
      from movements movement
      join klokkylen.products product on product.id = movement.product_id
      left join klokkylen.liquor_bottles bottle on bottle.id = movement.bottle_id
      cross join lateral (select greatest(movement.bottle_remaining_after_ml, 0) as ml) volume
      cross join bounds
    ), movement_deltas as (
      -- Convert posted running states to changes before adding up bottles, products and days.
      select product_id, at,
        quantity - lag(quantity, 1, 0) over ledger_order as quantity,
        purchase - lag(purchase, 1, 0) over ledger_order as purchase,
        stock - lag(stock, 1, 0) over ledger_order as stock,
        known_units - lag(known_units, 1, 0) over ledger_order as known_units,
        unknown_units - lag(unknown_units, 1, 0) over ledger_order as unknown_units,
        measured_purchase - lag(measured_purchase, 1, 0) over ledger_order as measured_purchase,
        bottles - lag(bottles, 1, 0) over ledger_order as bottles,
        unknown_measurements - lag(unknown_measurements, 1, 0) over ledger_order as unknown_measurements
      from movement_values
      window ledger_order as (partition by product_id, bottle_id
        order by effective_at, precedence, recorded_at, record_id, sequence)
    ), product_buckets as (
      -- A price change can revalue existing stock on a day without any movements.
      select product_id, at, sum(quantity) as quantity, sum(purchase) as purchase,
        sum(stock) as stock, sum(known_units) as known_units, sum(unknown_units) as unknown_units,
        sum(measured_purchase) as measured_purchase,
        sum(bottles) as bottles, sum(unknown_measurements) as unknown_measurements
      from (
        select * from movement_deltas
        union all
        select price.product_id, ${bucketAt(sql`effective.at`, range)}, 0, 0, 0, 0, 0, 0, 0, 0
        from klokkylen.price_records price
        join klokkylen.records record on record.id = price.record_id and record.status = 'saved'
        join first_stock on first_stock.product_id = price.product_id
        cross join bounds
        cross join lateral (select price.effective_date::timestamp at time zone 'Europe/Oslo' as at) effective
        where effective.at > greatest(bounds.starts_at, first_stock.at) and effective.at <= bounds.ends_at
      ) changes
      group by product_id, at
    ), product_balances as (
      select product_id, at, sum(quantity) over (partition by product_id order by at) as balance,
        purchase, stock, known_units, unknown_units, measured_purchase, bottles, unknown_measurements
      from product_buckets
    ), product_values as (
      select balance.*, product.kind,
        case product.kind when 'unit' then balance.balance * coalesce(price.amount, 0)
          else ${liquorValue(sql`balance.balance`, sql`coalesce(price.amount, ${defaultLiquorSellingPriceMinor})`)} end as selling,
        case when product.kind = 'unit' and price.amount is null then balance.balance else 0 end as missing_price
      from product_balances balance
      join klokkylen.products product on product.id = balance.product_id
      cross join lateral (select ${sellingPriceAt(sql`product.id`, sql`balance.at`)} as amount offset 0) price
    ), value_deltas as (
      select product_id, kind, at, purchase, stock, known_units, unknown_units, measured_purchase, bottles, unknown_measurements,
        selling - lag(selling, 1, 0) over product_order as selling,
        missing_price - lag(missing_price, 1, 0) over product_order as missing_price
      from product_values
      window product_order as (partition by product_id order by at)
    ), totals_by_time as (
      select at, bool_or(product_id is not null) as "hasEvent",
        coalesce(sum(purchase) filter (where kind = 'unit'), 0) as drink_purchase,
        coalesce(sum(selling) filter (where kind = 'unit'), 0) as drink_selling,
        coalesce(sum(stock) filter (where kind = 'unit'), 0) as drink_quantity,
        coalesce(sum(known_units), 0) as known_units,
        coalesce(sum(unknown_units), 0) as unknown_units,
        coalesce(sum(missing_price), 0) as missing_price,
        coalesce(sum(purchase) filter (where kind = 'liquor'), 0) as liquor_purchase,
        coalesce(sum(selling) filter (where kind = 'liquor'), 0) as liquor_selling,
        coalesce(sum(stock) filter (where kind = 'liquor'), 0) as liquor_quantity,
        coalesce(sum(measured_purchase), 0) as measured_purchase,
        coalesce(sum(bottles), 0) as bottles,
        coalesce(sum(unknown_measurements), 0) as unknown_measurements
      from (
        select * from value_deltas
        union all
        select null, null, boundary.at, 0, 0, 0, 0, 0, 0, 0, 0, 0
        from bounds cross join lateral (values (bounds.starts_at), (bounds.ends_at)) boundary(at)
      ) deltas
      group by at
    ), inventory_by_time as (
      select at, "hasEvent",
        sum(drink_purchase) over history as drink_purchase,
        sum(drink_selling) over history as drink_selling,
        sum(drink_quantity) over history as drink_quantity,
        sum(known_units) over history as known_units,
        sum(unknown_units) over history as unknown_units,
        sum(missing_price) over history as missing_price,
        sum(liquor_purchase) over history as liquor_purchase,
        sum(liquor_selling) over history as liquor_selling,
        sum(liquor_quantity) over history as liquor_quantity,
        sum(measured_purchase) over history as measured_purchase,
        sum(bottles) over history as bottles,
        sum(unknown_measurements) over history as unknown_measurements
      from totals_by_time
      window history as (order by at)
    ), points as (
      select at, "hasEvent",
        drink_purchase + liquor_purchase as "knownPurchaseValueMinor",
        drink_selling as "sellingValueMinor",
        unknown_units as "unknownCostUnits", 0 as "unknownCostBottles",
        drink_quantity as "sellableUnits", bottles as "presentLiquorBottles",
        jsonb_build_object('drinks', ${inventoryFigures(sql`drinks`)}, 'liquor', ${inventoryFigures(sql`liquor`)}) as inventory
      from inventory_by_time
      cross join lateral (
        select drink_purchase as known_purchase, drink_selling as selling,
          drink_quantity as quantity, unknown_units as unknown_cost, missing_price, 0 as unknown_measurements,
          drink_purchase / nullif(known_units, 0) as average_purchase
      ) drinks
      cross join lateral (
        select liquor_purchase as known_purchase, liquor_selling as selling,
          liquor_quantity as quantity, 0 as unknown_cost, 0 as missing_price, inventory_by_time.unknown_measurements,
          measured_purchase / nullif(liquor_quantity, 0) as average_purchase
      ) liquor
    )
    select to_jsonb(starts_at) as "from", to_jsonb(ends_at) as through,
      (select jsonb_agg(to_jsonb(points) order by at) from points) as points,
      (${estimatedProfitBetween(sql`bounds.starts_at`, sql`bounds.ends_at`)}) as "estimatedProfit",
      (${topSellersBetween(sql`bounds.starts_at`, sql`bounds.ends_at`)}) as "topSellers"
    from bounds
  `);
  if (!history) throw new Error("History query returned no record.");
  return history;
}
