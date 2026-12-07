CREATE TYPE "klokkylen"."container" AS ENUM('can', 'bottle');--> statement-breakpoint
CREATE TYPE "klokkylen"."product_kind" AS ENUM('unit', 'liquor');--> statement-breakpoint
CREATE TYPE "klokkylen"."shelf" AS ENUM('beer', 'cider-seltzer', 'alcohol-free', 'other');--> statement-breakpoint
CREATE TABLE "klokkylen"."price_corrections" (
	"price_id" uuid,
	"revision" integer,
	"previous_amount_minor" integer NOT NULL,
	"previous_effective_date" date NOT NULL,
	"reason" text NOT NULL,
	"corrected_by" text,
	"corrected_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_corrections_pkey" PRIMARY KEY("price_id","revision")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."product_barcodes" (
	"barcode" text PRIMARY KEY,
	"product_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"kind" "klokkylen"."product_kind" NOT NULL,
	"shelf" "klokkylen"."shelf",
	"container" "klokkylen"."container" NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "products_shelf_matches_kind" CHECK (("kind" = 'unit') = ("shelf" is not null))
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."selling_prices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"product_id" uuid NOT NULL,
	"effective_date" date NOT NULL,
	"amount_minor" integer NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "selling_prices_product_date" UNIQUE("product_id","effective_date"),
	CONSTRAINT "selling_prices_nonnegative_amount" CHECK ("amount_minor" >= 0)
);
--> statement-breakpoint
CREATE INDEX "product_barcodes_product_idx" ON "klokkylen"."product_barcodes" ("product_id");--> statement-breakpoint
ALTER TABLE "klokkylen"."price_corrections" ADD CONSTRAINT "price_corrections_price_id_selling_prices_id_fkey" FOREIGN KEY ("price_id") REFERENCES "klokkylen"."selling_prices"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."product_barcodes" ADD CONSTRAINT "product_barcodes_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."selling_prices" ADD CONSTRAINT "selling_prices_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");