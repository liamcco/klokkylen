import { sql, type SQLWrapper } from "drizzle-orm";
import { defaultLiquorSellingPriceMinor } from "@klokkylen/contracts/catalogue";
import type { products, sellingPrices } from "../db/schema";

type PriceBasis = typeof sellingPrices.$inferSelect.priceBasis;
type ProductKind = typeof products.$inferSelect.kind;

export const priceBasisByProductKind = {
  unit: "per-container",
  liquor: "per-equivalent-shot",
} as const satisfies Record<ProductKind, PriceBasis>;

export function cataloguePriceBasis(kind: SQLWrapper) {
  return sql<PriceBasis>`case ${kind}
    when 'unit' then ${priceBasisByProductKind.unit}::klokkylen.price_basis
    when 'liquor' then ${priceBasisByProductKind.liquor}::klokkylen.price_basis
  end`;
}

export function sellingPriceAt(productId: SQLWrapper, basis: PriceBasis | SQLWrapper, through: SQLWrapper) {
  return sql<number | null>`(
    select price.amount_minor from klokkylen.selling_prices price
    where price.product_id = ${productId} and price.price_basis = ${basis}
      and price.effective_date <= (${through} at time zone 'Europe/Oslo')::date
    order by price.effective_date desc limit 1
  )`;
}

export function liquorSellingPriceAt(productId: SQLWrapper, through: SQLWrapper) {
  return sql<number>`coalesce(
    ${sellingPriceAt(productId, priceBasisByProductKind.liquor, through)}, ${defaultLiquorSellingPriceMinor}
  )`;
}

export function cataloguePriceAt(at: Date) {
  // Qualify the outer columns explicitly in nested SQL used by single-table Drizzle selects.
  const productId = sql`"products"."id"`;
  const through = sql`${at.toISOString()}::timestamptz`;
  return sql<number | null>`case "products"."kind"
    when 'liquor' then ${liquorSellingPriceAt(productId, through)}
    when 'unit' then ${sellingPriceAt(productId, priceBasisByProductKind.unit, through)}
  end`;
}
