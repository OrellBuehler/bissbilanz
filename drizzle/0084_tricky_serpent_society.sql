CREATE TABLE "swiss_food_matches" (
	"food_id" uuid PRIMARY KEY NOT NULL,
	"swiss_food_id" integer,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "swiss_food_searches" (
	"query" text NOT NULL,
	"lang" text NOT NULL,
	"results" jsonb NOT NULL,
	"db_version" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "swiss_food_searches_query_lang_pk" PRIMARY KEY("query","lang")
);
--> statement-breakpoint
CREATE TABLE "swiss_foods" (
	"food_id" integer NOT NULL,
	"lang" text NOT NULL,
	"dbid" integer NOT NULL,
	"name" text NOT NULL,
	"category" text,
	"generic" boolean NOT NULL,
	"nutrients" jsonb NOT NULL,
	"db_version" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "swiss_foods_food_id_lang_pk" PRIMARY KEY("food_id","lang")
);
--> statement-breakpoint
ALTER TABLE "swiss_food_matches" ADD CONSTRAINT "swiss_food_matches_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;