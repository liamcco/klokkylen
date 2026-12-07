import { sql, type SQLWrapper } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { InventoryValuation } from "../../../../shared/valuation";
import { purchaseCostAt, sellingPriceAt, stockAt } from "../shipments/queries";

export function stockAndValueAt(time: SQLWrapper) {
  const product = sql`product.id`;
  return sql`
    with drinks as (
      select ${stockAt(product, time)}::numeric as quantity,
        ${purchaseCostAt(product, time)} as purchase_cost,
        ${sellingPriceAt(product, time)} as selling_price
      from klokkylen.products product
      where product.kind = 'unit'
    ), drink_totals as (
      select coalesce(sum(quantity * purchase_cost), 0) as known_purchase,
        coalesce(sum(quantity) filter (where purchase_cost is null), 0) as unknown_units,
        coalesce(sum(quantity * selling_price), 0) as selling,
        coalesce(sum(quantity), 0) as units
      from drinks
    ), liquor_totals as (
      select coalesce(sum(bottle.cost_minor), 0) as known_purchase,
        count(*) filter (where bottle.cost_minor is null) as unknown_bottles,
        count(*) as bottles
      from klokkylen.liquor_bottles bottle
      where bottle.arrived_at <= ${time} and bottle.removed_at is null
        and (bottle.emptied_at is null or bottle.emptied_at > ${time})
    )
    select
      (drink_totals.known_purchase + liquor_totals.known_purchase)::double precision as "knownPurchaseValueMinor",
      liquor_totals.known_purchase::double precision as "liquorPurchaseValueMinor",
      drink_totals.unknown_units::double precision as "unknownCostUnits",
      liquor_totals.unknown_bottles::double precision as "unknownCostBottles",
      drink_totals.selling::double precision as "sellingValueMinor",
      drink_totals.units::double precision as "sellableUnits",
      liquor_totals.bottles::double precision as "presentLiquorBottles"
    from drink_totals cross join liquor_totals
  `;
}

export async function valuationAt(db: PostgresJsDatabase, at: Date): Promise<InventoryValuation> {
  const time = sql`valuation.at`;
  // Read all totals in one statement so they share a snapshot while records are being corrected.
  const [totals] = await db.execute<Omit<InventoryValuation, "at">>(sql`
    with valuation as (
      select ${at.toISOString()}::timestamptz as at
    ), recorded_shipments as (
      select shipment.id, shipment.pant_minor, shipment.returned_pant_minor
      from klokkylen.shipments shipment cross join valuation
      where shipment.arrived_at <= valuation.at
    ), pant_totals as (
      select coalesce(sum(pant_minor), 0) + (
        select coalesce(sum(line.pant_minor), 0)
        from recorded_shipments shipment join klokkylen.shipment_lines line on line.shipment_id = shipment.id
      ) as paid, coalesce(sum(returned_pant_minor), 0) as credited
      from recorded_shipments
    )
    select
      inventory."knownPurchaseValueMinor", inventory."liquorPurchaseValueMinor",
      inventory."unknownCostUnits", inventory."unknownCostBottles", inventory."sellingValueMinor",
      pant_totals.paid::double precision as "pantPaidMinor",
      pant_totals.credited::double precision as "pantCreditedMinor"
    from valuation cross join lateral (${stockAndValueAt(time)}) inventory cross join pant_totals
  `);
  if (!totals) throw new Error("Valuation totals query returned no record.");
  return { at: at.toISOString(), ...totals };
}
