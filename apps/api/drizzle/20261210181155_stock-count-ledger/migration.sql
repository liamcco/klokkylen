CREATE TABLE "klokkylen"."stock_count_records" (
	"record_id" uuid PRIMARY KEY,
	"partial" boolean NOT NULL
);
--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" DROP CONSTRAINT "empty_reports_count_id_stock_counts_id_fkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" DROP CONSTRAINT "empty_reports_resolving_observation";--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" DROP CONSTRAINT "empty_reports_superseding_observation";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_corrections" DROP CONSTRAINT "stock_count_corrections_cGo6qa5yYjTG_fkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_items" DROP CONSTRAINT "stock_count_items_count_id_stock_counts_id_fkey";--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_draft" DROP CONSTRAINT "stock_count_draft_count_id_stock_counts_id_fkey";--> statement-breakpoint
DROP TABLE "klokkylen"."stock_count_corrections";--> statement-breakpoint
DROP TABLE "klokkylen"."stock_count_items";--> statement-breakpoint
DROP TABLE "klokkylen"."stock_counts";--> statement-breakpoint
DROP TABLE "klokkylen"."stock_count_draft";--> statement-breakpoint
-- Stock counts move to the ledger without their old data, so reports resolved or superseded by an old count go too.
DELETE FROM "klokkylen"."empty_reports" WHERE "count_id" IS NOT NULL OR "superseded_by_count_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_count_id_records_id_fkey" FOREIGN KEY ("count_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."empty_reports" ADD CONSTRAINT "empty_reports_superseded_by_count_id_records_id_fkey" FOREIGN KEY ("superseded_by_count_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_records" ADD CONSTRAINT "stock_count_records_record_id_records_id_fkey" FOREIGN KEY ("record_id") REFERENCES "klokkylen"."records"("id");