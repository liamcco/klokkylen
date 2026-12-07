CREATE TABLE "klokkylen"."shipment_audit" (
	"shipment_id" uuid,
	"revision" integer,
	"reason" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"recorded_by" text,
	"previous_receipt" jsonb,
	"previous_inventory" jsonb NOT NULL,
	CONSTRAINT "shipment_audit_pkey" PRIMARY KEY("shipment_id","revision")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."shipment_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"shipment_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"units_per_pack" integer,
	"net_amount_minor" integer NOT NULL,
	"pant_minor" integer,
	"note" text,
	CONSTRAINT "shipment_lines_position" UNIQUE("shipment_id","position"),
	CONSTRAINT "shipment_lines_positive_quantity" CHECK ("quantity" > 0 and "units_per_pack" > 0 and "quantity"::bigint * coalesce("units_per_pack", 1) <= 2147483647),
	CONSTRAINT "shipment_lines_nonnegative_amounts" CHECK ("net_amount_minor" >= 0 and "pant_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."shipments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"arrived_at" timestamp with time zone NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"pant_minor" integer,
	"returned_pant_minor" integer NOT NULL,
	"receipt_total_minor" integer,
	"receipt_note" text,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "shipments_pant_nonnegative" CHECK ("pant_minor" >= 0 and "returned_pant_minor" >= 0)
);
--> statement-breakpoint
CREATE INDEX "shipment_lines_product_idx" ON "klokkylen"."shipment_lines" ("product_id");--> statement-breakpoint
CREATE INDEX "shipments_arrived_idx" ON "klokkylen"."shipments" ("arrived_at");--> statement-breakpoint
ALTER TABLE "klokkylen"."shipment_audit" ADD CONSTRAINT "shipment_audit_shipment_id_shipments_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "klokkylen"."shipments"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."shipment_lines" ADD CONSTRAINT "shipment_lines_shipment_id_shipments_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "klokkylen"."shipments"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."shipment_lines" ADD CONSTRAINT "shipment_lines_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");