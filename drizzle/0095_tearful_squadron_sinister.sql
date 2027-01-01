CREATE TABLE "training_exercises" (
	"user_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"doc" jsonb NOT NULL,
	CONSTRAINT "training_exercises_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "training_exercises_name_valid" CHECK (char_length("training_exercises"."name") BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "training_goals" (
	"user_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"main_goal" text NOT NULL,
	"doc" jsonb NOT NULL,
	CONSTRAINT "training_goals_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "training_goals_starts_monday" CHECK (EXTRACT(ISODOW FROM "training_goals"."start_date") = 1),
	CONSTRAINT "training_goals_range_valid" CHECK ("training_goals"."end_date" >= "training_goals"."start_date")
);
--> statement-breakpoint
CREATE TABLE "training_measurements" (
	"user_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"date" date NOT NULL,
	"side" text,
	"value" real NOT NULL,
	"doc" jsonb NOT NULL,
	CONSTRAINT "training_measurements_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "training_measurements_value_valid" CHECK ("training_measurements"."value" >= 0 AND "training_measurements"."value" <= 200)
);
--> statement-breakpoint
CREATE TABLE "training_plans" (
	"user_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"doc" jsonb NOT NULL,
	CONSTRAINT "training_plans_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "training_plans_name_valid" CHECK (char_length("training_plans"."name") BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "training_sessions" (
	"user_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"date" date NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"plan_id" uuid,
	"net_kcal" integer,
	"doc" jsonb NOT NULL,
	CONSTRAINT "training_sessions_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "training_sessions_range_valid" CHECK ("training_sessions"."ended_at" >= "training_sessions"."started_at"),
	CONSTRAINT "training_sessions_net_kcal_valid" CHECK ("training_sessions"."net_kcal" >= 0)
);
--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "training_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "show_training_widget" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "effort_prompt" text DEFAULT 'last' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "effort_scale" text DEFAULT 'left' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "hidden_muscles" text[] DEFAULT ARRAY['rotator-cuff', 'forearms', 'hip-flexors', 'tibialis', 'neck', 'pelvic-floor']::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "training_notes" text[] DEFAULT ARRAY['low_food']::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "max_heart_rate" integer;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "max_heart_rate_source" text;--> statement-breakpoint
ALTER TABLE "training_exercises" ADD CONSTRAINT "training_exercises_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_goals" ADD CONSTRAINT "training_goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_measurements" ADD CONSTRAINT "training_measurements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_plans" ADD CONSTRAINT "training_plans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_sessions" ADD CONSTRAINT "training_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_training_goals_user_start" ON "training_goals" USING btree ("user_id","start_date");--> statement-breakpoint
CREATE INDEX "idx_training_measurements_user_kind_date" ON "training_measurements" USING btree ("user_id","kind","date");--> statement-breakpoint
CREATE INDEX "idx_training_sessions_user_date" ON "training_sessions" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "idx_training_sessions_user_started" ON "training_sessions" USING btree ("user_id","started_at","id");--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_max_heart_rate_range" CHECK ("user_preferences"."max_heart_rate" >= 60 AND "user_preferences"."max_heart_rate" <= 250);