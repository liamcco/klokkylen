import { sql, type SQLWrapper } from "drizzle-orm";

export function liquorValue(ml: SQLWrapper, price: SQLWrapper) {
  return sql`(${ml})::numeric * (${price}) / coalesce(product.pour_ml, 40)`;
}

// One Standardglas contains 12 g of alcohol; ethanol has a density of 0.789 g/ml.
export function standardDrinks(ml: SQLWrapper) {
  return sql`${ml}::numeric * product.alcohol_by_volume * 0.789 / 1200`;
}

export function inventoryFigures(totals: SQLWrapper) {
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
