ALTER TYPE "klokkylen"."record_kind" ADD VALUE 'bottle-emptying';--> statement-breakpoint
-- Bottles now record no origin or actor of their own: their origin Inköp line and its record do.
DROP TRIGGER "set_bottle_origin" ON "klokkylen"."liquor_bottles";--> statement-breakpoint
DROP TRIGGER "capture_actor_name" ON "klokkylen"."liquor_bottles";--> statement-breakpoint
DROP FUNCTION "klokkylen"."set_bottle_origin"();--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP CONSTRAINT "liquor_bottles_account_id_accounts_id_fkey";--> statement-breakpoint
DROP TABLE "klokkylen"."liquor_bottle_history";--> statement-breakpoint
DROP TABLE "klokkylen"."liquor_opening_stock";--> statement-breakpoint
-- Bottles from before the stock ledger are discarded. Bottles now arrive only through an Inköp.
DELETE FROM "klokkylen"."liquor_bottles";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP CONSTRAINT "liquor_bottles_chronology";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP CONSTRAINT "liquor_bottles_origin";--> statement-breakpoint
DROP INDEX "klokkylen"."liquor_bottles_stock_purchase_line_idx";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD COLUMN "record_line_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD COLUMN "volume_ml" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD COLUMN "remaining_ml" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."record_lines" ADD COLUMN "bottle_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_movements" ADD COLUMN "bottle_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_movements" ADD COLUMN "bottle_remaining_after_ml" integer;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP COLUMN "stock_purchase_id";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP COLUMN "stock_purchase_line_id";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP COLUMN "arrived_at";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP COLUMN "emptied_at";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP COLUMN "removed_at";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP COLUMN "revision";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP COLUMN "account_id";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP COLUMN "actor_name";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP COLUMN "origin";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" DROP COLUMN "removed_stock_purchase_line_id";--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ALTER COLUMN "cost_minor" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "liquor_bottles_record_line_idx" ON "klokkylen"."liquor_bottles" ("record_line_id");--> statement-breakpoint
CREATE INDEX "stock_movements_bottle_idx" ON "klokkylen"."stock_movements" ("bottle_id");--> statement-breakpoint
CREATE INDEX "liquor_bottles_product_idx" ON "klokkylen"."liquor_bottles" ("product_id");--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD CONSTRAINT "liquor_bottles_record_line_id_record_lines_id_fkey" FOREIGN KEY ("record_line_id") REFERENCES "klokkylen"."record_lines"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."record_lines" ADD CONSTRAINT "record_lines_bottle_id_liquor_bottles_id_fkey" FOREIGN KEY ("bottle_id") REFERENCES "klokkylen"."liquor_bottles"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_movements" ADD CONSTRAINT "stock_movements_bottle_id_liquor_bottles_id_fkey" FOREIGN KEY ("bottle_id") REFERENCES "klokkylen"."liquor_bottles"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD CONSTRAINT "liquor_bottles_positive_volume" CHECK ("volume_ml" > 0);--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_movements" ADD CONSTRAINT "stock_movements_bottle_remaining" CHECK (("bottle_id" is null) = ("bottle_remaining_after_ml" is null));--> statement-breakpoint
DROP TYPE "klokkylen"."bottle_origin";