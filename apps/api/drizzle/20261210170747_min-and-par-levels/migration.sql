ALTER TABLE "klokkylen"."products" ADD COLUMN "min_level" integer;--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD COLUMN "par_level" integer;--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD CONSTRAINT "products_nonnegative_min_level" CHECK ("min_level" >= 0);--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD CONSTRAINT "products_par_level_above_min" CHECK ("par_level" > coalesce("min_level", 0));--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD CONSTRAINT "products_levels_on_units" CHECK (("min_level" is null and "par_level" is null) or "kind" = 'unit');