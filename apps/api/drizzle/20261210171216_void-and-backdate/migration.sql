ALTER TABLE "klokkylen"."records" ADD COLUMN "backdating_reason" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."records" ADD CONSTRAINT "records_backdating_reason" CHECK ("effective_at" >= "recorded_at" - interval '168 hours'
    or "backdating_reason" is not null);