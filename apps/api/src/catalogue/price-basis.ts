import { sql, type SQLWrapper } from "drizzle-orm";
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
