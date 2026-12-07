CREATE TABLE "klokkylen"."drink_hearts" (
	"product_id" uuid,
	"account_id" uuid,
	CONSTRAINT "drink_hearts_pkey" PRIMARY KEY("product_id","account_id")
);
--> statement-breakpoint
ALTER TABLE "klokkylen"."drink_hearts" ADD CONSTRAINT "drink_hearts_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."drink_hearts" ADD CONSTRAINT "drink_hearts_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");