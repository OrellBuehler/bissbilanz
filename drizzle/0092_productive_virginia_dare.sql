CREATE TABLE "planned_meals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"meal_type" text NOT NULL,
	"food_id" uuid,
	"recipe_id" uuid,
	"servings" real DEFAULT 1 NOT NULL,
	"people" integer DEFAULT 1 NOT NULL,
	"cooked_servings" real,
	"leftover_of_id" uuid,
	"quick_name" text,
	"quick_calories" real,
	"quick_protein" real,
	"quick_carbs" real,
	"quick_fat" real,
	"quick_fiber" real,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "planned_meals_servings_positive" CHECK ("planned_meals"."servings" > 0),
	CONSTRAINT "planned_meals_people_range" CHECK ("planned_meals"."people" BETWEEN 1 AND 50),
	CONSTRAINT "planned_meals_cooked_positive" CHECK ("planned_meals"."cooked_servings" IS NULL OR "planned_meals"."cooked_servings" > 0),
	CONSTRAINT "planned_meals_has_source" CHECK ("planned_meals"."food_id" IS NOT NULL OR "planned_meals"."recipe_id" IS NOT NULL OR "planned_meals"."quick_name" IS NOT NULL),
	CONSTRAINT "planned_meals_meal_type_length" CHECK (length("planned_meals"."meal_type") > 0 AND length("planned_meals"."meal_type") <= 50)
);
--> statement-breakpoint
CREATE TABLE "shopping_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"key" text NOT NULL,
	"amount" real,
	"unit" text,
	"count" real,
	"category" text NOT NULL,
	"from_plan" boolean DEFAULT false NOT NULL,
	"uses" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopping_items_name_length" CHECK (length("shopping_items"."name") BETWEEN 1 AND 200),
	CONSTRAINT "shopping_items_unit_valid" CHECK ("shopping_items"."unit" IS NULL OR "shopping_items"."unit" IN ('g', 'ml'))
);
--> statement-breakpoint
CREATE TABLE "shopping_prefs" (
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text,
	"category" text,
	"pantry" boolean,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopping_prefs_user_id_key_pk" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
ALTER TABLE "food_entries" ADD COLUMN "planned_meal_id" uuid;--> statement-breakpoint
ALTER TABLE "planned_meals" ADD CONSTRAINT "planned_meals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_meals" ADD CONSTRAINT "planned_meals_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_meals" ADD CONSTRAINT "planned_meals_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_meals" ADD CONSTRAINT "planned_meals_leftover_of_id_planned_meals_id_fk" FOREIGN KEY ("leftover_of_id") REFERENCES "public"."planned_meals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_prefs" ADD CONSTRAINT "shopping_prefs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_planned_meals_user_date" ON "planned_meals" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "idx_planned_meals_food_id" ON "planned_meals" USING btree ("food_id");--> statement-breakpoint
CREATE INDEX "idx_planned_meals_recipe_id" ON "planned_meals" USING btree ("recipe_id");--> statement-breakpoint
CREATE INDEX "idx_planned_meals_leftover_of_id" ON "planned_meals" USING btree ("leftover_of_id");--> statement-breakpoint
CREATE INDEX "idx_shopping_items_user_id" ON "shopping_items" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "food_entries" ADD CONSTRAINT "food_entries_planned_meal_id_planned_meals_id_fk" FOREIGN KEY ("planned_meal_id") REFERENCES "public"."planned_meals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_food_entries_planned_meal_unique" ON "food_entries" USING btree ("planned_meal_id") WHERE planned_meal_id IS NOT NULL;