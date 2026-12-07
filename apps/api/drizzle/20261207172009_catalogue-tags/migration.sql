CREATE TABLE "klokkylen"."product_tags" (
	"product_id" uuid,
	"tag_key" text,
	CONSTRAINT "product_tags_pkey" PRIMARY KEY("product_id","tag_key")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."tags" (
	"key" text PRIMARY KEY,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "klokkylen"."product_tags" ADD CONSTRAINT "product_tags_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."product_tags" ADD CONSTRAINT "product_tags_tag_key_tags_key_fkey" FOREIGN KEY ("tag_key") REFERENCES "klokkylen"."tags"("key");