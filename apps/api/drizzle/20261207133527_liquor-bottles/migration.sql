CREATE TABLE "klokkylen"."liquor_bottle_history" (
	"bottle_id" uuid,
	"revision" integer,
	"action" text NOT NULL,
	"previous" jsonb NOT NULL,
	"reason" text,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"recorded_by" text,
	CONSTRAINT "liquor_bottle_history_pkey" PRIMARY KEY("bottle_id","revision")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."liquor_bottles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"product_id" uuid NOT NULL,
	"shipment_id" uuid,
	"shipment_line_id" uuid,
	"arrived_at" timestamp with time zone NOT NULL,
	"opened_at" timestamp with time zone,
	"emptied_at" timestamp with time zone,
	"cost_minor" numeric,
	"removed_at" timestamp with time zone,
	"revision" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "liquor_bottles_nonnegative_cost" CHECK ("cost_minor" >= 0),
	CONSTRAINT "liquor_bottles_chronology" CHECK ("opened_at" >= "arrived_at" and "emptied_at" >= coalesce("opened_at", "arrived_at"))
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."liquor_opening_stock" (
	"product_id" uuid PRIMARY KEY,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "liquor_bottles_product_idx" ON "klokkylen"."liquor_bottles" ("product_id","arrived_at","id");--> statement-breakpoint
CREATE INDEX "liquor_bottles_shipment_line_idx" ON "klokkylen"."liquor_bottles" ("shipment_line_id");--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottle_history" ADD CONSTRAINT "liquor_bottle_history_bottle_id_liquor_bottles_id_fkey" FOREIGN KEY ("bottle_id") REFERENCES "klokkylen"."liquor_bottles"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD CONSTRAINT "liquor_bottles_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD CONSTRAINT "liquor_bottles_shipment_id_shipments_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "klokkylen"."shipments"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_bottles" ADD CONSTRAINT "liquor_bottles_shipment_line_id_shipment_lines_id_fkey" FOREIGN KEY ("shipment_line_id") REFERENCES "klokkylen"."shipment_lines"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."liquor_opening_stock" ADD CONSTRAINT "liquor_opening_stock_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");
--> statement-breakpoint
INSERT INTO "klokkylen"."liquor_bottles" (product_id, shipment_id, shipment_line_id, arrived_at, cost_minor)
SELECT line.product_id, shipment.id, line.id, shipment.arrived_at, line.net_amount_minor::numeric / units.quantity
FROM "klokkylen"."shipment_lines" line
JOIN "klokkylen"."shipments" shipment ON shipment.id = line.shipment_id
JOIN "klokkylen"."products" product ON product.id = line.product_id AND product.kind = 'liquor'
CROSS JOIN LATERAL (SELECT line.quantity * COALESCE(line.units_per_pack, 1) AS quantity) units
CROSS JOIN LATERAL generate_series(1, units.quantity);
