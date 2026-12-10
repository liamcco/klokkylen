CREATE TYPE "klokkylen"."waste_reason" AS ENUM('broken', 'expired', 'spilt');--> statement-breakpoint
ALTER TABLE "klokkylen"."records" ADD COLUMN "waste_reason" "klokkylen"."waste_reason";--> statement-breakpoint
ALTER TABLE "klokkylen"."records" ADD CONSTRAINT "records_waste_reason" CHECK (("kind" = 'waste') = ("waste_reason" is not null));