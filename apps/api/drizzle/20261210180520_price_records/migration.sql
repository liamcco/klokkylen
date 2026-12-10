CREATE TABLE "klokkylen"."price_records" (
	"record_id" uuid PRIMARY KEY,
	"product_id" uuid NOT NULL,
	"effective_date" date NOT NULL,
	"amount_minor" integer NOT NULL,
	CONSTRAINT "price_records_nonnegative_amount" CHECK ("amount_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "klokkylen"."price_corrections" DROP CONSTRAINT "price_corrections_price_id_selling_prices_id_fkey";--> statement-breakpoint
DROP TABLE "klokkylen"."price_corrections";--> statement-breakpoint
DROP TABLE "klokkylen"."selling_prices";--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD COLUMN "pour_ml" integer;--> statement-breakpoint
UPDATE "klokkylen"."products" SET "pour_ml" = 40 WHERE "kind" = 'liquor';--> statement-breakpoint
CREATE INDEX "price_records_product_idx" ON "klokkylen"."price_records" ("product_id","effective_date");--> statement-breakpoint
ALTER TABLE "klokkylen"."price_records" ADD CONSTRAINT "price_records_record_id_records_id_fkey" FOREIGN KEY ("record_id") REFERENCES "klokkylen"."records"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."price_records" ADD CONSTRAINT "price_records_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD CONSTRAINT "products_pour_ml_on_liquor" CHECK ("pour_ml" is null or ("kind" = 'liquor' and "pour_ml" > 0));--> statement-breakpoint
DROP TYPE "klokkylen"."price_basis";