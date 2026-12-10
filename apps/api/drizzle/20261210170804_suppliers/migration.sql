CREATE TABLE "klokkylen"."suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppliers_name_not_blank" CHECK (btrim("name") <> '')
);
--> statement-breakpoint
ALTER TABLE "klokkylen"."records" ADD COLUMN "supplier_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_name_lower_idx" ON "klokkylen"."suppliers" (lower("name"));--> statement-breakpoint
ALTER TABLE "klokkylen"."records" ADD CONSTRAINT "records_supplier_id_suppliers_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "klokkylen"."suppliers"("id");