CREATE TABLE "klokkylen"."empty_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"product_id" uuid NOT NULL,
	"reporter_id" uuid NOT NULL,
	"reported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"count_id" uuid UNIQUE,
	"decision" text,
	CONSTRAINT "empty_reports_resolution" CHECK (("count_id" is null) = ("decision" is null)
    and "decision" in ('confirmed', 'denied'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "empty_reports_pending_product_idx" ON "klokkylen"."empty_reports" ("product_id") WHERE "count_id" is null;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_reporter_id_accounts_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_count_id_stock_counts_id_fkey" FOREIGN KEY ("count_id") REFERENCES "klokkylen"."stock_counts"("id");