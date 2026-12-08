ALTER TABLE "user_preferences" ADD COLUMN "nutrient_reference_set" text DEFAULT 'us' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "custom_nutrient_references" jsonb;