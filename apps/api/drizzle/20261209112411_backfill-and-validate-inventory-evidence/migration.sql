-- A shelf label is not ABV evidence. Correct any unknown legacy values from verified product data.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM klokkylen.products
    WHERE shelf = 'alcohol-free' AND alcohol_by_volume IS DISTINCT FROM 0
  ) THEN
    RAISE EXCEPTION 'Verify and correct legacy alcohol-free products before validating explicit zero ABV';
  END IF;
END;
$$;
--> statement-breakpoint
UPDATE klokkylen.selling_prices
SET price_basis = CASE basis
  WHEN 'unit' THEN 'per-container'::klokkylen.price_basis
  WHEN 'liquor' THEN 'per-equivalent-shot'::klokkylen.price_basis
END
WHERE price_basis IS NULL;
--> statement-breakpoint
UPDATE klokkylen.liquor_bottles bottle
SET origin = CASE
  WHEN bottle.stock_purchase_id IS NOT NULL THEN 'stock-purchase'::klokkylen.bottle_origin
  WHEN EXISTS (
    SELECT 1 FROM klokkylen.liquor_opening_stock opening
    WHERE opening.product_id = bottle.product_id AND opening.recorded_at = bottle.arrived_at
  ) THEN 'opening-stock'::klokkylen.bottle_origin
  ELSE 'stock-count'::klokkylen.bottle_origin
END
WHERE bottle.origin IS NULL;
--> statement-breakpoint
-- Revision 1 preserves the first observation if the resolving count has since been corrected.
UPDATE klokkylen.empty_reports report
SET resolved_quantity = COALESCE(correction.previous_quantity, item.quantity)
FROM klokkylen.stock_count_items item
LEFT JOIN klokkylen.stock_count_corrections correction
  ON correction.count_id = item.count_id AND correction.product_id = item.product_id AND correction.revision = 1
WHERE report.count_id = item.count_id AND report.product_id = item.product_id
  AND report.resolved_quantity IS NULL;
--> statement-breakpoint
-- Keep legacy attribution where available. Otherwise capture the name known at migration time.
DO $$
DECLARE
  source record;
BEGIN
  FOR source IN SELECT * FROM (VALUES
    ('catalogue_changes', 'account_id', NULL),
    ('empty_reports', 'reporter_id', NULL),
    ('liquor_bottle_history', 'account_id', 'recorded_by'),
    ('liquor_bottles', 'account_id', NULL),
    ('liquor_opening_stock', 'account_id', NULL),
    ('price_corrections', 'account_id', 'corrected_by'),
    ('selling_prices', 'account_id', NULL),
    ('stock_count_corrections', 'account_id', 'corrected_by'),
    ('stock_counts', 'account_id', NULL),
    ('stock_purchase_audit', 'account_id', 'recorded_by'),
    ('stock_purchases', 'account_id', NULL),
    ('wish_groups', 'archived_by', NULL)
  ) AS fields(table_name, account_column, legacy_column)
  LOOP
    EXECUTE format(
      'UPDATE klokkylen.%I audit SET actor_name = coalesce(to_jsonb(audit)->>%L, (
        SELECT account.display_name FROM klokkylen.accounts account WHERE account.id = audit.%I
      )) WHERE actor_name IS NULL',
      source.table_name, source.legacy_column, source.account_column
    );
  END LOOP;
END;
$$;
--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ALTER COLUMN "origin" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."selling_prices" ALTER COLUMN "price_basis" SET NOT NULL;--> statement-breakpoint
DROP INDEX "klokkylen"."empty_reports_pending_product_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "empty_reports_pending_product_idx" ON "klokkylen"."empty_reports" ("product_id") WHERE "count_id" is null and "superseded_at" is null;--> statement-breakpoint
ALTER TABLE "klokkylen"."selling_prices" ADD CONSTRAINT "selling_prices_product_price_basis_date" UNIQUE("product_id","price_basis","effective_date");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_lines" ADD CONSTRAINT "stock_purchase_lines_bottle_source" UNIQUE("id","stock_purchase_id","product_id");--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_resolving_observation" FOREIGN KEY ("count_id","product_id") REFERENCES "klokkylen"."stock_count_items"("count_id","product_id") NOT VALID;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_superseding_observation" FOREIGN KEY ("superseded_by_count_id","product_id") REFERENCES "klokkylen"."stock_count_items"("count_id","product_id") NOT VALID;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_superseding_stock_purchase" FOREIGN KEY ("superseded_by_stock_purchase_id") REFERENCES "klokkylen"."stock_purchases"("id") NOT VALID;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD CONSTRAINT "liquor_bottles_matching_stock_purchase_line" FOREIGN KEY ("stock_purchase_line_id","stock_purchase_id","product_id") REFERENCES "klokkylen"."stock_purchase_lines"("id","stock_purchase_id","product_id") NOT VALID;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_supersession" CHECK (
    ("superseded_at" is null and "superseded_by_count_id" is null and "superseded_by_stock_purchase_id" is null)
    or ("superseded_at" is not null and "count_id" is null
      and (("superseded_by_count_id" is null) <> ("superseded_by_stock_purchase_id" is null)))) NOT VALID;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_resolved_quantity" CHECK (("count_id" is null) = ("resolved_quantity" is null)
    and "resolved_quantity" >= 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottle_history" ADD CONSTRAINT "liquor_bottle_history_payload_version" CHECK ("payload_version" = 1) NOT VALID;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD CONSTRAINT "liquor_bottles_origin" CHECK (("origin" = 'stock-purchase') = ("stock_purchase_id" is not null)
    and ("stock_purchase_line_id" is null or "stock_purchase_id" is not null)
    and ("removed_stock_purchase_line_id" is null or ("stock_purchase_id" is not null and "stock_purchase_line_id" is null))) NOT VALID;--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD CONSTRAINT "products_alcohol_free_explicit_zero_abv" CHECK ("shelf" is distinct from 'alcohol-free' or "alcohol_by_volume" is not distinct from 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_audit" ADD CONSTRAINT "stock_purchase_audit_payload_version" CHECK ("payload_version" = 1) NOT VALID;
--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" VALIDATE CONSTRAINT "empty_reports_resolving_observation";
--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" VALIDATE CONSTRAINT "empty_reports_superseding_observation";
--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" VALIDATE CONSTRAINT "empty_reports_superseding_stock_purchase";
--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" VALIDATE CONSTRAINT "liquor_bottles_matching_stock_purchase_line";
--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" VALIDATE CONSTRAINT "empty_reports_supersession";
--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" VALIDATE CONSTRAINT "empty_reports_resolved_quantity";
--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottle_history" VALIDATE CONSTRAINT "liquor_bottle_history_payload_version";
--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" VALIDATE CONSTRAINT "liquor_bottles_origin";
--> statement-breakpoint
ALTER TABLE "klokkylen"."products" VALIDATE CONSTRAINT "products_alcohol_free_explicit_zero_abv";
--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_audit" VALIDATE CONSTRAINT "stock_purchase_audit_payload_version";
--> statement-breakpoint
ALTER TABLE "klokkylen"."products" DROP CONSTRAINT "products_alcohol_free_shelf";
