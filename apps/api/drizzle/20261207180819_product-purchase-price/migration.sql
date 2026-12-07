ALTER TABLE "klokkylen"."products" ADD COLUMN "purchase_price_minor" integer;--> statement-breakpoint
ALTER TABLE "klokkylen"."products" ADD CONSTRAINT "products_nonnegative_purchase_price" CHECK ("purchase_price_minor" >= 0);--> statement-breakpoint
UPDATE "klokkylen"."products" AS "product"
SET "purchase_price_minor" = "latest"."unit_price"
FROM (
  SELECT DISTINCT ON ("line"."product_id") "line"."product_id",
    round("line"."net_amount_minor"::numeric / ("line"."quantity"::bigint * coalesce("line"."units_per_pack", 1)))::integer AS "unit_price"
  FROM "klokkylen"."shipment_lines" AS "line"
  JOIN "klokkylen"."shipments" AS "shipment" ON "shipment"."id" = "line"."shipment_id"
  ORDER BY "line"."product_id", "shipment"."arrived_at" DESC, "shipment"."saved_at" DESC, "shipment"."id" DESC, "line"."position" DESC
) AS "latest"
WHERE "product"."id" = "latest"."product_id";
