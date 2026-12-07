CREATE TABLE "klokkylen"."drink_wishes" (
	"group_id" uuid,
	"account_id" uuid,
	CONSTRAINT "drink_wishes_pkey" PRIMARY KEY("group_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."wish_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"product_number" text NOT NULL,
	"product_url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by" uuid,
	CONSTRAINT "wish_groups_archive" CHECK (("archived_at" is null) = ("archived_by" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "wish_groups_active_product_idx" ON "klokkylen"."wish_groups" ("product_number") WHERE "archived_at" is null;--> statement-breakpoint
ALTER TABLE "klokkylen"."drink_wishes" ADD CONSTRAINT "drink_wishes_group_id_wish_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "klokkylen"."wish_groups"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."drink_wishes" ADD CONSTRAINT "drink_wishes_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id");--> statement-breakpoint
ALTER TABLE "klokkylen"."wish_groups" ADD CONSTRAINT "wish_groups_archived_by_accounts_id_fkey" FOREIGN KEY ("archived_by") REFERENCES "klokkylen"."accounts"("id");