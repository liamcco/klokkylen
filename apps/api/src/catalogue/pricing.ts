import { sql, type SQLWrapper } from "drizzle-orm";
import { defaultLiquorSellingPriceMinor } from "@klokkylen/contracts/catalogue";

/**
 * The selling price of a product at a time: per unit for unit drinks, per shot for liquor. It is the amount of the
 * latest saved, non-voided price record whose effective date, an Oslo calendar date, is not after the time's Oslo date.
 */
export function sellingPriceAt(productId: SQLWrapper, through: SQLWrapper) {
  return sql<number | null>`(
    select price.amount_minor from klokkylen.price_records price
    join klokkylen.records record on record.id = price.record_id
    where price.product_id = ${productId} and record.status = 'saved'
      and price.effective_date <= (${through} at time zone 'Europe/Oslo')::date
    order by price.effective_date desc, record.recorded_at desc, record.id desc limit 1
  )`;
}

export function liquorSellingPriceAt(productId: SQLWrapper, through: SQLWrapper) {
  return sql<number>`coalesce(${sellingPriceAt(productId, through)}, ${defaultLiquorSellingPriceMinor})`;
}

export function cataloguePriceAt(at: Date) {
  // Qualify the outer columns explicitly in nested SQL used by single-table Drizzle selects.
  const productId = sql`"products"."id"`;
  const through = sql`${at.toISOString()}::timestamptz`;
  return sql<number | null>`case "products"."kind"
    when 'liquor' then ${liquorSellingPriceAt(productId, through)}
    when 'unit' then ${sellingPriceAt(productId, through)}
  end`;
}
