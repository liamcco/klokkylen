ALTER TABLE "klokkylen"."accounts" ADD COLUMN "has_admin_history" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "klokkylen"."accounts" account
SET "has_admin_history" = true
WHERE EXISTS (
  SELECT 1 FROM "klokkylen"."sessions" session
  WHERE session."account_id" = account."id" AND session."admin"
);
