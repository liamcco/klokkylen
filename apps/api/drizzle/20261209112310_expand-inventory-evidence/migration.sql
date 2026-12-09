CREATE TYPE "klokkylen"."bottle_origin" AS ENUM('stock-purchase', 'opening-stock', 'stock-count');--> statement-breakpoint
CREATE TYPE "klokkylen"."price_basis" AS ENUM('per-container', 'per-equivalent-shot');--> statement-breakpoint
ALTER TABLE "klokkylen"."catalogue_changes" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD COLUMN "resolved_quantity" integer;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD COLUMN "superseded_by_count_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD COLUMN "superseded_by_stock_purchase_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottle_history" ADD COLUMN "payload_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottle_history" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD COLUMN "origin" "klokkylen"."bottle_origin";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD COLUMN "removed_stock_purchase_line_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_opening_stock" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."price_corrections" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."selling_prices" ADD COLUMN "price_basis" "klokkylen"."price_basis";--> statement-breakpoint
ALTER TABLE "klokkylen"."selling_prices" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_corrections" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_counts" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_audit" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchase_audit" ADD COLUMN "payload_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_purchases" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."wish_groups" ADD COLUMN "actor_name" text;
--> statement-breakpoint
-- Populate the new evidence fields while old application instances still write the old schema.
CREATE FUNCTION klokkylen.set_price_basis() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.price_basis IS NULL
    OR (TG_OP = 'UPDATE' AND NEW.basis <> OLD.basis AND NEW.price_basis IS NOT DISTINCT FROM OLD.price_basis)
  THEN
    NEW.price_basis := CASE NEW.basis
      WHEN 'unit' THEN 'per-container'::klokkylen.price_basis
      WHEN 'liquor' THEN 'per-equivalent-shot'::klokkylen.price_basis
    END;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER set_price_basis BEFORE INSERT OR UPDATE OF basis ON klokkylen.selling_prices
FOR EACH ROW EXECUTE FUNCTION klokkylen.set_price_basis();
--> statement-breakpoint
CREATE FUNCTION klokkylen.set_bottle_origin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.origin IS NULL THEN
    NEW.origin := CASE
      WHEN NEW.stock_purchase_id IS NOT NULL THEN 'stock-purchase'::klokkylen.bottle_origin
      WHEN EXISTS (
        SELECT 1 FROM klokkylen.liquor_opening_stock opening
        WHERE opening.product_id = NEW.product_id AND opening.recorded_at = NEW.arrived_at
      ) THEN 'opening-stock'::klokkylen.bottle_origin
      ELSE 'stock-count'::klokkylen.bottle_origin
    END;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER set_bottle_origin BEFORE INSERT ON klokkylen.liquor_bottles
FOR EACH ROW EXECUTE FUNCTION klokkylen.set_bottle_origin();
--> statement-breakpoint
CREATE FUNCTION klokkylen.preserve_bottle_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE klokkylen.liquor_bottles
  SET removed_stock_purchase_line_id = OLD.id, stock_purchase_line_id = NULL
  WHERE stock_purchase_line_id = OLD.id;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER preserve_bottle_line BEFORE DELETE ON klokkylen.stock_purchase_lines
FOR EACH ROW EXECUTE FUNCTION klokkylen.preserve_bottle_line();
--> statement-breakpoint
CREATE FUNCTION klokkylen.set_report_resolved_quantity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.count_id IS NOT NULL AND NEW.resolved_quantity IS NULL THEN
    SELECT item.quantity INTO NEW.resolved_quantity
    FROM klokkylen.stock_count_items item
    WHERE item.count_id = NEW.count_id AND item.product_id = NEW.product_id;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER set_report_resolved_quantity BEFORE INSERT OR UPDATE OF count_id ON klokkylen.empty_reports
FOR EACH ROW EXECUTE FUNCTION klokkylen.set_report_resolved_quantity();
--> statement-breakpoint
CREATE FUNCTION klokkylen.capture_actor_name() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.actor_name IS NULL THEN
    NEW.actor_name := COALESCE(to_jsonb(NEW)->>TG_ARGV[1], (
      SELECT account.display_name FROM klokkylen.accounts account
      WHERE account.id = (to_jsonb(NEW)->>TG_ARGV[0])::uuid
    ));
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.catalogue_changes
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', '');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.empty_reports
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('reporter_id', '');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.liquor_bottle_history
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', 'recorded_by');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.liquor_bottles
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', '');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.liquor_opening_stock
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', '');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.price_corrections
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', 'corrected_by');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.selling_prices
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', '');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.stock_count_corrections
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', 'corrected_by');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.stock_counts
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', '');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.stock_purchase_audit
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', 'recorded_by');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.stock_purchases
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', '');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT OR UPDATE OF archived_by ON klokkylen.wish_groups
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('archived_by', '');
