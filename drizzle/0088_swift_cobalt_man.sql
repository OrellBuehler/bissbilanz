CREATE TABLE "year_recaps" (
	"user_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"version" integer NOT NULL,
	"data" jsonb NOT NULL,
	"share_items" text[],
	"finalized_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "year_recaps_user_id_year_pk" PRIMARY KEY("user_id","year")
);
--> statement-breakpoint
ALTER TABLE "year_recaps" ADD CONSTRAINT "year_recaps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;