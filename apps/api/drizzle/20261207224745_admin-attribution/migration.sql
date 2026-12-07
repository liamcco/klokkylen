CREATE TABLE "klokkylen"."catalogue_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"product_id" uuid NOT NULL,
	"action" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"account_id" uuid
);
--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottle_history" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_opening_stock" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."price_corrections" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."selling_prices" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."shipment_audit" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."shipments" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_corrections" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_counts" ADD COLUMN "account_id" uuid;--> statement-breakpoint
CREATE INDEX "catalogue_changes_product_idx" ON "klokkylen"."catalogue_changes" ("product_id","recorded_at");--> statement-breakpoint
ALTER TABLE "klokkylen"."catalogue_changes" ADD CONSTRAINT "catalogue_changes_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."catalogue_changes" ADD CONSTRAINT "catalogue_changes_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottle_history" ADD CONSTRAINT "liquor_bottle_history_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD CONSTRAINT "liquor_bottles_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_opening_stock" ADD CONSTRAINT "liquor_opening_stock_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."price_corrections" ADD CONSTRAINT "price_corrections_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."selling_prices" ADD CONSTRAINT "selling_prices_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."shipment_audit" ADD CONSTRAINT "shipment_audit_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."shipments" ADD CONSTRAINT "shipments_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_corrections" ADD CONSTRAINT "stock_count_corrections_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_counts" ADD CONSTRAINT "stock_counts_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");