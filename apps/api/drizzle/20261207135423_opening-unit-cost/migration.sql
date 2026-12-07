ALTER TABLE "klokkylen"."stock_count_corrections" ADD COLUMN "previous_opening_unit_cost_minor" integer;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_items" ADD COLUMN "opening_unit_cost_minor" integer;--> statement-breakpoint
CREATE UNIQUE INDEX "stock_count_items_opening_cost_product_idx" ON "klokkylen"."stock_count_items" ("product_id") WHERE "opening_unit_cost_minor" is not null;--> statement-breakpoint
ALTER TABLE "klokkylen"."stock_count_items" ADD CONSTRAINT "stock_count_items_nonnegative_opening_cost" CHECK ("opening_unit_cost_minor" >= 0);