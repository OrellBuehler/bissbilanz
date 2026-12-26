ALTER TABLE "foods" ADD COLUMN "rating" integer;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "rating_note" text;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "rating" integer;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "rating_note" text;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_rating_range" CHECK ("foods"."rating" IS NULL OR "foods"."rating" BETWEEN 1 AND 5);--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_rating_range" CHECK ("recipes"."rating" IS NULL OR "recipes"."rating" BETWEEN 1 AND 5);