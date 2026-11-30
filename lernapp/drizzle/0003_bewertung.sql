ALTER TABLE "subject" ADD COLUMN "scoring" text DEFAULT 'partial' NOT NULL;--> statement-breakpoint
UPDATE "subject" SET "scoring" = 'pattern' WHERE "slug" = 'klibio';