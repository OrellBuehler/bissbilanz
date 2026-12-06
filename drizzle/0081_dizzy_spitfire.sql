CREATE TABLE "widget_installations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"installation_id" uuid NOT NULL,
	"bundle_id" text,
	"environment" text,
	"push_token" text,
	"origin_family_id" uuid,
	"access_family_id" uuid,
	"last_pushed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "widget_installations" ADD CONSTRAINT "widget_installations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_widget_installations_user_installation" ON "widget_installations" USING btree ("user_id","installation_id");--> statement-breakpoint
CREATE INDEX "idx_widget_installations_push_token" ON "widget_installations" USING btree ("push_token");