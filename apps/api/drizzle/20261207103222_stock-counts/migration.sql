CREATE TABLE "klokkylen"."stock_count_corrections" (
	"count_id" uuid,
	"product_id" uuid,
	"revision" integer,
	"previous_quantity" integer NOT NULL,
	"previous_note" text,
	"reason" text NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_count_corrections_pkey" PRIMARY KEY("count_id","product_id","revision")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."stock_count_items" (
	"count_id" uuid,
	"product_id" uuid,
	"quantity" integer NOT NULL,
	"note" text,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "stock_count_items_pkey" PRIMARY KEY("count_id","product_id"),
	CONSTRAINT "stock_count_items_nonnegative_quantity" CHECK ("quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."stock_counts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"counted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "stock_count_items_product_idx" ON "klokkylen"."stock_count_items" ("product_id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_corrections" ADD CONSTRAINT "stock_count_corrections_cGo6qa5yYjTG_fkey" FOREIGN KEY ("count_id","product_id") REFERENCES "klokkylen"."stock_count_items"("count_id","product_id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_items" ADD CONSTRAINT "stock_count_items_count_id_stock_counts_id_fkey" FOREIGN KEY ("count_id") REFERENCES "klokkylen"."stock_counts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_items" ADD CONSTRAINT "stock_count_items_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");