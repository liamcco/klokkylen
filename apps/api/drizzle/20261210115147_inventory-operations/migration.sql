CREATE TABLE "klokkylen"."inventory_operations" (
	"key" uuid PRIMARY KEY,
	"account_id" uuid,
	"fingerprint" text NOT NULL,
	"result" jsonb NOT NULL
);
