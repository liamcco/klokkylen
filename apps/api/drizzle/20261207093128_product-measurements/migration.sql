ALTER TABLE "klokkylen"."products" ADD COLUMN "volume_ml" integer;--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD COLUMN "alcohol_by_volume" numeric(5,2);--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ALTER COLUMN "container" DROP NOT NULL;--> statement-breakpoint
UPDATE "klokkylen"."products" SET "container" = NULL WHERE "kind" = 'liquor';--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD CONSTRAINT "products_container_matches_kind" CHECK (("kind" = 'unit') = ("container" is not null));--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD CONSTRAINT "products_positive_volume" CHECK ("volume_ml" > 0);--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD CONSTRAINT "products_abv_range" CHECK ("alcohol_by_volume" between 0 and 100);--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD CONSTRAINT "products_alcohol_free_shelf" CHECK ("shelf" <> 'alcohol-free' or "alcohol_by_volume" = 0);
