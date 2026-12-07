CREATE TABLE "klokkylen"."accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"issuer" text NOT NULL,
	"subject" text NOT NULL,
	"display_name" text,
	CONSTRAINT "accounts_issuer_subject" UNIQUE("issuer","subject")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."sessions" (
	"token_digest" text PRIMARY KEY,
	"account_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"hub_access_token" text NOT NULL,
	"hub_token_expires_at" timestamp with time zone NOT NULL,
	"admin" boolean NOT NULL,
	"admin_checked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "sessions_expires_idx" ON "klokkylen"."sessions" ("expires_at");--> statement-breakpoint
ALTER TABLE "klokkylen"."sessions" ADD CONSTRAINT "sessions_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id") ON DELETE CASCADE;