ALTER TABLE "user_preferences" ADD COLUMN "chat_auto_approve_all" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "chat_auto_approve_diary_deletes" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "chat_auto_approve_library_deletes" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "chat_auto_approve_library_changes" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "chat_auto_approve_bulk_changes" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "chat_auto_approve_preferences" boolean DEFAULT false NOT NULL;