import { sql, type SQLWrapper } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { InventoryValuation } from "@klokkylen/contracts/valuation";
import { liquorSellingPriceAt, sellingPriceAt } from "../catalogue/pricing";
import { purchaseCostAt, stockAt } from "../inventory/stock";

// The ABV column stores percentage points. A 40 mL shot at 40% ABV has 1,600 mL × percentage points.
export const liquorShots = sql`product.volume_ml::numeric * product.alcohol_by_volume / 1600`;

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
      select product.container, ${stockAt(product, time)}::numeric as quantity,
        ${purchaseCostAt(product, time)} as purchase_cost,
        ${sellingPriceAt(product, "per-container", time)} as selling_price
      from klokkylen.products product
      where product.kind = 'unit'
    ), drink_totals as (
      select coalesce(sum(quantity * purchase_cost), 0) as known_purchase,
        coalesce(sum(quantity) filter (where purchase_cost is null), 0) as unknown_units,
        coalesce(sum(quantity * selling_price), 0) as selling,
        coalesce(sum(quantity), 0) as units
      from drinks
    ), can_totals as (
      select coalesce(sum(quantity * purchase_cost), 0) as known_purchase,
        sum(quantity * purchase_cost) / nullif(sum(quantity) filter (where purchase_cost is not null), 0) as average_purchase,
        coalesce(sum(quantity) filter (where purchase_cost is null), 0) as unknown_cost,
        coalesce(sum(quantity * selling_price), 0) as selling,
        coalesce(sum(quantity) filter (where selling_price is null), 0) as missing_price,
        coalesce(sum(quantity), 0) as quantity, 0 as unknown_measurements
      from drinks where container = 'can'
    ), liquor as (
      select bottle.cost_minor, ${liquorShots} as shots,
        ${liquorSellingPriceAt(product, time)} as selling_price
      from klokkylen.liquor_bottles bottle
      join klokkylen.products product on product.id = bottle.product_id
      where bottle.arrived_at <= ${time} and bottle.removed_at is null
        and (bottle.emptied_at is null or bottle.emptied_at > ${time})
    ), liquor_totals as (
      select coalesce(sum(cost_minor), 0) as known_purchase,
        sum(cost_minor) filter (where shots > 0) / nullif(sum(shots) filter (where cost_minor is not null), 0) as average_purchase,
        count(*) filter (where cost_minor is null) as unknown_cost,
        coalesce(sum(shots * selling_price), 0) as selling,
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
      drink_totals.unknown_units::double precision as "unknownCostUnits",
      liquor_totals.unknown_cost::double precision as "unknownCostBottles",
      drink_totals.selling::double precision as "sellingValueMinor",
      drink_totals.units::double precision as "sellableUnits",
      liquor_totals.bottles::double precision as "presentLiquorBottles",
      jsonb_build_object('cans', ${inventoryFigures(sql`can_totals`)}, 'liquor', ${inventoryFigures(sql`liquor_totals`)}) as inventory
    from drink_totals cross join can_totals cross join liquor_totals
  `;
}

export async function valuationAt(db: PostgresJsDatabase, at?: Date): Promise<InventoryValuation> {
  const time = sql`valuation.at`;
  // Read all totals in one statement so they share a snapshot while records are being corrected.
  const [totals] = await db.execute<Omit<InventoryValuation, "at"> & { at: Date }>(sql`
    select valuation.at, inventory."knownPurchaseValueMinor", inventory."drinkPurchaseValueMinor", inventory."liquorPurchaseValueMinor",
      inventory."unknownCostUnits", inventory."unknownCostBottles", inventory."sellingValueMinor", inventory.inventory
    from (select ${at ? sql`${at.toISOString()}::timestamptz` : sql`statement_timestamp()`} as at) valuation
    cross join lateral (${stockAndValueAt(time)}) inventory
  `);
  if (!totals) throw new Error("Valuation totals query returned no record.");
  return { ...totals, at: totals.at.toISOString() };
}
