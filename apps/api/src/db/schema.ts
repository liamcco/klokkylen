import { sql } from "drizzle-orm";
import { boolean, check, date, foreignKey, index, integer, jsonb, numeric, pgSchema, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { containers, productKinds, shelves } from "@klokkylen/contracts/catalogue";

import type { StockCountDraftItem } from "@klokkylen/contracts/stock-counts";
import type { StoredBottleAction, StoredBottleState } from "../liquor/storage";

export const klokkylen = pgSchema("klokkylen");

export const inventoryOperations = klokkylen.table("inventory_operations", {
  key: uuid().primaryKey(),
  accountId: uuid("account_id"),
  fingerprint: text().notNull(),
  result: jsonb().notNull(),
});

export const productKind = klokkylen.enum("product_kind", productKinds);
export const priceBasis = klokkylen.enum("price_basis", ["per-container", "per-equivalent-shot"]);
export const bottleOrigin = klokkylen.enum("bottle_origin", ["stock-purchase", "opening-stock", "stock-count"]);
export const shelf = klokkylen.enum("shelf", shelves);
export const container = klokkylen.enum("container", containers);

export const products = klokkylen.table("products", {
  id: uuid().defaultRandom().primaryKey(),
  name: text().notNull(),
  description: text(),
  kind: productKind().notNull(),
  shelf: shelf(),
  container: container(),
  volumeMl: integer("volume_ml"),
  alcoholByVolume: numeric("alcohol_by_volume", { precision: 5, scale: 2, mode: "number" }),
  imageUrl: text("image_url"),
  productUrl: text("product_url"),
  defaultPurchasePriceMinor: integer("purchase_price_minor"),
  minLevel: integer("min_level"),
  parLevel: integer("par_level"),
  active: boolean().notNull().default(true),
}, (table) => [
  check("products_nonnegative_min_level", sql`${table.minLevel} >= 0`),
  check("products_par_level_above_min", sql`${table.parLevel} > coalesce(${table.minLevel}, 0)`),
  check("products_levels_on_units", sql`(${table.minLevel} is null and ${table.parLevel} is null) or ${table.kind} = 'unit'`),
  check("products_shelf_matches_kind", sql`(${table.kind} = 'unit') = (${table.shelf} is not null)`),
  check("products_container_matches_kind", sql`(${table.kind} = 'unit') = (${table.container} is not null)`),
  check("products_nonnegative_purchase_price", sql`${table.defaultPurchasePriceMinor} >= 0`),
  check("products_positive_volume", sql`${table.volumeMl} > 0`),
  check("products_abv_range", sql`${table.alcoholByVolume} between 0 and 100`),
  check("products_alcohol_free_explicit_zero_abv", sql`${table.shelf} is distinct from 'alcohol-free' or ${table.alcoholByVolume} is not distinct from 0`),
]);

export const productBarcodes = klokkylen.table("product_barcodes", {
  barcode: text().primaryKey(),
  productId: uuid("product_id").notNull().references(() => products.id),
}, (table) => [index("product_barcodes_product_idx").on(table.productId)]);

export const tags = klokkylen.table("tags", {
  key: text().primaryKey(),
  name: text().notNull(),
});

export const productTags = klokkylen.table("product_tags", {
  productId: uuid("product_id").notNull().references(() => products.id),
  tagKey: text("tag_key").notNull().references(() => tags.key),
}, (table) => [primaryKey({ columns: [table.productId, table.tagKey] })]);

export const catalogueChanges = klokkylen.table("catalogue_changes", {
  id: uuid().defaultRandom().primaryKey(),
  productId: uuid("product_id").notNull().references(() => products.id),
  action: text().$type<"register" | "edit" | "activate" | "deactivate" | "purchase-price">().notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  accountId: uuid("account_id").references(() => accounts.id),
  actorName: text("actor_name"),
}, (table) => [index("catalogue_changes_product_idx").on(table.productId, table.recordedAt)]);

export const sellingPrices = klokkylen.table("selling_prices", {
  id: uuid().defaultRandom().primaryKey(),
  productId: uuid("product_id").notNull().references(() => products.id),
  basis: productKind().notNull().default("unit"),
  priceBasis: priceBasis("price_basis").notNull(),
  effectiveDate: date("effective_date").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  revision: integer().notNull().default(1),
  accountId: uuid("account_id").references(() => accounts.id),
  actorName: text("actor_name"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  unique("selling_prices_product_basis_date").on(table.productId, table.basis, table.effectiveDate),
  unique("selling_prices_product_price_basis_date").on(table.productId, table.priceBasis, table.effectiveDate),
  check("selling_prices_nonnegative_amount", sql`${table.amountMinor} >= 0`),
]);

export const priceCorrections = klokkylen.table("price_corrections", {
  priceId: uuid("price_id").notNull().references(() => sellingPrices.id),
  revision: integer().notNull(),
  previousAmountMinor: integer("previous_amount_minor").notNull(),
  previousEffectiveDate: date("previous_effective_date").notNull(),
  reason: text().notNull(),
  correctedBy: text("corrected_by"),
  accountId: uuid("account_id").references(() => accounts.id),
  actorName: text("actor_name"),
  correctedAt: timestamp("corrected_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.priceId, table.revision] }),
]);

export const stockCounts = klokkylen.table("stock_counts", {
  id: uuid().defaultRandom().primaryKey(),
  countedAt: timestamp("counted_at", { withTimezone: true }).notNull().defaultNow(),
  accountId: uuid("account_id").references(() => accounts.id),
  actorName: text("actor_name"),
  savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
  withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
});

export const stockCountDrafts = klokkylen.table("stock_count_draft", {
  slot: integer().primaryKey().default(1),
  id: uuid().defaultRandom().notNull(),
  openedAt: timestamp("opened_at", { withTimezone: true }).notNull(),
  revision: integer().notNull().default(0),
  items: jsonb().$type<StockCountDraftItem[]>().notNull().default([]),
  editors: jsonb().$type<Record<string, { accountId: string | null; seenAt: number }>>().notNull().default({}),
  countId: uuid("count_id").references(() => stockCounts.id),
}, (table) => [
  check("stock_count_draft_single_slot", sql`${table.slot} = 1`),
]);

export const stockCountItems = klokkylen.table("stock_count_items", {
  countId: uuid("count_id").notNull().references(() => stockCounts.id),
  productId: uuid("product_id").notNull().references(() => products.id),
  quantity: integer().notNull(),
  openingUnitCostMinor: integer("opening_unit_cost_minor"),
  note: text(),
  revision: integer().notNull().default(1),
}, (table) => [
  primaryKey({ columns: [table.countId, table.productId] }),
  index("stock_count_items_product_idx").on(table.productId),
  uniqueIndex("stock_count_items_opening_cost_product_idx").on(table.productId)
    .where(sql`${table.openingUnitCostMinor} is not null`),
  check("stock_count_items_nonnegative_quantity", sql`${table.quantity} >= 0`),
  check("stock_count_items_nonnegative_opening_cost", sql`${table.openingUnitCostMinor} >= 0`),
]);

export const stockCountCorrections = klokkylen.table("stock_count_corrections", {
  countId: uuid("count_id").notNull(),
  productId: uuid("product_id").notNull(),
  revision: integer().notNull(),
  previousQuantity: integer("previous_quantity").notNull(),
  previousOpeningUnitCostMinor: integer("previous_opening_unit_cost_minor"),
  previousNote: text("previous_note"),
  reason: text(),
  correctedBy: text("corrected_by"),
  accountId: uuid("account_id").references(() => accounts.id),
  actorName: text("actor_name"),
  correctedAt: timestamp("corrected_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.countId, table.productId, table.revision] }),
  foreignKey({
    columns: [table.countId, table.productId],
    foreignColumns: [stockCountItems.countId, stockCountItems.productId],
  }),
]);

export const liquorOpeningStock = klokkylen.table("liquor_opening_stock", {
  productId: uuid("product_id").primaryKey().references(() => products.id),
  accountId: uuid("account_id").references(() => accounts.id),
  actorName: text("actor_name"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const liquorBottles = klokkylen.table("liquor_bottles", {
  id: uuid().defaultRandom().primaryKey(),
  productId: uuid("product_id").notNull().references(() => products.id),
  // Purchased bottles move to the stock ledger. Until then no bottle is created by an Inköp.
  stockPurchaseId: uuid("stock_purchase_id"),
  accountId: uuid("account_id").references(() => accounts.id),
  actorName: text("actor_name"),
  origin: bottleOrigin().notNull(),
  removedStockPurchaseLineId: uuid("removed_stock_purchase_line_id"),
  stockPurchaseLineId: uuid("stock_purchase_line_id"),
  arrivedAt: timestamp("arrived_at", { withTimezone: true }).notNull(),
  openedAt: timestamp("opened_at", { withTimezone: true }),
  emptiedAt: timestamp("emptied_at", { withTimezone: true }),
  costMinor: numeric("cost_minor", { mode: "number" }),
  removedAt: timestamp("removed_at", { withTimezone: true }),
  revision: integer().notNull().default(0),
}, (table) => [
  check("liquor_bottles_origin", sql`(${table.origin} = 'stock-purchase') = (${table.stockPurchaseId} is not null)
    and (${table.stockPurchaseLineId} is null or ${table.stockPurchaseId} is not null)
    and (${table.removedStockPurchaseLineId} is null or (${table.stockPurchaseId} is not null and ${table.stockPurchaseLineId} is null))`),
  index("liquor_bottles_product_idx").on(table.productId, table.arrivedAt, table.id),
  index("liquor_bottles_stock_purchase_line_idx").on(table.stockPurchaseLineId),
  check("liquor_bottles_nonnegative_cost", sql`${table.costMinor} >= 0`),
  check("liquor_bottles_chronology", sql`${table.openedAt} >= ${table.arrivedAt} and ${table.emptiedAt} >= coalesce(${table.openedAt}, ${table.arrivedAt})`),
]);

export const liquorBottleHistory = klokkylen.table("liquor_bottle_history", {
  bottleId: uuid("bottle_id").notNull().references(() => liquorBottles.id),
  revision: integer().notNull(),
  action: text().$type<StoredBottleAction>().notNull(),
  payloadVersion: integer("payload_version").$type<1>().notNull().default(1),
  previous: jsonb().$type<StoredBottleState>().notNull(),
  reason: text(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  recordedBy: text("recorded_by"),
  accountId: uuid("account_id").references(() => accounts.id),
  actorName: text("actor_name"),
}, (table) => [
  primaryKey({ columns: [table.bottleId, table.revision] }),
  check("liquor_bottle_history_payload_version", sql`${table.payloadVersion} = 1`),
]);

/** A CSK Hub member, identified by the verified issuer and subject from sign-in. */
export const accounts = klokkylen.table("accounts", {
  id: uuid().defaultRandom().primaryKey(),
  issuer: text().notNull(),
  subject: text().notNull(),
  displayName: text("display_name"),
  hasAdminHistory: boolean("has_admin_history").notNull().default(false),
}, (table) => [unique("accounts_issuer_subject").on(table.issuer, table.subject)]);

export const emptyReports = klokkylen.table("empty_reports", {
  id: uuid().defaultRandom().primaryKey(),
  productId: uuid("product_id").notNull().references(() => products.id),
  reporterId: uuid("reporter_id").notNull().references(() => accounts.id),
  actorName: text("actor_name"),
  reportedAt: timestamp("reported_at", { withTimezone: true }).notNull().defaultNow(),
  countId: uuid("count_id").unique().references(() => stockCounts.id),
  decision: text().$type<"confirmed" | "denied">(),
  resolvedQuantity: integer("resolved_quantity"),
  supersededAt: timestamp("superseded_at", { withTimezone: true }),
  supersededByCountId: uuid("superseded_by_count_id"),
  supersededByStockPurchaseId: uuid("superseded_by_stock_purchase_id"),
}, (table) => [
  foreignKey({
    name: "empty_reports_resolving_observation",
    columns: [table.countId, table.productId],
    foreignColumns: [stockCountItems.countId, stockCountItems.productId],
  }),
  foreignKey({
    name: "empty_reports_superseding_observation",
    columns: [table.supersededByCountId, table.productId],
    foreignColumns: [stockCountItems.countId, stockCountItems.productId],
  }),
  foreignKey({
    name: "empty_reports_superseding_stock_purchase",
    columns: [table.supersededByStockPurchaseId],
    foreignColumns: [records.id],
  }),
  uniqueIndex("empty_reports_pending_product_idx").on(table.productId)
    .where(sql`${table.countId} is null and ${table.supersededAt} is null`),
  check("empty_reports_supersession", sql`
    (${table.supersededAt} is null and ${table.supersededByCountId} is null and ${table.supersededByStockPurchaseId} is null)
    or (${table.supersededAt} is not null and ${table.countId} is null
      and ((${table.supersededByCountId} is null) <> (${table.supersededByStockPurchaseId} is null)))`),
  check("empty_reports_resolved_quantity", sql`(${table.countId} is null) = (${table.resolvedQuantity} is null)
    and ${table.resolvedQuantity} >= 0`),
  check("empty_reports_resolution", sql`(${table.countId} is null) = (${table.decision} is null)
    and ${table.decision} in ('confirmed', 'denied')`),
]);

export const drinkHearts = klokkylen.table("drink_hearts", {
  productId: uuid("product_id").notNull().references(() => products.id),
  accountId: uuid("account_id").notNull().references(() => accounts.id),
}, (table) => [primaryKey({ columns: [table.productId, table.accountId] })]);

/**
 * A four-hour Klokkylen session. Only the digest of its token is stored. The Hub access token lets
 * the server recheck the admin claim through UserInfo until the token expires.
 */
export const sessions = klokkylen.table("sessions", {
  tokenDigest: text("token_digest").primaryKey(),
  accountId: uuid("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  hubAccessToken: text("hub_access_token").notNull(),
  hubTokenExpiresAt: timestamp("hub_token_expires_at", { withTimezone: true }).notNull(),
  admin: boolean().notNull(),
  adminCheckedAt: timestamp("admin_checked_at", { withTimezone: true }).notNull(),
}, (table) => [index("sessions_expires_idx").on(table.expiresAt)]);

export const wishGroups = klokkylen.table("wish_groups", {
  id: uuid().defaultRandom().primaryKey(),
  productNumber: text("product_number").notNull(),
  productUrl: text("product_url").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  archivedBy: uuid("archived_by").references(() => accounts.id),
  actorName: text("actor_name"),
}, (table) => [
  uniqueIndex("wish_groups_active_product_idx").on(table.productNumber).where(sql`${table.archivedAt} is null`),
  check("wish_groups_archive", sql`(${table.archivedAt} is null) = (${table.archivedBy} is null)`),
]);

export const drinkWishes = klokkylen.table("drink_wishes", {
  groupId: uuid("group_id").notNull().references(() => wishGroups.id),
  accountId: uuid("account_id").notNull().references(() => accounts.id),
}, (table) => [primaryKey({ columns: [table.groupId, table.accountId] })]);

// Stock ledger (ADR 0003). Only apps/api/src/ledger writes records, record lines, movements and balances.

export const recordKind = klokkylen.enum("record_kind", [
  "stock-purchase", "stock-count", "waste", "representation", "bottle-opening", "price", "sale",
]);
export const recordStatus = klokkylen.enum("record_status", ["saved", "void"]);
export const wasteReason = klokkylen.enum("waste_reason", ["broken", "expired", "spilt"]);

/** A place Inköp are bought from, such as Systembolaget or Coop. Names are unique ignoring case. */
export const suppliers = klokkylen.table("suppliers", {
  id: uuid().defaultRandom().primaryKey(),
  name: text().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("suppliers_name_lower_idx").on(sql`lower(${table.name})`),
  check("suppliers_name_not_blank", sql`btrim(${table.name}) <> ''`),
]);

export const records = klokkylen.table("records", {
  id: uuid().defaultRandom().primaryKey(),
  kind: recordKind().notNull(),
  status: recordStatus().notNull().default("saved"),
  effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
  note: text(),
  /** Why a record takes effect more than 7 days before it was recorded. */
  backdatingReason: text("backdating_reason"),
  accountId: uuid("account_id").references(() => accounts.id),
  actorName: text("actor_name"),
  /** Why the drinks were written off. Set on, and required for, waste records. */
  wasteReason: wasteReason("waste_reason"),
  /** Set on stock purchases. */
  supplierId: uuid("supplier_id").references(() => suppliers.id),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidedBy: uuid("voided_by").references(() => accounts.id),
  voidedByName: text("voided_by_name"),
  voidReason: text("void_reason"),
}, (table) => [
  index("records_effective_idx").on(table.effectiveAt, table.recordedAt, table.id),
  index("records_kind_idx").on(table.kind, table.effectiveAt),
  index("records_recorded_idx").on(table.recordedAt),
  check("records_void", sql`(${table.status} = 'void') = (${table.voidedAt} is not null)
    and (${table.voidedAt} is null or ${table.voidReason} is not null)`),
  check("records_waste_reason", sql`(${table.kind} = 'waste') = (${table.wasteReason} is not null)`),
  check("records_effective_not_after_recorded", sql`${table.effectiveAt} <= ${table.recordedAt}`),
  check("records_backdating_reason", sql`${table.effectiveAt} >= ${table.recordedAt} - interval '168 hours'
    or ${table.backdatingReason} is not null`),
]);

export const recordLines = klokkylen.table("record_lines", {
  id: uuid().defaultRandom().primaryKey(),
  recordId: uuid("record_id").notNull().references(() => records.id),
  position: integer().notNull(),
  productId: uuid("product_id").notNull().references(() => products.id),
  /** The quantity the line states, in the product's stock unit. */
  quantity: integer().notNull(),
  unitCostMinor: numeric("unit_cost_minor", { mode: "number" }),
  note: text(),
}, (table) => [
  unique("record_lines_position").on(table.recordId, table.position),
  index("record_lines_product_idx").on(table.productId),
  check("record_lines_nonnegative", sql`${table.quantity} >= 0 and ${table.unitCostMinor} >= 0`),
]);

/**
 * One product's change in stock from a record line, with the running balance and average cost after it.
 * Movements are ordered by effective time, precedence, recorded time, record ID and sequence.
 */
export const stockMovements = klokkylen.table("stock_movements", {
  id: uuid().defaultRandom().primaryKey(),
  recordId: uuid("record_id").notNull().references(() => records.id),
  recordLineId: uuid("record_line_id").notNull().references(() => recordLines.id),
  productId: uuid("product_id").notNull().references(() => products.id),
  effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
  /** At the same effective time a movement with higher precedence posts later, so a count overrides arrivals. */
  precedence: smallint().notNull().default(0),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
  sequence: integer().notNull(),
  quantity: integer().notNull(),
  unitCostMinor: numeric("unit_cost_minor", { mode: "number" }).notNull(),
  balanceAfter: integer("balance_after").notNull(),
  averageCostAfterMinor: numeric("average_cost_after_minor", { mode: "number" }).notNull(),
}, (table) => [
  unique("stock_movements_sequence").on(table.recordId, table.sequence),
  index("stock_movements_product_order_idx").on(
    table.productId, table.effectiveAt, table.precedence, table.recordedAt, table.recordId, table.sequence,
  ),
  index("stock_movements_record_line_idx").on(table.recordLineId),
]);

export const productBalances = klokkylen.table("product_balances", {
  productId: uuid("product_id").primaryKey().references(() => products.id),
  quantity: integer().notNull(),
  averageCostMinor: numeric("average_cost_minor", { mode: "number" }).notNull(),
});

/** Receipt details of a stock purchase record. */
export const purchaseReceipts = klokkylen.table("purchase_receipts", {
  recordId: uuid("record_id").primaryKey().references(() => records.id),
  receiptTotalMinor: integer("receipt_total_minor"),
  pantMinor: integer("pant_minor"),
  returnedPantMinor: integer("returned_pant_minor").notNull().default(0),
}, (table) => [
  check("purchase_receipts_pant_nonnegative", sql`${table.pantMinor} >= 0 and ${table.returnedPantMinor} >= 0`),
]);

export const purchaseReceiptLines = klokkylen.table("purchase_receipt_lines", {
  recordLineId: uuid("record_line_id").primaryKey().references(() => recordLines.id),
  packs: integer().notNull(),
  unitsPerPack: integer("units_per_pack"),
  netAmountMinor: integer("net_amount_minor").notNull(),
  pantMinor: integer("pant_minor"),
}, (table) => [
  check("purchase_receipt_lines_positive_quantity", sql`${table.packs} > 0 and ${table.unitsPerPack} > 0`),
  check("purchase_receipt_lines_nonnegative_amounts", sql`${table.netAmountMinor} >= 0 and ${table.pantMinor} >= 0`),
]);
