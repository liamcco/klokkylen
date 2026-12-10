CREATE SCHEMA "klokkylen";
--> statement-breakpoint
CREATE TYPE "klokkylen"."container" AS ENUM('can', 'bottle');--> statement-breakpoint
CREATE TYPE "klokkylen"."product_kind" AS ENUM('unit', 'liquor');--> statement-breakpoint
CREATE TYPE "klokkylen"."record_kind" AS ENUM('stock-purchase', 'stock-count', 'waste', 'representation', 'bottle-opening', 'price', 'sale', 'bottle-emptying');--> statement-breakpoint
CREATE TYPE "klokkylen"."record_status" AS ENUM('saved', 'void');--> statement-breakpoint
CREATE TYPE "klokkylen"."shelf" AS ENUM('beer', 'cider-seltzer', 'alcohol-free', 'other');--> statement-breakpoint
CREATE TYPE "klokkylen"."waste_reason" AS ENUM('broken', 'expired', 'spilt');--> statement-breakpoint
CREATE TABLE "klokkylen"."accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"issuer" text NOT NULL,
	"subject" text NOT NULL,
	"display_name" text,
	"has_admin_history" boolean DEFAULT false NOT NULL,
	CONSTRAINT "accounts_issuer_subject" UNIQUE("issuer","subject")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."catalogue_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"product_id" uuid NOT NULL,
	"action" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"account_id" uuid,
	"actor_name" text
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."drink_hearts" (
	"product_id" uuid,
	"account_id" uuid,
	CONSTRAINT "drink_hearts_pkey" PRIMARY KEY("product_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."drink_wishes" (
	"group_id" uuid,
	"account_id" uuid,
	CONSTRAINT "drink_wishes_pkey" PRIMARY KEY("group_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."empty_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"product_id" uuid NOT NULL,
	"reporter_id" uuid NOT NULL,
	"actor_name" text,
	"reported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"count_id" uuid UNIQUE,
	"decision" text,
	"resolved_quantity" integer,
	"superseded_at" timestamp with time zone,
	"superseded_by_count_id" uuid,
	"superseded_by_stock_purchase_id" uuid,
	CONSTRAINT "empty_reports_supersession" CHECK (
    ("superseded_at" is null and "superseded_by_count_id" is null and "superseded_by_stock_purchase_id" is null)
    or ("superseded_at" is not null and "count_id" is null
      and (("superseded_by_count_id" is null) <> ("superseded_by_stock_purchase_id" is null)))),
	CONSTRAINT "empty_reports_resolved_quantity" CHECK (("count_id" is null) = ("resolved_quantity" is null)
    and "resolved_quantity" >= 0),
	CONSTRAINT "empty_reports_resolution" CHECK (("count_id" is null) = ("decision" is null)
    and "decision" in ('confirmed', 'denied'))
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."inventory_operations" (
	"key" uuid PRIMARY KEY,
	"account_id" uuid,
	"fingerprint" text NOT NULL,
	"result" jsonb NOT NULL,
	"expires_at" timestamp with time zone DEFAULT clock_timestamp() + interval '24 hours' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."liquor_bottles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"product_id" uuid NOT NULL,
	"record_line_id" uuid NOT NULL,
	"cost_minor" numeric NOT NULL,
	"volume_ml" integer NOT NULL,
	"remaining_ml" integer DEFAULT 0 NOT NULL,
	"opened_at" timestamp with time zone,
	CONSTRAINT "liquor_bottles_positive_volume" CHECK ("volume_ml" > 0),
	CONSTRAINT "liquor_bottles_nonnegative_cost" CHECK ("cost_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."price_records" (
	"record_id" uuid PRIMARY KEY,
	"product_id" uuid NOT NULL,
	"effective_date" date NOT NULL,
	"amount_minor" integer NOT NULL,
	CONSTRAINT "price_records_nonnegative_amount" CHECK ("amount_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."product_balances" (
	"product_id" uuid PRIMARY KEY,
	"quantity" integer NOT NULL,
	"average_cost_minor" numeric NOT NULL,
	"average_cost_known" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."product_barcodes" (
	"barcode" text PRIMARY KEY,
	"product_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."product_tags" (
	"product_id" uuid,
	"tag_key" text,
	CONSTRAINT "product_tags_pkey" PRIMARY KEY("product_id","tag_key")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"description" text,
	"kind" "klokkylen"."product_kind" NOT NULL,
	"shelf" "klokkylen"."shelf",
	"container" "klokkylen"."container",
	"volume_ml" integer,
	"alcohol_by_volume" numeric(5,2),
	"image_url" text,
	"product_url" text,
	"purchase_price_minor" integer,
	"min_level" integer,
	"par_level" integer,
	"pour_ml" integer,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "products_nonnegative_min_level" CHECK ("min_level" >= 0),
	CONSTRAINT "products_nonnegative_par_level" CHECK ("par_level" >= 0),
	CONSTRAINT "products_pour_ml_on_liquor" CHECK ("pour_ml" is null or ("kind" = 'liquor' and "pour_ml" > 0)),
	CONSTRAINT "products_shelf_matches_kind" CHECK (("kind" = 'unit') = ("shelf" is not null)),
	CONSTRAINT "products_container_matches_kind" CHECK (("kind" = 'unit') = ("container" is not null)),
	CONSTRAINT "products_nonnegative_purchase_price" CHECK ("purchase_price_minor" >= 0),
	CONSTRAINT "products_positive_volume" CHECK ("volume_ml" > 0),
	CONSTRAINT "products_abv_range" CHECK ("alcohol_by_volume" between 0 and 100),
	CONSTRAINT "products_alcohol_free_explicit_zero_abv" CHECK ("shelf" is distinct from 'alcohol-free' or "alcohol_by_volume" is not distinct from 0)
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."purchase_receipt_lines" (
	"record_line_id" uuid PRIMARY KEY,
	"packs" integer NOT NULL,
	"units_per_pack" integer,
	"net_amount_minor" integer NOT NULL,
	"pant_minor" integer,
	CONSTRAINT "purchase_receipt_lines_positive_quantity" CHECK ("packs" > 0 and "units_per_pack" > 0),
	CONSTRAINT "purchase_receipt_lines_nonnegative_amounts" CHECK ("net_amount_minor" >= 0 and "pant_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."purchase_receipts" (
	"record_id" uuid PRIMARY KEY,
	"receipt_total_minor" integer,
	"pant_minor" integer,
	"returned_pant_minor" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "purchase_receipts_pant_nonnegative" CHECK ("pant_minor" >= 0 and "returned_pant_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."record_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"record_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"unit_cost_minor" numeric,
	"bottle_id" uuid,
	"note" text,
	CONSTRAINT "record_lines_position" UNIQUE("record_id","position"),
	CONSTRAINT "record_lines_nonnegative" CHECK ("quantity" >= 0 and "unit_cost_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"kind" "klokkylen"."record_kind" NOT NULL,
	"status" "klokkylen"."record_status" DEFAULT 'saved'::"klokkylen"."record_status" NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"note" text,
	"backdating_reason" text,
	"account_id" uuid,
	"actor_name" text,
	"waste_reason" "klokkylen"."waste_reason",
	"supplier_id" uuid,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"voided_by_name" text,
	"void_reason" text,
	"voided_movements" jsonb,
	CONSTRAINT "records_void" CHECK (("status" = 'void') = ("voided_at" is not null)
    and ("voided_at" is null or "void_reason" is not null)),
	CONSTRAINT "records_waste_reason" CHECK (("kind" = 'waste') = ("waste_reason" is not null)),
	CONSTRAINT "records_effective_not_after_recorded" CHECK ("kind" = 'price' or "effective_at" <= "recorded_at"),
	CONSTRAINT "records_backdating_reason" CHECK ("kind" = 'price' or "effective_at" >= "recorded_at" - interval '168 hours'
    or "backdating_reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."sessions" (
	"token_digest" text PRIMARY KEY,
	"account_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"hub_access_token" text NOT NULL,
	"hub_token_expires_at" timestamp with time zone NOT NULL,
	"admin" boolean NOT NULL,
	"admin_checked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."stock_count_records" (
	"record_id" uuid PRIMARY KEY,
	"partial" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"record_id" uuid NOT NULL,
	"record_line_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"precedence" smallint DEFAULT 0 NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"sequence" integer NOT NULL,
	"quantity" integer NOT NULL,
	"unit_cost_minor" numeric NOT NULL,
	"balance_after" integer NOT NULL,
	"average_cost_after_minor" numeric NOT NULL,
	"bottle_id" uuid,
	"bottle_remaining_after_ml" integer,
	"average_cost_known_after" boolean NOT NULL,
	CONSTRAINT "stock_movements_sequence" UNIQUE("record_id","sequence"),
	CONSTRAINT "stock_movements_bottle_remaining" CHECK (("bottle_id" is null) = ("bottle_remaining_after_ml" is null))
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppliers_name_not_blank" CHECK (btrim("name") <> '')
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."tags" (
	"key" text PRIMARY KEY,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."wish_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"product_number" text NOT NULL,
	"product_url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by" uuid,
	"actor_name" text,
	CONSTRAINT "wish_groups_archive" CHECK (("archived_at" is null) = ("archived_by" is null))
);
--> statement-breakpoint
CREATE INDEX "catalogue_changes_product_idx" ON "klokkylen"."catalogue_changes" ("product_id","recorded_at");--> statement-breakpoint
CREATE UNIQUE INDEX "empty_reports_pending_product_idx" ON "klokkylen"."empty_reports" ("product_id") WHERE "count_id" is null and "superseded_at" is null;--> statement-breakpoint
CREATE INDEX "inventory_operations_expires_idx" ON "klokkylen"."inventory_operations" ("expires_at");--> statement-breakpoint
CREATE INDEX "liquor_bottles_product_idx" ON "klokkylen"."liquor_bottles" ("product_id");--> statement-breakpoint
CREATE INDEX "liquor_bottles_record_line_idx" ON "klokkylen"."liquor_bottles" ("record_line_id");--> statement-breakpoint
CREATE INDEX "price_records_product_idx" ON "klokkylen"."price_records" ("product_id","effective_date");--> statement-breakpoint
CREATE INDEX "product_barcodes_product_idx" ON "klokkylen"."product_barcodes" ("product_id");--> statement-breakpoint
CREATE INDEX "record_lines_product_idx" ON "klokkylen"."record_lines" ("product_id");--> statement-breakpoint
CREATE INDEX "records_effective_idx" ON "klokkylen"."records" ("effective_at","recorded_at","id");--> statement-breakpoint
CREATE INDEX "records_kind_idx" ON "klokkylen"."records" ("kind","effective_at");--> statement-breakpoint
CREATE INDEX "records_recorded_idx" ON "klokkylen"."records" ("recorded_at");--> statement-breakpoint
CREATE INDEX "sessions_expires_idx" ON "klokkylen"."sessions" ("expires_at");--> statement-breakpoint
CREATE INDEX "stock_movements_bottle_idx" ON "klokkylen"."stock_movements" ("bottle_id");--> statement-breakpoint
CREATE INDEX "stock_movements_product_order_idx" ON "klokkylen"."stock_movements" ("product_id","effective_at","precedence","recorded_at","record_id","sequence");--> statement-breakpoint
CREATE INDEX "stock_movements_record_line_idx" ON "klokkylen"."stock_movements" ("record_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_name_lower_idx" ON "klokkylen"."suppliers" (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "wish_groups_active_product_idx" ON "klokkylen"."wish_groups" ("product_number") WHERE "archived_at" is null;--> statement-breakpoint
ALTER TABLE "klokkylen"."catalogue_changes" ADD CONSTRAINT "catalogue_changes_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."catalogue_changes" ADD CONSTRAINT "catalogue_changes_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."drink_hearts" ADD CONSTRAINT "drink_hearts_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."drink_hearts" ADD CONSTRAINT "drink_hearts_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."drink_wishes" ADD CONSTRAINT "drink_wishes_group_id_wish_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "klokkylen"."wish_groups"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."drink_wishes" ADD CONSTRAINT "drink_wishes_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_reporter_id_accounts_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_count_id_records_id_fkey" FOREIGN KEY ("count_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_superseded_by_count_id_records_id_fkey" FOREIGN KEY ("superseded_by_count_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_superseding_stock_purchase" FOREIGN KEY ("superseded_by_stock_purchase_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD CONSTRAINT "liquor_bottles_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD CONSTRAINT "liquor_bottles_record_line_id_record_lines_id_fkey" FOREIGN KEY ("record_line_id") REFERENCES "klokkylen"."record_lines"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."price_records" ADD CONSTRAINT "price_records_record_id_records_id_fkey" FOREIGN KEY ("record_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."price_records" ADD CONSTRAINT "price_records_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."product_balances" ADD CONSTRAINT "product_balances_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."product_barcodes" ADD CONSTRAINT "product_barcodes_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."product_tags" ADD CONSTRAINT "product_tags_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."product_tags" ADD CONSTRAINT "product_tags_tag_key_tags_key_fkey" FOREIGN KEY ("tag_key") REFERENCES "klokkylen"."tags"("key");--> statement-breakpoint
ALTER TABLE "klokkylen"."purchase_receipt_lines" ADD CONSTRAINT "purchase_receipt_lines_record_line_id_record_lines_id_fkey" FOREIGN KEY ("record_line_id") REFERENCES "klokkylen"."record_lines"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."purchase_receipts" ADD CONSTRAINT "purchase_receipts_record_id_records_id_fkey" FOREIGN KEY ("record_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."record_lines" ADD CONSTRAINT "record_lines_record_id_records_id_fkey" FOREIGN KEY ("record_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."record_lines" ADD CONSTRAINT "record_lines_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."record_lines" ADD CONSTRAINT "record_lines_bottle_id_liquor_bottles_id_fkey" FOREIGN KEY ("bottle_id") REFERENCES "klokkylen"."liquor_bottles"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."records" ADD CONSTRAINT "records_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."records" ADD CONSTRAINT "records_supplier_id_suppliers_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "klokkylen"."suppliers"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."records" ADD CONSTRAINT "records_voided_by_accounts_id_fkey" FOREIGN KEY ("voided_by") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."sessions" ADD CONSTRAINT "sessions_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_records" ADD CONSTRAINT "stock_count_records_record_id_records_id_fkey" FOREIGN KEY ("record_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_movements" ADD CONSTRAINT "stock_movements_record_id_records_id_fkey" FOREIGN KEY ("record_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_movements" ADD CONSTRAINT "stock_movements_record_line_id_record_lines_id_fkey" FOREIGN KEY ("record_line_id") REFERENCES "klokkylen"."record_lines"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_movements" ADD CONSTRAINT "stock_movements_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_movements" ADD CONSTRAINT "stock_movements_bottle_id_liquor_bottles_id_fkey" FOREIGN KEY ("bottle_id") REFERENCES "klokkylen"."liquor_bottles"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."wish_groups" ADD CONSTRAINT "wish_groups_archived_by_accounts_id_fkey" FOREIGN KEY ("archived_by") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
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
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.records
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', '');
--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT OR UPDATE OF archived_by ON klokkylen.wish_groups
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('archived_by', '');
