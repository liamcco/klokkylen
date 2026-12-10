import { sql, type SQLWrapper } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { InventoryValuation } from "@klokkylen/contracts/valuation";
import { liquorSellingPriceAt, sellingPriceAt } from "../catalogue/pricing";
import { lastMovementAsOf } from "../ledger";

// The ABV column stores percentage points. A 40 mL shot at 40% ABV has 1,600 mL × percentage points.
export function liquorShots(ml: SQLWrapper) {
  return sql`${ml}::numeric * product.alcohol_by_volume / 1600`;
}

// One Standardglas contains 12 g of alcohol; ethanol has a density of 0.789 g/ml.
function standardDrinks(ml: SQLWrapper) {
  return sql`${ml}::numeric * product.alcohol_by_volume * 0.789 / 1200`;
}

function inventoryFigures(totals: SQLWrapper) {
  return sql`jsonb_build_object(
    'purchaseValueMinor', ${totals}.known_purchase,
    'sellingValueMinor', round(${totals}.selling),
    'averagePurchasePriceMinor', ${totals}.average_purchase,
    'stockSize', ${totals}.quantity,
    'unknownCost', ${totals}.unknown_cost,
    'missingSellingPrice', ${totals}.missing_price,
    'unknownMeasurements', ${totals}.unknown_measurements
  )`;
}

export function stockAndValueAt(time: SQLWrapper) {
  const product = sql`product.id`;
  return sql`
    with drinks as (
      select coalesce(movement.balance_after, 0)::numeric as quantity,
        movement.average_cost_after_minor as purchase_cost,
        ${sellingPriceAt(product, time)} as selling_price
      from klokkylen.products product
      left join lateral (${lastMovementAsOf(product, time)}) movement on true
      where product.kind = 'unit'
    ), drink_totals as (
      select coalesce(sum(quantity * purchase_cost), 0) as known_purchase,
        sum(quantity * purchase_cost) / nullif(sum(quantity) filter (where purchase_cost is not null), 0) as average_purchase,
        coalesce(sum(quantity) filter (where purchase_cost is null), 0) as unknown_cost,
        coalesce(sum(quantity * selling_price), 0) as selling,
        coalesce(sum(quantity) filter (where selling_price is null), 0) as missing_price,
        coalesce(sum(quantity), 0) as quantity, 0 as unknown_measurements
      from drinks
    ), liquor as (
      select remaining.ml * bottle.cost_minor / bottle.volume_ml as cost_minor, ${standardDrinks(sql`remaining.ml`)} as shots,
        remaining.ml::numeric / coalesce(product.pour_ml, 40) as pours,
        ${liquorSellingPriceAt(product, time)} as selling_price
      from klokkylen.liquor_bottles bottle
      join klokkylen.products product on product.id = bottle.product_id
      cross join lateral (
        select movement.bottle_remaining_after_ml as ml from klokkylen.stock_movements movement
        where movement.bottle_id = bottle.id and movement.effective_at <= ${time}
        order by movement.effective_at desc, movement.precedence desc, movement.recorded_at desc, movement.record_id desc,
          movement.sequence desc
        limit 1
      ) remaining
      where remaining.ml > 0
    ), liquor_totals as (
      select coalesce(sum(cost_minor), 0) as known_purchase,
        sum(cost_minor) filter (where shots > 0) / nullif(sum(shots) filter (where cost_minor is not null), 0) as average_purchase,
        count(*) filter (where cost_minor is null) as unknown_cost,
        coalesce(sum(pours * selling_price), 0) as selling,
        0 as missing_price,
        coalesce(sum(shots), 0) as quantity,
        count(*) filter (where shots is null) as unknown_measurements,
        count(*) as bottles
      from liquor
    )
    select
      (drink_totals.known_purchase + liquor_totals.known_purchase)::double precision as "knownPurchaseValueMinor",
      drink_totals.known_purchase::double precision as "drinkPurchaseValueMinor",
      liquor_totals.known_purchase::double precision as "liquorPurchaseValueMinor",
      drink_totals.unknown_cost::double precision as "unknownCostUnits",
      liquor_totals.unknown_cost::double precision as "unknownCostBottles",
      drink_totals.selling::double precision as "sellingValueMinor",
      drink_totals.quantity::double precision as "sellableUnits",
      liquor_totals.bottles::double precision as "presentLiquorBottles",
      jsonb_build_object('drinks', ${inventoryFigures(sql`drink_totals`)}, 'liquor', ${inventoryFigures(sql`liquor_totals`)}) as inventory
    from drink_totals cross join liquor_totals
  `;
}

export async function valuationAt(db: PostgresJsDatabase, at?: Date): Promise<InventoryValuation> {
  const time = sql`valuation.at`;
  // Read all totals in one statement so they share a snapshot while records are being corrected.
  const [totals] = await db.execute<Omit<InventoryValuation, "at"> & { at: Date }>(sql`
    select valuation.at, inventory."knownPurchaseValueMinor", inventory."drinkPurchaseValueMinor", inventory."liquorPurchaseValueMinor",
      inventory."unknownCostUnits", inventory."unknownCostBottles", inventory."sellingValueMinor", inventory.inventory
      , coalesce((select jsonb_agg(jsonb_build_object('productId', product.id, 'name', product.name, 'kind', product.kind, 'quantity', movement.balance_after)
          order by product.name, product.id)
        from klokkylen.products product
        cross join lateral (${lastMovementAsOf(sql`product.id`, time)}) movement
        where movement.balance_after < 0), '[]'::jsonb) as "negativeBalances"
    from (select ${at ? sql`${at.toISOString()}::timestamptz` : sql`statement_timestamp()`} as at) valuation
    cross join lateral (${stockAndValueAt(time)}) inventory
  `);
  if (!totals) throw new Error("Valuation totals query returned no record.");
  return { ...totals, at: totals.at.toISOString() };
}
