CREATE TYPE "klokkylen"."record_kind" AS ENUM('stock-purchase', 'stock-count', 'waste', 'representation', 'bottle-opening', 'price', 'sale');--> statement-breakpoint
CREATE TYPE "klokkylen"."record_status" AS ENUM('saved', 'void');--> statement-breakpoint
CREATE TABLE "klokkylen"."product_balances" (
	"product_id" uuid PRIMARY KEY,
	"quantity" integer NOT NULL,
	"average_cost_minor" numeric NOT NULL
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
	"account_id" uuid,
	"actor_name" text,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"voided_by_name" text,
	"void_reason" text,
	CONSTRAINT "records_void" CHECK (("status" = 'void') = ("voided_at" is not null)
    and ("voided_at" is null or "void_reason" is not null)),
	CONSTRAINT "records_effective_not_after_recorded" CHECK ("effective_at" <= "recorded_at")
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
	CONSTRAINT "stock_movements_sequence" UNIQUE("record_id","sequence")
);
--> statement-breakpoint
-- Existing inventory data is discarded (ADR 0003). Reports closed by an old stock purchase go with it.
DELETE FROM "klokkylen"."empty_reports" WHERE "superseded_by_stock_purchase_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" DROP CONSTRAINT "empty_reports_superseding_stock_purchase";--> statement-breakpoint
-- The snapshot still names these after the old shipment tables; the database has the stock purchase names.
ALTER TABLE "klokkylen"."liquor_bottles" DROP CONSTRAINT "liquor_bottles_stock_purchase_id_stock_purchases_id_fkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP CONSTRAINT "liquor_bottles_stock_purchase_line_id_stock_purchase_lines_id_f";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP CONSTRAINT "liquor_bottles_matching_stock_purchase_line";--> statement-breakpoint
DROP TABLE "klokkylen"."stock_purchase_audit";--> statement-breakpoint
DROP TABLE "klokkylen"."stock_purchase_lines";--> statement-breakpoint
DROP TABLE "klokkylen"."stock_purchases";--> statement-breakpoint
CREATE INDEX "record_lines_product_idx" ON "klokkylen"."record_lines" ("product_id");--> statement-breakpoint
CREATE INDEX "records_effective_idx" ON "klokkylen"."records" ("effective_at","recorded_at","id");--> statement-breakpoint
CREATE INDEX "records_kind_idx" ON "klokkylen"."records" ("kind","effective_at");--> statement-breakpoint
CREATE INDEX "records_recorded_idx" ON "klokkylen"."records" ("recorded_at");--> statement-breakpoint
CREATE INDEX "stock_movements_product_order_idx" ON "klokkylen"."stock_movements" ("product_id","effective_at","precedence","recorded_at","record_id","sequence");--> statement-breakpoint
CREATE INDEX "stock_movements_record_line_idx" ON "klokkylen"."stock_movements" ("record_line_id");--> statement-breakpoint
ALTER TABLE "klokkylen"."product_balances" ADD CONSTRAINT "product_balances_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."purchase_receipt_lines" ADD CONSTRAINT "purchase_receipt_lines_record_line_id_record_lines_id_fkey" FOREIGN KEY ("record_line_id") REFERENCES "klokkylen"."record_lines"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."purchase_receipts" ADD CONSTRAINT "purchase_receipts_record_id_records_id_fkey" FOREIGN KEY ("record_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."record_lines" ADD CONSTRAINT "record_lines_record_id_records_id_fkey" FOREIGN KEY ("record_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."record_lines" ADD CONSTRAINT "record_lines_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."records" ADD CONSTRAINT "records_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."records" ADD CONSTRAINT "records_voided_by_accounts_id_fkey" FOREIGN KEY ("voided_by") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_movements" ADD CONSTRAINT "stock_movements_record_id_records_id_fkey" FOREIGN KEY ("record_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_movements" ADD CONSTRAINT "stock_movements_record_line_id_record_lines_id_fkey" FOREIGN KEY ("record_line_id") REFERENCES "klokkylen"."record_lines"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_movements" ADD CONSTRAINT "stock_movements_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_superseding_stock_purchase" FOREIGN KEY ("superseded_by_stock_purchase_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
DROP FUNCTION "klokkylen"."preserve_bottle_line"();--> statement-breakpoint
CREATE TRIGGER capture_actor_name BEFORE INSERT ON klokkylen.records
FOR EACH ROW EXECUTE FUNCTION klokkylen.capture_actor_name('account_id', '');