CREATE TABLE "klokkylen"."stock_count_draft" (
	"slot" integer PRIMARY KEY DEFAULT 1,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"items" jsonb DEFAULT '[]' NOT NULL,
	"editors" jsonb DEFAULT '{}' NOT NULL,
	"count_id" uuid,
	CONSTRAINT "stock_count_draft_single_slot" CHECK ("slot" = 1)
);
--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_draft" ADD CONSTRAINT "stock_count_draft_count_id_stock_counts_id_fkey" FOREIGN KEY ("count_id") REFERENCES "klokkylen"."stock_counts"("id");