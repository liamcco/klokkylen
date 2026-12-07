import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, numeric, pgSchema, primaryKey, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { containers, productKinds, shelves } from "../../../../shared/catalogue";

export const klokkylen = pgSchema("klokkylen");

export const productKind = klokkylen.enum("product_kind", productKinds);
export const shelf = klokkylen.enum("shelf", shelves);
export const container = klokkylen.enum("container", containers);

export const products = klokkylen.table("products", {
  id: uuid().defaultRandom().primaryKey(),
  name: text().notNull(),
  kind: productKind().notNull(),
  shelf: shelf(),
  container: container(),
  volumeMl: integer("volume_ml"),
  alcoholByVolume: numeric("alcohol_by_volume", { precision: 5, scale: 2, mode: "number" }),
  active: boolean().notNull().default(true),
}, (table) => [
  check("products_shelf_matches_kind", sql`(${table.kind} = 'unit') = (${table.shelf} is not null)`),
  check("products_container_matches_kind", sql`(${table.kind} = 'unit') = (${table.container} is not null)`),
  check("products_positive_volume", sql`${table.volumeMl} > 0`),
  check("products_abv_range", sql`${table.alcoholByVolume} between 0 and 100`),
  check("products_alcohol_free_shelf", sql`${table.shelf} <> 'alcohol-free' or ${table.alcoholByVolume} = 0`),
]);

export const productBarcodes = klokkylen.table("product_barcodes", {
  barcode: text().primaryKey(),
  productId: uuid("product_id").notNull().references(() => products.id),
}, (table) => [index("product_barcodes_product_idx").on(table.productId)]);

export const sellingPrices = klokkylen.table("selling_prices", {
  id: uuid().defaultRandom().primaryKey(),
  productId: uuid("product_id").notNull().references(() => products.id),
  effectiveDate: date("effective_date").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  revision: integer().notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  unique("selling_prices_product_date").on(table.productId, table.effectiveDate),
  check("selling_prices_nonnegative_amount", sql`${table.amountMinor} >= 0`),
]);

export const priceCorrections = klokkylen.table("price_corrections", {
  priceId: uuid("price_id").notNull().references(() => sellingPrices.id),
  revision: integer().notNull(),
  previousAmountMinor: integer("previous_amount_minor").notNull(),
  previousEffectiveDate: date("previous_effective_date").notNull(),
  reason: text().notNull(),
  correctedBy: text("corrected_by"),
  correctedAt: timestamp("corrected_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.priceId, table.revision] }),
]);
