import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { safe } from './safe';
import { TOOL_OUTPUT } from './output-schemas';
import { registerPrompts } from './prompts';
import { describeShape } from './schema-utils';
import { foodCreateSchema, foodUpdateSchema } from '$lib/server/validation/foods';
import { entryBaseSchema, entryUpdateSchema } from '$lib/server/validation/entries';
import { recipeCreateSchema, recipeUpdateSchema } from '$lib/server/validation/recipes';
import { goalsSchema } from '$lib/server/validation/goals';
import { dayPropertiesSetSchema } from '$lib/server/validation/day-properties';
import { weightCreateSchema, weightUpdateSchema } from '$lib/server/validation/weight';
import { sleepCreateSchema, sleepUpdateSchema } from '$lib/server/validation/sleep';
import { topFoodsSortSchema } from '$lib/server/validation/stats';
import {
	fastingSessionUpsertSchema,
	fastingSessionUpdateSchema
} from '$lib/server/validation/fasting';
import { reminderCreateSchema, reminderUpdateSchema } from '$lib/server/validation/reminders';
import { preferencesUpdateSchema } from '$lib/server/validation/preferences';
import { mealTypeCreateSchema, mealTypeUpdateSchema } from '$lib/server/validation/meal-types';
import { MAX_PINNED_INSIGHTS } from '$lib/insights/card-ids';
import { ASSISTANT_PREFERENCE_FIELDS } from './create-handlers';
import { scheduleTypeValues } from '$lib/supplement-units';
import { aiTaskStatusValues } from '$lib/server/schema';
import { MAX_BATCH_ITEMS, MAX_LABELS_PER_FOOD } from '$lib/server/labels';
import { notifyWidgetsAfterTools } from '$lib/server/widgets/triggers';
import {
	handleCreateFood,
	handleUpdateFood,
	handleDeleteFood,
	handleListRecentFoods,
	handleMergeFoods,
	handleFindDuplicateFoods,
	handleCreateRecipe,
	handleUpdateRecipe,
	handleDeleteRecipe,
	handleGetDailyStatus,
	handleLogFood,
	handleGetMealPlan,
	handlePlanMeals,
	handleUpdatePlannedMeal,
	handleDeletePlannedMeal,
	handleGetShoppingList,
	handleCreateShoppingList,
	handleAddShoppingItems,
	handleUpdateShoppingItem,
	handleDeleteShoppingItem,
	handleSearchFoods,
	handleGetSupplementStatus,
	handleLogSupplement,
	handleCreateSupplement,
	handleListSupplements,
	handleUpdateSupplement,
	handleDeleteSupplement,
	handleUnlogSupplement,
	handleListEntries,
	handleUpdateEntry,
	handleDeleteEntry,
	handleGetGoals,
	handleUpdateGoals,
	handleListRecipes,
	handleGetRecipe,
	handleGetFood,
	handleListFavorites,
	handleLogWeight,
	handleUpdateWeight,
	handleDeleteWeight,
	handleGetWeight,
	handleGetWeeklyStats,
	handleGetMonthlyStats,
	handleGetDailyBreakdown,
	handleGetMealBreakdown,
	handleGetTopFoods,
	handleGetStreaks,
	handleGetMaintenanceCalories,
	handleCopyEntries,
	handleFindFoodByBarcode,
	handleSearchOpenFoodFacts,
	handleSearchSwissFoodDatabase,
	handleLogSleep,
	handleGetSleep,
	handleUpdateSleep,
	handleDeleteSleep,
	handleGetFoodDiversity,
	handleGetMealTiming,
	handleGetSleepFoodCorrelation,
	handleGetWeightFoodSeries,
	handleGetExtendedNutrients,
	handleGetDailyNutrients,
	handleGetNutrientGaps,
	handleFindNutrientSources,
	handleGetEatingPatterns,
	handleGetMealPlanContext,
	handleListMealTypes,
	handleGetSupplementHistory,
	handleGetDayProperties,
	handleSetDayProperties,
	handleDeleteDayProperties,
	handleGetCalendarStats,
	handleListUnlabeledFoods,
	handleListLabels,
	handleSetFoodLabels,
	handleSetFoodLabelsBatch,
	handleListUnlabeledRecipes,
	handleSetRecipeLabels,
	handleSetRecipeLabelsBatch,
	handleListAiTasks,
	handleGetAiTask,
	handleCompleteAiTask,
	handleDismissAiTask,
	handleListFasts,
	handleLogFast,
	handleUpdateFast,
	handleDeleteFast,
	handleListReminders,
	handleCreateReminder,
	handleUpdateReminder,
	handleDeleteReminder,
	handleGetPreferences,
	handleUpdatePreferences,
	handleCreateMealType,
	handleUpdateMealType,
	handleDeleteMealType,
	handleGetFoodUsage,
	handleGetRecipeUsage,
	handleListFoodBrands,
	handleSearchNutrientDatabase
} from './handlers';
import { ALL_NUTRIENTS } from '$lib/nutrients';
import { DEPARTMENTS } from '$lib/meal-plan/food-groups.generated';
import { INCLUDE_RECIPES_DOC, includeRecipesSchema } from './include-recipes';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false } as const;
const UPDATE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true } as const;

const INT4_MAX = 2_147_483_647;

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD format');

const dateRangeSchema = {
	startDate: dateStr.describe('Start date in YYYY-MM-DD format'),
	endDate: dateStr.describe('End date in YYYY-MM-DD format')
};

const MCP_SERVER_NAME = 'bissbilanz';
const MCP_SERVER_VERSION = '0.1.0';

export const MCP_INSTRUCTIONS = `Bissbilanz is the user's personal diary for food, body weight, sleep, supplements and fasting. Tools operate on the authenticated user's data only.

Conventions that apply to every tool:
- Dates are "YYYY-MM-DD" in the user's own timezone. "Today" is resolved server-side from the user's timezone preference, so omit the date to mean today instead of computing it yourself. Timestamps (eatenAt, bedtime, wakeTime, a fast's startedAt and endedAt) are ISO 8601 with an explicit UTC offset.
- Meal types are capitalized: "Breakfast", "Lunch", "Dinner", "Snacks". Lowercase aliases are normalized, but custom meal types are matched verbatim; call list_meal_types when unsure.
- Search before you create. Check search_foods (then search_swiss_food_database for a generic food, and find_food_by_barcode or search_openfoodfacts for packaged products) before create_food, and prefer logging an existing foodId or recipeId over a quick log. Create a food only when you have a nutrition-label photo, a specific product description with nutrition facts, or a web link carrying them — always pass barcode when one is visible, and try find_food_by_barcode first. For a plain meal description, log a matched existing foodId or a quick entry; use quickName/quickCalories only for one-off estimates such as restaurant meals, never to justify creating a food.
- Amounts are in servings of the food's own serving size (servingSize + servingUnit), not raw grams. Weight is kilograms; sleep duration is minutes. A recipe with a cookedWeight (grams of the finished dish) can be logged by weight: call get_recipe first, then servings = grams / (cookedWeight / totalServings).
- Supplements: scheduleRule (an iCalendar RRULE counted from scheduleStartDate, e.g. FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH for every second week) decides which days a supplement is due; scheduleType/scheduleDays are only its legacy approximation. timeOfDay ("morning", "noon", "evening", or omitted for anytime) and reminderTimes (local "HH:MM") are scheduling preferences only. log_supplement marks a supplement taken for the whole day and creates the matching food entries; there are no per-slot logs. Check get_supplement_status before logging to avoid duplicates.
- log_food and delete_entry return the updated daily status, so a follow-up get_daily_status is unnecessary after logging.
- Food labels are general en_US nouns for what a food physically is ("banana", "bottle", "sandwich"), always English whatever the food is named in. Write them with set_food_labels_batch after paging list_unlabeled_foods; recipes are labelled the same way with set_recipe_labels_batch after list_unlabeled_recipes. The label_foods prompt does the whole sweep, foods and recipes.`;

/**
 * The labelling contract. This text is the product: it is what steers a model
 * into emitting labels that match what Visual Intelligence hands the app.
 * Labels are always en_US regardless of the user's locale — see the comment on
 * the `foodLabels` table.
 */
const LABEL_CONTRACT =
	'Return 3-8 general English (en_US) nouns describing what the food physically IS or visibly contains, as a camera would see it. Use singular, lowercase, everyday terms - banana, bread, cheese, bottle, salad. Do NOT use brand names, product names, nutrition terms, cuisines, or adjectives. Prefer the concrete object over the category, but include one broader term where it is natural (banana, fruit). Always English, whatever language the food is named in: a food called "Banane" is still labelled "banana".';

const RECIPE_LABEL_CONTRACT =
	'Return 3-8 general English (en_US) nouns describing what the dish physically IS or visibly contains, as a camera would see it, working from the recipe name and its ingredient names. Use singular, lowercase, everyday terms - soup, salad, bread, cake, pasta. Do NOT use brand names, nutrition terms, cuisines, or adjectives. Prefer the concrete dish over the category, but include one broader term where it is natural (lasagna, pasta). Always English, whatever language the recipe is named in: a recipe called "Gerstensuppe" is still labelled "soup".';

export function createMcpServer(userId: string): McpServer {
	const server = new McpServer(
		{
			name: MCP_SERVER_NAME,
			version: MCP_SERVER_VERSION
		},
		{ instructions: MCP_INSTRUCTIONS }
	);
	notifyWidgetsAfterTools(server, userId);

	server.registerTool(
		'get_daily_status',
		{
			title: 'Get Daily Status',
			outputSchema: TOOL_OUTPUT.get_daily_status,
			description:
				"Get today's nutrition status including total calories, protein, carbs, fat, fiber consumed, daily goals, progress percentages, and per-meal breakdown. Also reports the day's water intake, activity calories and activity note when recorded. Activity calories are never subtracted from intake — but if the user has enabled goal adjustment in their preferences, they raise that day's goals; `goals`/`progress` then reflect the raised goals, and `baseGoals`/`activityBonus` are included to show the unadjusted goal and how much was added.",
			inputSchema: {
				date: z.string().optional().describe('Date in YYYY-MM-DD format. Defaults to today.'),
				includeEntries: z
					.boolean()
					.optional()
					.describe('Include individual food entries in the response.')
			},
			annotations: READ_ONLY
		},
		safe(({ date, includeEntries }) => handleGetDailyStatus(userId, date, includeEntries))
	);

	server.registerTool(
		'search_foods',
		{
			title: 'Search Foods',
			description:
				'Search the user\'s food database. A query matches the food\'s name first, then its English labels (so "bread" finds a food named "Vollkornbrot" once it is labelled), then the brand, then similar-looking names for typos; results are ranked in that order, with recently used foods first. If a name in the user\'s language finds nothing, retry with the plain English noun for what the food is. Each result carries its labels.',
			inputSchema: {
				query: z
					.string()
					.describe(
						'Search text: part of a name, a brand, or a general English noun such as "bread" or "cheese".'
					),
				limit: z
					.number()
					.int()
					.min(1)
					.max(100)
					.optional()
					.describe('Max results to return. Defaults to 50.'),
				offset: z
					.number()
					.int()
					.min(0)
					.optional()
					.describe('Number of results to skip for pagination.')
			},
			annotations: READ_ONLY
		},
		safe(({ query, limit, offset }) => handleSearchFoods(userId, query, limit, offset))
	);

	// Build nutrient schema fields for MCP tools
	const nutrientInputSchema: Record<string, z.ZodType> = {};
	for (const n of ALL_NUTRIENTS) {
		nutrientInputSchema[n.key] = z
			.number()
			.nonnegative()
			.nullable()
			.optional()
			.describe(`${n.key} in ${n.unit} per serving`);
	}

	const NUTRIENT_DOCS = Object.fromEntries(
		ALL_NUTRIENTS.map((n) => [n.key, `${n.key} in ${n.unit} per serving`])
	);

	const FOOD_FIELD_DOCS = {
		name: 'Food name',
		brand: 'Brand name',
		servingSize: 'Serving size amount',
		servingUnit: 'Serving unit (e.g., "g", "ml", "oz")',
		calories: 'Calories per serving',
		protein: 'Protein in grams per serving',
		carbs: 'Carbohydrates in grams per serving',
		fat: 'Fat in grams per serving',
		fiber: 'Fiber in grams per serving',
		barcode: 'Barcode number',
		isFavorite: 'Mark as favorite',
		rating: 'Stars 1-5 (null to clear)',
		ratingNote: 'Note on the rating',
		nutriScore: 'Nutri-Score grade (null to clear)',
		novaGroup: 'NOVA food processing group 1-4 (null to clear)',
		additives: 'List of additives (null to clear)',
		ingredientsText: 'Full ingredients text (null to clear)',
		imageUrl: 'Image URL or relative path (null to clear)',
		categoriesTags:
			"Raw Open Food Facts categories_tags as returned by find_food_by_barcode or search_openfoodfacts; pass them through verbatim and the server seeds the food's labels from them. Not stored on the food.",
		...NUTRIENT_DOCS
	};

	server.registerTool(
		'create_food',
		{
			title: 'Create Food',
			description:
				"Create a new food item in the user's food database with nutritional information per serving. Supports extended nutrients (vitamins, minerals, etc.).",
			inputSchema: describeShape(foodCreateSchema.shape, FOOD_FIELD_DOCS),
			annotations: WRITE
		},
		safe((args) => handleCreateFood(userId, args))
	);

	const RECIPE_FIELD_DOCS = {
		name: 'Recipe name',
		totalServings: 'Number of servings the recipe makes',
		ingredients:
			'List of ingredients. Each needs foodId (from the database), quantity, and servingUnit. ' +
			"servingUnit must be the same kind of measurement as the food's own unit (mass with mass, " +
			'volume with volume) — a mismatch is rejected with a 400 error.',
		isFavorite: 'Mark as favorite',
		rating: 'Stars 1-5 (null to clear)',
		ratingNote: 'Note on the rating',
		imageUrl: 'Image URL or relative path (null to clear)',
		cookedWeight:
			'Grams of the finished/cooked dish (optional, null to clear). When set, log_food servings ' +
			'for this recipe can be computed from grams eaten via grams / (cookedWeight / totalServings).',
		steps:
			'Optional cooking instructions as an ordered list; each step is { text, imageUrl? } (text up to 2000 characters, up to 50 steps). ' +
			'Write plain-language instructions the user can follow while cooking, one action or stage per step. ' +
			'imageUrl may be an external https image link: the server downloads it and stores it as a normal upload, ' +
			'and the whole call fails with an error if a link cannot be fetched (no silent drops). Only JPEG, PNG, WebP or GIF up to 10MB ' +
			'on a public https host are accepted. Steps returned by get_recipe carry /uploads/... image paths that can be passed back unchanged. ' +
			'On update, a provided list REPLACES all steps (send [] to clear them); omit it to keep the existing steps.',
		includeRecipes: INCLUDE_RECIPES_DOC
	};

	server.registerTool(
		'create_recipe',
		{
			title: 'Create Recipe',
			description:
				'Create a new recipe from foods that already exist in the database. Each ingredient references a food ID. ' +
				'Before calling this, find every ingredient with search_foods (and find_food_by_barcode / search_openfoodfacts for packaged products) ' +
				'and reuse the existing food. Create a missing ingredient food with create_food only from real nutrition data ' +
				'(a label photo, a specific product with its nutrition facts, or a web link carrying them) — never guess nutrition values. ' +
				'A recipe is a list of ingredient foods with quantities; never create a single food that represents the whole dish. ' +
				'Optionally add cooking instructions as ordered steps (plain-language text, each with an optional image link). ' +
				'To build a meal-prep box or combined dish from an existing recipe plus extras, pass the extras in ingredients and the existing recipe in includeRecipes (servings of it, or grams of its cooked weight) instead of copying its ingredients by hand; ingredients may then be omitted if includeRecipes covers the whole list.',
			inputSchema: describeShape(
				{
					...recipeCreateSchema.shape,
					ingredients: recipeCreateSchema.shape.ingredients.optional(),
					includeRecipes: includeRecipesSchema.optional()
				},
				RECIPE_FIELD_DOCS
			),
			annotations: WRITE
		},
		safe((args) => handleCreateRecipe(userId, args))
	);

	const ENTRY_FIELD_DOCS = {
		foodId: 'Food ID to log',
		recipeId: 'Recipe ID to log',
		mealType:
			'Meal type. Default values: "Breakfast", "Lunch", "Dinner", "Snacks". Custom meal types are also supported if configured by the user.',
		servings:
			'Number of servings. For a recipe logged by weight, convert grams eaten to servings first: ' +
			'call get_recipe to read cookedWeight and totalServings, then servings = grams / (cookedWeight / totalServings).',
		notes: 'Optional notes for the entry',
		date: 'Date in YYYY-MM-DD format. Defaults to today.',
		quickName: 'Label for quick log entry (e.g., "Restaurant lunch")',
		quickCalories: 'Calories for quick log (use instead of foodId/recipeId)',
		quickProtein: 'Protein in grams for quick log',
		quickCarbs: 'Carbs in grams for quick log',
		quickFat: 'Fat in grams for quick log',
		quickFiber: 'Fiber in grams for quick log',
		quickNutrients: `Extended nutrients for a quick log, as an object mapping nutrient key to amount per serving. Valid keys: ${ALL_NUTRIENTS.map((n) => `${n.key} (${n.unit})`).join(', ')}.`,
		eatenAt:
			'When the food was eaten, as ISO 8601 datetime with timezone (e.g., "2025-01-15T12:30:00+01:00"). Defaults to current time if not provided.'
	};

	server.registerTool(
		'log_food',
		{
			title: 'Log Food',
			outputSchema: TOOL_OUTPUT.log_food,
			description:
				"Log a food entry to the user's daily diary. Specify either a foodId, recipeId, or quickCalories for a quick log (e.g., eating out). The amount is always in servings, not grams — for a recipe with a cookedWeight, convert grams eaten via get_recipe's cookedWeight/totalServings first. Quick logs can also carry extended nutrients via quickNutrients. If no date is provided, the entry is logged for today. Returns the updated daily nutrition status.",
			inputSchema: {
				...describeShape(
					{ ...entryBaseSchema.shape, date: entryBaseSchema.shape.date.optional() },
					ENTRY_FIELD_DOCS
				),
				plannedMealId: z
					.string()
					.uuid()
					.optional()
					.describe('The planned meal this logs; it is logged once.')
			},
			annotations: WRITE
		},
		safe((args) => handleLogFood(userId, args))
	);

	server.registerTool(
		'get_supplement_status',
		{
			title: 'Get Supplement Status',
			outputSchema: TOOL_OUTPUT.get_supplement_status,
			description:
				"Get a supplement checklist showing which supplements are due and whether they've been taken.",
			inputSchema: {
				date: z.string().optional().describe('Date in YYYY-MM-DD format. Defaults to today.')
			},
			annotations: READ_ONLY
		},
		safe(({ date }) => handleGetSupplementStatus(userId, date))
	);

	server.registerTool(
		'log_supplement',
		{
			title: 'Log Supplement',
			description:
				'Mark a supplement as taken. Search by name or provide a specific supplement ID.',
			inputSchema: {
				name: z.string().optional().describe('Supplement name to search for (fuzzy match)'),
				supplementId: z.string().optional().describe('Exact supplement ID'),
				date: z.string().optional().describe('Date in YYYY-MM-DD format. Defaults to today.')
			},
			annotations: WRITE
		},
		safe((args) => handleLogSupplement(userId, args))
	);

	server.registerTool(
		'list_entries',
		{
			title: 'List Entries',
			outputSchema: TOOL_OUTPUT.list_entries,
			description:
				'List all food entries for a given date with food names, meal types, servings, and macros.',
			inputSchema: {
				date: z.string().optional().describe('Date in YYYY-MM-DD format. Defaults to today.')
			},
			annotations: READ_ONLY
		},
		safe(({ date }) => handleListEntries(userId, date))
	);

	server.registerTool(
		'update_entry',
		{
			title: 'Update Entry',
			description:
				'Update an existing food entry. Can change servings, meal type, notes, date, food/recipe reference, or quick log fields.',
			inputSchema: {
				entryId: z.string().uuid().describe('ID of the entry to update'),
				...describeShape(entryUpdateSchema.shape, ENTRY_FIELD_DOCS)
			},
			annotations: UPDATE
		},
		safe((args) => handleUpdateEntry(userId, args))
	);

	server.registerTool(
		'delete_entry',
		{
			title: 'Delete Entry',
			outputSchema: TOOL_OUTPUT.delete_entry,
			description:
				'Delete a food entry from the diary. Returns the updated daily nutrition status.',
			inputSchema: {
				entryId: z.string().describe('ID of the entry to delete'),
				date: z
					.string()
					.optional()
					.describe(
						'Date of the entry in YYYY-MM-DD format. Used to return updated daily status. Defaults to today.'
					)
			},
			annotations: DESTRUCTIVE
		},
		safe(({ entryId, date }) => handleDeleteEntry(userId, entryId, date))
	);

	server.registerTool(
		'get_goals',
		{
			title: 'Get Goals',
			outputSchema: TOOL_OUTPUT.get_goals,
			description:
				"Get the user's daily nutrition goals for calories, protein, carbs, fat, and fiber, plus the optional body weight target and target date. These are the base goals: when the user has enabled activity goal adjustment (get_preferences activityGoalAdjustment/activityCreditPercent), a day with activity calories has raised goals, so for what is left on a given day use get_daily_status, which reports that day's adjusted goals.",
			inputSchema: {},
			annotations: READ_ONLY
		},
		safe(() => handleGetGoals(userId))
	);

	server.registerTool(
		'update_goals',
		{
			title: 'Update Goals',
			description:
				'Set or update daily nutrition goals, and optionally the body weight target (targetWeightKg) and the date it should be reached by (targetDate). All macro goals must be sent on every call.',
			inputSchema: describeShape(goalsSchema.shape, {
				calorieGoal: 'Daily calorie goal',
				proteinGoal: 'Daily protein goal in grams',
				carbGoal: 'Daily carbohydrate goal in grams',
				fatGoal: 'Daily fat goal in grams',
				fiberGoal: 'Daily fiber goal in grams',
				sodiumGoal: 'Daily sodium goal in mg (null to clear)',
				sugarGoal: 'Daily sugar goal in grams (null to clear)',
				targetWeightKg: 'Body weight target in kg (null to clear)',
				targetDate: 'Target date for the body weight target as YYYY-MM-DD (null to clear)'
			}),
			annotations: UPDATE
		},
		safe((args) => handleUpdateGoals(userId, args))
	);

	server.registerTool(
		'list_recipes',
		{
			title: 'List Recipes',
			description:
				"List recipes in the user's database with whole-recipe macro totals (divide by totalServings for per-serving amounts). " +
				'A recipe with a cookedWeight (grams of the finished dish) can also be logged by weight — see log_food. ' +
				'stepCount is the number of cooking steps (0 = no instructions); call get_recipe for the steps themselves. ' +
				'Each recipe carries its labels. Pass query to match the name, then the English labels (so "soup" finds "Gerstensuppe" once labelled).',
			inputSchema: {
				query: z
					.string()
					.optional()
					.describe('Only recipes whose name or English label matches. Omit to list all.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleListRecipes(userId, args))
	);

	server.registerTool(
		'get_recipe',
		{
			title: 'Get Recipe',
			description:
				'Get a recipe with its full ingredient list, its ordered cooking steps (steps: [{ id, sortOrder, text, imageUrl }], empty when it has none) and whole-recipe macro totals (divide by totalServings for per-serving amounts). ' +
				'cookedWeight (grams of the finished dish, if set) lets grams eaten be converted to servings: grams / (cookedWeight / totalServings).',
			inputSchema: {
				recipeId: z.string().describe('ID of the recipe')
			},
			annotations: READ_ONLY
		},
		safe(({ recipeId }) => handleGetRecipe(userId, recipeId))
	);

	server.registerTool(
		'get_food',
		{
			title: 'Get Food',
			description: 'Get full nutritional details for a specific food by ID.',
			inputSchema: {
				foodId: z.string().describe('ID of the food')
			},
			annotations: READ_ONLY
		},
		safe(({ foodId }) => handleGetFood(userId, foodId))
	);

	server.registerTool(
		'list_favorites',
		{
			title: 'List Favorites',
			description: "List the user's favorite foods and recipes, sorted by most frequently logged.",
			inputSchema: {},
			annotations: READ_ONLY
		},
		safe(() => handleListFavorites(userId))
	);

	server.registerTool(
		'log_weight',
		{
			title: 'Log Weight',
			description: 'Log a body weight measurement.',
			inputSchema: {
				weightKg: weightCreateSchema.shape.weightKg.describe('Weight in kilograms'),
				date: weightCreateSchema.shape.entryDate
					.optional()
					.describe('Date in YYYY-MM-DD format. Defaults to today.'),
				notes: weightCreateSchema.shape.notes.describe('Optional notes')
			},
			annotations: WRITE
		},
		safe((args) => handleLogWeight(userId, args))
	);

	server.registerTool(
		'get_weight',
		{
			title: 'Get Weight',
			description: 'Get the latest weight entry, or weight trend over a date range.',
			inputSchema: {
				from: z.string().optional().describe('Start date in YYYY-MM-DD format (for trend)'),
				to: z.string().optional().describe('End date in YYYY-MM-DD format (for trend)')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetWeight(userId, args))
	);

	server.registerTool(
		'get_weekly_stats',
		{
			title: 'Get Weekly Stats',
			outputSchema: TOOL_OUTPUT.get_weekly_stats,
			description:
				'Get average daily nutrition over 7 days. Defaults to the past 7 days. Use startDate and endDate for a custom range.',
			inputSchema: {
				startDate: dateStr
					.optional()
					.describe('Custom start date in YYYY-MM-DD format. Omit for past 7 days.'),
				endDate: dateStr
					.optional()
					.describe('Custom end date in YYYY-MM-DD format. Omit for today.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetWeeklyStats(userId, args.startDate, args.endDate))
	);

	server.registerTool(
		'get_monthly_stats',
		{
			title: 'Get Monthly Stats',
			outputSchema: TOOL_OUTPUT.get_monthly_stats,
			description:
				'Get average daily nutrition over 30 days. Defaults to the past 30 days. Use startDate and endDate for a custom range.',
			inputSchema: {
				startDate: dateStr
					.optional()
					.describe('Custom start date in YYYY-MM-DD format. Omit for past 30 days.'),
				endDate: dateStr
					.optional()
					.describe('Custom end date in YYYY-MM-DD format. Omit for today.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetMonthlyStats(userId, args.startDate, args.endDate))
	);

	server.registerTool(
		'copy_entries',
		{
			title: 'Copy Entries',
			description:
				"Copy all food entries from one date to another. Useful for repeating a day's meals.",
			inputSchema: {
				fromDate: z.string().describe('Source date in YYYY-MM-DD format'),
				toDate: z
					.string()
					.optional()
					.describe('Target date in YYYY-MM-DD format. Defaults to today.')
			},
			annotations: WRITE
		},
		safe((args) => handleCopyEntries(userId, args))
	);

	server.registerTool(
		'find_food_by_barcode',
		{
			title: 'Find Food By Barcode',
			description:
				"Look up a food in the user's database by barcode number. Falls back to Open Food Facts if not found locally.",
			inputSchema: {
				barcode: z.string().describe('Barcode number to search for')
			},
			annotations: READ_ONLY
		},
		safe(({ barcode }) => handleFindFoodByBarcode(userId, barcode))
	);

	server.registerTool(
		'search_openfoodfacts',
		{
			title: 'Search Open Food Facts',
			description:
				'Search Open Food Facts for products by name. Returns nutritional data that can be used with create_food to add products to the database. When Open Food Facts cannot be reached the result carries unavailable: true, which is not the same as no matching product.',
			inputSchema: {
				query: z.string().describe('Search query for product name'),
				limit: z.number().optional().describe('Max results to return. Defaults to 5.')
			},
			annotations: READ_ONLY
		},
		safe(({ query, limit }) => handleSearchOpenFoodFacts(query, limit))
	);

	server.registerTool(
		'update_food',
		{
			title: 'Update Food',
			description:
				'Update an existing food item in the database. Supports extended nutrients (vitamins, minerals, etc.).',
			inputSchema: {
				foodId: z.string().uuid().describe('The food ID to update'),
				...describeShape(foodUpdateSchema.shape, FOOD_FIELD_DOCS)
			},
			annotations: UPDATE
		},
		safe(({ foodId, ...rest }) => handleUpdateFood(userId, { foodId, ...rest }))
	);

	server.registerTool(
		'delete_food',
		{
			title: 'Delete Food',
			description:
				'Delete a food from the database. If the food has diary entries, returns blocked status unless force=true.',
			inputSchema: {
				foodId: z.string().describe('The food ID to delete'),
				force: z.boolean().optional().describe('Force delete even if food has diary entries')
			},
			annotations: DESTRUCTIVE
		},
		safe((args) => handleDeleteFood(userId, args))
	);

	server.registerTool(
		'merge_foods',
		{
			title: 'Merge Foods',
			description:
				'Merge one or more duplicate foods into a keeper food. Re-points every diary entry, recipe ingredient, and supplement ingredient referencing a source food to the keeper (rescaling servings so historical macros stay the same), unions food labels onto the keeper, and deletes the source foods. Fields the keeper is missing are backfilled from the sources; use overrides to force a specific value. Irreversible.',
			inputSchema: {
				keeperId: z
					.string()
					.uuid()
					.describe('The food ID to keep — every source is merged into this one.'),
				sourceIds: z
					.array(z.string().uuid())
					.min(1)
					.max(20)
					.describe('Food IDs to merge into the keeper and delete. Cannot include keeperId.'),
				overrides: z
					.record(z.string(), z.unknown())
					.optional()
					.describe(
						'Optional field values to force on the merged result, overriding both the keeper and the auto-filled source values, e.g. {"name": "Greek Yogurt", "brand": "FAGE"}.'
					)
			},
			annotations: DESTRUCTIVE
		},
		safe((args) => handleMergeFoods(userId, args))
	);

	server.registerTool(
		'find_duplicate_foods',
		{
			title: 'Find Duplicate Foods',
			description:
				"Scan the user's food database for likely duplicates: foods sharing a barcode (UPC-A and EAN-13 encodings of one code count as the same), foods with the exact same name and brand, and foods with a very similar name and near-identical macros per serving. Foods that both have a different product barcode are never grouped, and similar-macro matches skip foods whose brands clearly differ. Returns groups of candidate foods to review and merge with merge_foods.",
			inputSchema: {},
			annotations: READ_ONLY
		},
		safe(() => handleFindDuplicateFoods(userId))
	);

	server.registerTool(
		'list_recent_foods',
		{
			title: 'List Recent Foods',
			description: 'List recently logged foods, ordered by most recent.',
			inputSchema: {
				limit: z.number().optional().describe('Max number of foods to return. Defaults to 25.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleListRecentFoods(userId, args))
	);

	server.registerTool(
		'update_recipe',
		{
			title: 'Update Recipe',
			description:
				'Update an existing recipe. Can change name, servings, cooking steps, or replace all ingredients. ' +
				'ingredients and steps each replace the whole list when provided (steps: [] clears them) and stay unchanged when omitted. ' +
				"includeRecipes appends scaled copies of other recipes to the recipe's current ingredients (or to the ingredients you pass), as a snapshot.",
			inputSchema: {
				recipeId: z.string().uuid().describe('The recipe ID to update'),
				...describeShape(
					{ ...recipeUpdateSchema.shape, includeRecipes: includeRecipesSchema.optional() },
					RECIPE_FIELD_DOCS
				)
			},
			annotations: UPDATE
		},
		safe(({ recipeId, ...rest }) => handleUpdateRecipe(userId, { recipeId, ...rest }))
	);

	server.registerTool(
		'delete_recipe',
		{
			title: 'Delete Recipe',
			description:
				'Delete a recipe. If the recipe has diary entries, returns blocked status unless force=true.',
			inputSchema: {
				recipeId: z.string().describe('The recipe ID to delete'),
				force: z.boolean().optional().describe('Force delete even if recipe has diary entries')
			},
			annotations: DESTRUCTIVE
		},
		safe((args) => handleDeleteRecipe(userId, args))
	);

	// Inline food payload for supplement ingredients. Matches the web form:
	// servingUnit is fixed to 'g' since supplement nutrients are per-dose, and
	// the dosage (e.g. "5000 IU") is preserved in ingredientsText for display.
	const inlineIngredientFoodSchema = z.object({
		name: z.string().describe('Ingredient name (e.g. "Vitamin D3")'),
		ingredientsText: z
			.string()
			.optional()
			.describe('Dosage label, e.g. "200 mg"; set its nutrients too'),
		...nutrientInputSchema
	});

	const supplementIngredientInputSchema = z
		.object({
			foodId: z
				.string()
				.optional()
				.describe('ID of an existing food (usually kind=supplement) to back this ingredient'),
			food: inlineIngredientFoodSchema
				.optional()
				.describe(
					'Inline backing food to create on the fly. Provide either foodId OR food, not both.'
				),
			servings: z
				.number()
				.optional()
				.describe('Servings of the backing food per dose. Defaults to 1.')
		})
		.refine((v) => Boolean(v.foodId) !== Boolean(v.food), {
			message: 'Each ingredient must provide either foodId or food, not both'
		});

	const scheduleRuleDescription =
		'Recurrence rule, an iCalendar RRULE subset counted from scheduleStartDate: FREQ=DAILY|WEEKLY|MONTHLY, optional INTERVAL (max 365 days, 52 weeks, 12 months), BYDAY=MO,TU,WE,TH,FR,SA,SU for WEEKLY, BYMONTHDAY=1-31 or -1 (last day) for MONTHLY. E.g. FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH or FREQ=MONTHLY;BYMONTHDAY=1,-1. Overrides scheduleType.';
	const scheduleRuleUpdateDescription =
		'Recurrence rule as in create_supplement, e.g. FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH. Overrides scheduleType.';

	server.registerTool(
		'create_supplement',
		{
			title: 'Create Supplement',
			description:
				"Create a new supplement with schedule and ingredients. Each ingredient needs a backing food (kind='supplement') that carries its nutrient data. Pass `foodId` to reuse an existing backing food, or `food: { name, nutrients... }` to create one inline.",
			inputSchema: {
				name: z.string().describe('Supplement name'),
				scheduleRule: z.string().optional().describe(scheduleRuleDescription),
				scheduleType: z
					.enum(scheduleTypeValues)
					.optional()
					.describe('Legacy; required without scheduleRule'),
				scheduleDays: z
					.array(z.number().int().min(0).max(6))
					.optional()
					.describe('Days of week (0=Sun..6=Sat) for weekly/specific_days'),
				scheduleStartDate: z
					.string()
					.optional()
					.describe('Start date in YYYY-MM-DD format; an INTERVAL counts from it'),
				timeOfDay: z
					.enum(['morning', 'noon', 'evening'])
					.optional()
					.describe('Preferred time of day'),
				reminderTimes: z
					.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
					.max(6)
					.optional()
					.describe(
						'Local wall-clock reminder times as HH:MM (24h), e.g. ["08:00", "20:00"]. Max 6. The mobile apps schedule local notifications from these, and the server sends a Web Push notification for the web app if the user has enabled it.'
					),
				ingredients: z
					.array(supplementIngredientInputSchema)
					.min(1)
					.max(50)
					.describe('At least one ingredient'),
				isActive: z
					.boolean()
					.optional()
					.describe('Whether the supplement is active. Defaults to true.')
			},
			annotations: WRITE
		},
		safe((args) => handleCreateSupplement(userId, args))
	);

	server.registerTool(
		'list_supplements',
		{
			title: 'List Supplements',
			description: "List the user's supplements.",
			inputSchema: {
				activeOnly: z
					.boolean()
					.optional()
					.describe('Only show active supplements. Defaults to true.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleListSupplements(userId, args))
	);

	server.registerTool(
		'update_supplement',
		{
			title: 'Update Supplement',
			description: 'Update an existing supplement.',
			inputSchema: {
				supplementId: z.string().describe('The supplement ID to update'),
				name: z.string().optional().describe('New name'),
				scheduleRule: z.string().optional().nullable().describe(scheduleRuleUpdateDescription),
				scheduleType: z.enum(scheduleTypeValues).optional().describe('New schedule type'),
				scheduleDays: z
					.array(z.number().int().min(0).max(6))
					.optional()
					.describe('New days of week'),
				scheduleStartDate: z.string().optional().describe('New start date'),
				timeOfDay: z
					.enum(['morning', 'noon', 'evening'])
					.optional()
					.nullable()
					.describe('New time of day'),
				reminderTimes: z
					.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
					.max(6)
					.optional()
					.nullable()
					.describe(
						'New local wall-clock reminder times as HH:MM (24h), e.g. ["08:00", "20:00"]. Max 6. Replaces all existing times. The mobile apps schedule local notifications from these, and the server sends a Web Push notification for the web app if the user has enabled it.'
					),
				isActive: z.boolean().optional().describe('Active status'),
				ingredients: z
					.array(supplementIngredientInputSchema)
					.min(1)
					.max(50)
					.optional()
					.describe('New ingredients (replaces all; must have at least one)')
			},
			annotations: UPDATE
		},
		safe(({ supplementId, ...rest }) => handleUpdateSupplement(userId, { supplementId, ...rest }))
	);

	server.registerTool(
		'delete_supplement',
		{
			title: 'Delete Supplement',
			description: 'Delete a supplement.',
			inputSchema: {
				supplementId: z.string().describe('The supplement ID to delete')
			},
			annotations: DESTRUCTIVE
		},
		safe((args) => handleDeleteSupplement(userId, args))
	);

	server.registerTool(
		'unlog_supplement',
		{
			title: 'Unlog Supplement',
			description: 'Remove a supplement log entry (mark as not taken).',
			inputSchema: {
				supplementId: z.string().describe('The supplement ID to unlog'),
				date: z.string().optional().describe('Date in YYYY-MM-DD format. Defaults to today.')
			},
			annotations: DESTRUCTIVE
		},
		safe((args) => handleUnlogSupplement(userId, args))
	);

	server.registerTool(
		'update_weight',
		{
			title: 'Update Weight',
			description: 'Update an existing weight entry.',
			inputSchema: {
				weightId: z.string().uuid().describe('The weight entry ID to update'),
				...describeShape(weightUpdateSchema.shape, {
					weightKg: 'New weight in kilograms',
					entryDate: 'New date in YYYY-MM-DD format',
					notes: 'New notes'
				})
			},
			annotations: UPDATE
		},
		safe(({ weightId, ...rest }) => handleUpdateWeight(userId, { weightId, ...rest }))
	);

	server.registerTool(
		'delete_weight',
		{
			title: 'Delete Weight',
			description: 'Delete a weight entry.',
			inputSchema: {
				weightId: z.string().describe('The weight entry ID to delete')
			},
			annotations: DESTRUCTIVE
		},
		safe((args) => handleDeleteWeight(userId, args))
	);

	server.registerTool(
		'log_sleep',
		{
			title: 'Log Sleep',
			description: 'Log a sleep entry. Records duration and quality for a given date.',
			inputSchema: {
				durationMinutes: sleepCreateSchema.shape.durationMinutes.describe(
					'Total sleep duration in minutes'
				),
				quality: sleepCreateSchema.shape.quality.describe(
					'Sleep quality rating from 1 (poor) to 10 (great)'
				),
				date: sleepCreateSchema.shape.entryDate
					.optional()
					.describe('Date in YYYY-MM-DD format. Defaults to today.'),
				bedtime: sleepCreateSchema.shape.bedtime.describe('Bedtime as ISO datetime string'),
				wakeTime: sleepCreateSchema.shape.wakeTime.describe('Wake time as ISO datetime string'),
				wakeUps: sleepCreateSchema.shape.wakeUps.describe(
					'Number of times woken up during the night'
				),
				notes: sleepCreateSchema.shape.notes.describe('Optional notes')
			},
			annotations: WRITE
		},
		safe((args) => handleLogSleep(userId, args))
	);

	server.registerTool(
		'get_sleep',
		{
			title: 'Get Sleep',
			description: 'Get the latest sleep entry, or sleep entries over a date range.',
			inputSchema: {
				from: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.optional()
					.describe('Start date in YYYY-MM-DD format'),
				to: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.optional()
					.describe('End date in YYYY-MM-DD format'),
				limit: z
					.number()
					.int()
					.min(1)
					.max(365)
					.optional()
					.describe('Max entries to return when using date range. Defaults to 100.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetSleep(userId, args))
	);

	server.registerTool(
		'update_sleep',
		{
			title: 'Update Sleep',
			description: 'Update an existing sleep entry.',
			inputSchema: {
				id: z.string().uuid().describe('Sleep entry ID to update'),
				...describeShape(sleepUpdateSchema.shape, {
					durationMinutes: 'New total sleep duration in minutes',
					quality: 'New sleep quality rating from 1 (poor) to 10 (great)',
					entryDate: 'New date in YYYY-MM-DD format',
					bedtime: 'New bedtime as ISO datetime string (null to clear)',
					wakeTime: 'New wake time as ISO datetime string (null to clear)',
					wakeUps: 'New number of wake-ups (null to clear)',
					notes: 'New notes (null to clear)'
				})
			},
			annotations: UPDATE
		},
		safe((args) => handleUpdateSleep(userId, args))
	);

	server.registerTool(
		'delete_sleep',
		{
			title: 'Delete Sleep',
			description: 'Delete a sleep entry.',
			inputSchema: {
				id: z.string().uuid().describe('Sleep entry ID to delete')
			},
			annotations: DESTRUCTIVE
		},
		safe((args) => handleDeleteSleep(userId, args))
	);

	server.registerTool(
		'get_daily_breakdown',
		{
			title: 'Get Daily Breakdown',
			description:
				'Get daily nutrition totals for a date range, with one row per day. Rows also carry water intake, activity calories and the activity note on days where those were recorded.',
			inputSchema: {
				...dateRangeSchema
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetDailyBreakdown(userId, args))
	);

	server.registerTool(
		'get_meal_breakdown',
		{
			title: 'Get Meal Breakdown',
			description: 'Get nutrition totals broken down by meal type for a date range.',
			inputSchema: {
				...dateRangeSchema
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetMealBreakdown(userId, args))
	);

	server.registerTool(
		'get_top_foods',
		{
			title: 'Get Top Foods',
			description:
				'Get the most frequently logged foods over a period (no supplements), or with sort set to a macro, the foods that contributed the most of it in total (e.g. what drives fat intake). Macros are per logged entry on average; multiply by count for the total.',
			inputSchema: {
				days: z
					.number()
					.int()
					.min(1)
					.max(365)
					.optional()
					.describe('Number of days to look back. Defaults to 7.'),
				limit: z
					.number()
					.int()
					.min(1)
					.max(100)
					.optional()
					.describe('Max number of foods to return. Defaults to 10.'),
				sort: topFoodsSortSchema
					.optional()
					.describe('Rank by log count (default) or by total contribution to a macro.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetTopFoods(userId, args))
	);

	server.registerTool(
		'get_streaks',
		{
			title: 'Get Streaks',
			outputSchema: TOOL_OUTPUT.get_streaks,
			description: 'Get current and longest logging streaks (consecutive days with entries).',
			inputSchema: {},
			annotations: READ_ONLY
		},
		safe(() => handleGetStreaks(userId))
	);

	server.registerTool(
		'get_maintenance_calories',
		{
			title: 'Get Maintenance Calories',
			description:
				'Estimate maintenance calories (TDEE) from the weight trend and logged intake over a date range. Needs at least two weight entries and some food entries in the range; 4+ weeks of consistent logging gives a usable estimate. Defaults to the last 28 days.',
			inputSchema: {
				startDate: z
					.string()
					.optional()
					.describe('Start date in YYYY-MM-DD format. Defaults to 27 days before endDate.'),
				endDate: z
					.string()
					.optional()
					.describe('End date in YYYY-MM-DD format. Defaults to today.'),
				muscleRatio: z
					.number()
					.min(0)
					.max(1)
					.optional()
					.describe(
						'Share of the weight change assumed to be lean mass (0-1). Defaults to the app-wide assumption.'
					)
			},
			outputSchema: TOOL_OUTPUT.get_maintenance_calories,
			annotations: READ_ONLY
		},
		safe((args) => handleGetMaintenanceCalories(userId, args))
	);

	// Analytics tools
	server.registerTool(
		'get_food_diversity',
		{
			title: 'Get Food Diversity',
			description:
				'Analyze dietary variety over a date range. Shows unique foods (no supplements), diversity score, and most/least eaten foods.',
			inputSchema: {
				...dateRangeSchema
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetFoodDiversity(userId, args))
	);

	server.registerTool(
		'get_meal_timing',
		{
			title: 'Get Meal Timing',
			description:
				'Analyze meal timing patterns over a date range. Shows when meals are typically eaten and calorie distribution by time of day.',
			inputSchema: {
				...dateRangeSchema
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetMealTiming(userId, args))
	);

	server.registerTool(
		'get_sleep_food_correlation',
		{
			title: 'Get Sleep Food Correlation',
			description:
				'Analyze correlations between sleep quality/duration and daily nutrition. Shows how calorie and macro intake relates to sleep patterns.',
			inputSchema: {
				...dateRangeSchema
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetSleepFoodCorrelation(userId, args))
	);

	server.registerTool(
		'get_weight_food_series',
		{
			title: 'Get Weight Food Series',
			description:
				'Get weight and daily calorie data over a date range for trend analysis. Shows how calorie intake correlates with weight changes.',
			inputSchema: {
				...dateRangeSchema
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetWeightFoodSeries(userId, args))
	);

	server.registerTool(
		'get_extended_nutrients',
		{
			title: 'Get Extended Nutrients',
			description:
				'Get detailed extended nutrient data (vitamins, minerals, etc.) for food entries over a date range.',
			inputSchema: {
				...dateRangeSchema
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetExtendedNutrients(userId, args))
	);

	server.registerTool(
		'get_daily_nutrients',
		{
			title: 'Get Daily Nutrients',
			description:
				'Get daily totals for all nutrients (core macros and extended) over a date range, with one row per day.',
			inputSchema: {
				...dateRangeSchema
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetDailyNutrients(userId, args))
	);

	// Nutrient adequacy & meal planning
	server.registerTool(
		'get_nutrient_gaps',
		{
			title: 'Get Nutrient Gaps',
			outputSchema: TOOL_OUTPUT.get_nutrient_gaps,
			description:
				'Compare average intake against reference values for all 31 nutrients that have one, worst first. ' +
				'Verdicts follow the EAR cut-point method, so there is no traffic light at the RDA for an individual: ' +
				'"likely_adequate" at or above the RDA, "uncertain" between EAR and RDA, "likely_inadequate" below the EAR, ' +
				'"no_conclusion" below an Adequate Intake, "above_limit" over the sodium ceiling, and "depends_on_sex" when ' +
				'the male and female references disagree and the user has not set one. ' +
				'`referenceSet` is the user\u2019s reference values ("us", "ch" Swiss FSVO, "custom" their own); a row\u2019s ' +
				'`referenceSet` is its source (US where the set has none, null for a goal). Swiss EARs are EFSA ARs (none for ' +
				'vitamin D, iodine, thiamin, niacin: "uncertain" below them); custom values read as an AI (sodium: a ceiling). ' +
				'Niacin (vitaminB3) is assessed as estimated niacin equivalents (niacin + protein in g / 6), because every ' +
				'reference set is in niacin equivalents, custom values included: its row keeps `avgIntake` as the logged ' +
				'niacin and adds `assessedIntake` and `intakeBasis: "niacin_equivalents"`, and `pct`, `verdict` and ' +
				'`deficitPerDay` come from `assessedIntake`. A day with no niacin data stays unmeasured, whatever its protein. ' +
				'`lowerBound`: known from supplements only, the real intake is at least that. ' +
				'IMPORTANT: nutrients in `unmeasured` are NOT adequate — nothing the user logged carried a value for them ' +
				'("no_data") or too little of the day did ("low_coverage"). Never report those as fine. ' +
				'A day whose coverage falls below the threshold is dropped rather than counted as a zero. ' +
				'`fiberGoal` and `sodiumGoal` from the user\u2019s goals override the reference where set.',
			inputSchema: {
				startDate: dateStr
					.optional()
					.describe('Start of the window. Defaults to 29 days before endDate.'),
				endDate: dateStr
					.optional()
					.describe('End of the window. Defaults to today in the user timezone.'),
				biologicalSex: z
					.enum(['male', 'female'])
					.optional()
					.describe(
						'Overrides the stored preference for this call. Without either, nutrients whose references differ by sex report "depends_on_sex".'
					),
				minCoverage: z
					.number()
					.min(0)
					.max(1)
					.optional()
					.describe(
						'Minimum share of a day\u2019s calories that must carry a nutrient for the day to count. Defaults to 0.7.'
					),
				includeAdequate: z
					.boolean()
					.optional()
					.describe(
						'Set false to return only nutrients that are not likely adequate. Defaults to true.'
					),
				topContributors: z
					.number()
					.int()
					.min(0)
					.max(10)
					.optional()
					.describe(
						'How many top contributing foods to list per nutrient. Defaults to 3, 0 to omit.'
					)
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetNutrientGaps(userId, args))
	);

	server.registerTool(
		'find_nutrient_sources',
		{
			title: 'Find Nutrient Sources',
			outputSchema: TOOL_OUTPUT.find_nutrient_sources,
			description:
				'Rank the user\u2019s foods and recipes by how much of a daily nutrient shortfall one serving would close. ' +
				'Score is 0.6 x gap closure (capped at one whole gap) + 0.4 x nutrient density per 100 kcal, judged against ' +
				'the user\u2019s own average intake, then multiplied by a familiarity bonus (favourite, recently logged, ' +
				'often logged; at most 1.35) and 0.9 for catalog results, so a food they already eat wins a close call. ' +
				'Every candidate carries its own numbers — amount per serving, percent of the gap, servings and calories to ' +
				'close it, and a `practical` flag — so explain a pick from those rather than from the score. ' +
				'Deficits default to a fresh 30-day gap report; the niacin (vitaminB3) deficit is in estimated niacin ' +
				'equivalents, while its candidates are ranked by their preformed niacin per serving. Set `catalogQuery` to also search the base food catalog by ' +
				'name; those results are not in the user\u2019s database yet and need create_food first.',
			inputSchema: {
				nutrients: z
					.array(z.string())
					.min(1)
					.max(6)
					.describe(
						'Nutrient keys to close, e.g. ["iron", "vitaminD"]. Use the keys from get_nutrient_gaps.'
					),
				deficits: z
					.record(z.string(), z.number())
					.optional()
					.describe('Explicit daily shortfall per nutrient, overriding the computed one.'),
				includeFoods: z
					.boolean()
					.optional()
					.describe('Include the user\u2019s own foods. Defaults to true.'),
				includeRecipes: z
					.boolean()
					.optional()
					.describe('Include the user\u2019s recipes. Defaults to true.'),
				catalogQuery: z
					.string()
					.optional()
					.describe(
						'Name search against the base food catalog. Required to include catalog results.'
					),
				limit: z
					.number()
					.int()
					.min(1)
					.max(30)
					.optional()
					.describe('How many candidates to return. Defaults to 10.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleFindNutrientSources(userId, args))
	);

	server.registerTool(
		'get_eating_patterns',
		{
			title: 'Get Eating Patterns',
			outputSchema: TOOL_OUTPUT.get_eating_patterns,
			description:
				'How the user actually eats: meal timing and eating window, meal regularity, calorie front-loading and ' +
				'day-to-day cycling, weekday versus weekend, protein per day and across meals, ' +
				'food variety, and a per-meal-slot breakdown of calories, protein and typical clock time. Use it to fit a plan ' +
				'to existing habits rather than inventing a schedule. Per-day series are omitted.',
			inputSchema: {
				startDate: dateStr
					.optional()
					.describe('Start of the window. Defaults to 89 days before endDate.'),
				endDate: dateStr
					.optional()
					.describe('End of the window. Defaults to today in the user timezone.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetEatingPatterns(userId, args))
	);

	server.registerTool(
		'get_meal_plan_context',
		{
			title: 'Get Meal Plan Context',
			outputSchema: TOOL_OUTPUT.get_meal_plan_context,
			description:
				'Everything needed to build a meal plan in one call: goals, maintenance calories, latest weight, the ' +
				'priority nutrient gaps (niacin as estimated niacin equivalents, see get_nutrient_gaps), eating-pattern summary, per-meal-slot calorie split, favourites, most-logged ' +
				'foods, recipes with per-serving macros, and the available meal types. Start here before planning, then ' +
				'use find_nutrient_sources for the specific gaps worth closing. Capped for context size: recipes carry ' +
				'per-serving macros only and there are no per-day series.',
			inputSchema: {
				planDays: z
					.number()
					.int()
					.min(1)
					.max(31)
					.optional()
					.describe('How many days the plan will cover. Defaults to 7.'),
				analysisDays: z
					.number()
					.int()
					.min(7)
					.max(366)
					.optional()
					.describe('How many days of history to summarise. Defaults to 30.'),
				maxFoods: z
					.number()
					.int()
					.min(1)
					.max(100)
					.optional()
					.describe('Cap on most-logged foods. Defaults to 40.'),
				maxRecipes: z
					.number()
					.int()
					.min(1)
					.max(50)
					.optional()
					.describe('Cap on recipes. Defaults to 20.'),
				maxGapNutrients: z
					.number()
					.int()
					.min(1)
					.max(31)
					.optional()
					.describe('Cap on priority gap nutrients. Defaults to 8.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetMealPlanContext(userId, args))
	);

	// Meal types
	server.registerTool(
		'list_meal_types',
		{
			title: 'List Meal Types',
			outputSchema: TOOL_OUTPUT.list_meal_types,
			description:
				"List all meal types available to the user, including default types (Breakfast, Lunch, Dinner, Snacks) and any custom meal types they've created.",
			inputSchema: {},
			annotations: READ_ONLY
		},
		safe(() => handleListMealTypes(userId))
	);

	// Supplement history
	server.registerTool(
		'get_supplement_history',
		{
			title: 'Get Supplement History',
			description:
				'Get supplement intake history over a date range. Shows which supplements were taken on which days.',
			inputSchema: {
				from: dateStr.describe('Start date in YYYY-MM-DD format'),
				to: dateStr.describe('End date in YYYY-MM-DD format')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetSupplementHistory(userId, args))
	);

	// Day properties
	server.registerTool(
		'get_day_properties',
		{
			title: 'Get Day Properties',
			description:
				'Get properties for a specific day: fasting-day flag, free-text note, water intake in ml, and activity calories burned with an optional note.',
			inputSchema: {
				date: dateStr.describe('Date in YYYY-MM-DD format')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetDayProperties(userId, args))
	);

	// activityCaloriesSource is intentionally not exposed on set_day_properties:
	// MCP writes always land through the generic day-properties patch, which
	// defaults the source to 'manual' whenever activityCalories is set without one.
	const { activityCaloriesSource: _activityCaloriesSource, ...dayPropertiesSetShapeForMcp } =
		dayPropertiesSetSchema.shape;

	server.registerTool(
		'set_day_properties',
		{
			title: 'Set Day Properties',
			description:
				"Set properties for a specific day. Omitted fields keep their stored value; pass null to clear one. Activity calories are never subtracted from logged intake, but raise that day's goals in get_daily_status/get_daily_breakdown when the user has enabled activity goal adjustment in their preferences. Setting activityCalories through this tool always records it as a manual entry.",
			inputSchema: describeShape(dayPropertiesSetShapeForMcp, {
				date: 'Date in YYYY-MM-DD format',
				isFastingDay: 'Whether the day is a fasting day',
				notes: 'Free-text note for the day',
				waterMl: 'Water drunk on the day, in millilitres',
				activityCalories: 'Calories burned through activity or exercise on the day',
				activityNote: 'Short description of the activity (e.g. "45 min run")'
			}),
			annotations: UPDATE
		},
		safe((args) => handleSetDayProperties(userId, args))
	);

	server.registerTool(
		'delete_day_properties',
		{
			title: 'Delete Day Properties',
			description:
				'Remove all properties for a specific day (resets fasting status, note, water and activity).',
			inputSchema: {
				date: dateStr.describe('Date in YYYY-MM-DD format')
			},
			annotations: DESTRUCTIVE
		},
		safe((args) => handleDeleteDayProperties(userId, args))
	);

	// Calendar stats
	server.registerTool(
		'get_calendar_stats',
		{
			title: 'Get Calendar Stats',
			description:
				"Get per-day entry presence for a month. Shows which days have food entries logged, useful for adherence tracking. A day also carries its activityCalories when recorded; with the user's activity goal adjustment on, judge that day against its raised goal (base calorie goal plus round(activityCalories × activityCreditPercent / 100)).",
			inputSchema: {
				month: z
					.string()
					.regex(/^\d{4}-\d{2}$/)
					.refine(
						(v) => {
							const m = parseInt(v.split('-')[1], 10);
							return m >= 1 && m <= 12;
						},
						{ message: 'Month must be between 01 and 12' }
					)
					.describe('Month in YYYY-MM format (e.g., "2026-03")')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetCalendarStats(userId, args))
	);

	// AI task queue
	server.registerTool(
		'list_unlabeled_foods',
		{
			title: 'List Unlabeled Foods',
			description:
				"List foods in the user's database that carry fewer than minLabels labels (default 1, i.e. no labels at all), so a labelling sweep can find its work. Returns the name, brand, a snippet of the ingredient list and the labels the food already has — you cannot see the food, so label from those, and extend rather than repeat what is already there.",
			inputSchema: {
				minLabels: z
					.number()
					.int()
					.min(1)
					.max(MAX_LABELS_PER_FOOD)
					.optional()
					.describe(
						'Return foods carrying fewer than this many labels. 1 (default) means unlabelled only; 5 also surfaces thinly labelled foods worth extending.'
					),
				limit: z
					.number()
					.int()
					.min(1)
					.max(200)
					.optional()
					.describe('Maximum number of foods to return. Defaults to 50.'),
				offset: z
					.number()
					.int()
					.min(0)
					.optional()
					.describe('Number of foods to skip for pagination.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleListUnlabeledFoods(userId, args))
	);

	server.registerTool(
		'set_food_labels',
		{
			title: 'Set Food Labels',
			description: `Replace the labels you previously wrote for one food. ${LABEL_CONTRACT} Labels are normalized server-side (lowercased, singularized), and your write never touches labels the user set by hand. Prefer set_food_labels_batch when labelling more than one food.`,
			inputSchema: {
				foodId: z.string().uuid().describe('ID of the food to label'),
				labels: z
					.array(z.string())
					.max(MAX_LABELS_PER_FOOD)
					.describe('General en_US nouns for what the food is. Pass an empty array to clear.')
			},
			annotations: UPDATE
		},
		safe((args) => handleSetFoodLabels(userId, args))
	);

	server.registerTool(
		'set_food_labels_batch',
		{
			title: 'Set Food Labels (Batch)',
			description: `Label many foods in one call — the normal way to run a labelling sweep. ${LABEL_CONTRACT} By default (mode "extend") your labels are added to what the food already carries; mode "replace" swaps out the labels you wrote before. Either way labels the user set by hand are never touched, and the cap of ${MAX_LABELS_PER_FOOD} per food is hard: labels that do not fit come back per item as "dropped". Results are per-item, so one unknown id does not fail the batch.`,
			inputSchema: {
				mode: z
					.enum(['replace', 'extend'])
					.optional()
					.describe(
						'"extend" (default) adds to existing labels; "replace" swaps out your earlier ones.'
					),
				items: z
					.array(
						z.object({
							foodId: z.string().uuid().describe('ID of the food to label'),
							labels: z.array(z.string()).max(MAX_LABELS_PER_FOOD)
						})
					)
					.min(1)
					.max(MAX_BATCH_ITEMS)
					.describe(`Up to ${MAX_BATCH_ITEMS} foods with their labels.`)
			},
			annotations: UPDATE
		},
		safe((args) => handleSetFoodLabelsBatch(userId, args))
	);

	server.registerTool(
		'list_unlabeled_recipes',
		{
			title: 'List Unlabeled Recipes',
			description:
				'List recipes that carry fewer than minLabels labels (default 1, i.e. no labels at all), so a labelling sweep can find its work. Returns the recipe name, the names of its ingredient foods, its image URL (if any) and the labels it already has — label from those, and extend rather than repeat what is already there.',
			inputSchema: {
				minLabels: z
					.number()
					.int()
					.min(1)
					.max(MAX_LABELS_PER_FOOD)
					.optional()
					.describe(
						'Return recipes carrying fewer than this many labels. 1 (default) means unlabelled only; 5 also surfaces thinly labelled recipes worth extending.'
					),
				limit: z
					.number()
					.int()
					.min(1)
					.max(200)
					.optional()
					.describe('Maximum number of recipes to return. Defaults to 50.'),
				offset: z
					.number()
					.int()
					.min(0)
					.optional()
					.describe('Number of recipes to skip for pagination.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleListUnlabeledRecipes(userId, args))
	);

	server.registerTool(
		'set_recipe_labels',
		{
			title: 'Set Recipe Labels',
			description: `Replace the labels you previously wrote for one recipe. ${RECIPE_LABEL_CONTRACT} Labels are normalized server-side (lowercased, singularized), and your write never touches labels the user set by hand. Prefer set_recipe_labels_batch when labelling more than one recipe.`,
			inputSchema: {
				recipeId: z.string().uuid().describe('ID of the recipe to label'),
				labels: z
					.array(z.string())
					.max(MAX_LABELS_PER_FOOD)
					.describe('General en_US nouns for what the dish is. Pass an empty array to clear.')
			},
			annotations: UPDATE
		},
		safe((args) => handleSetRecipeLabels(userId, args))
	);

	server.registerTool(
		'set_recipe_labels_batch',
		{
			title: 'Set Recipe Labels (Batch)',
			description: `Label many recipes in one call — the normal way to run a recipe labelling sweep. ${RECIPE_LABEL_CONTRACT} By default (mode "extend") your labels are added to what the recipe already carries; mode "replace" swaps out the labels you wrote before. Either way labels the user set by hand are never touched, and the cap of ${MAX_LABELS_PER_FOOD} per recipe is hard: labels that do not fit come back per item as "dropped". Results are per-item, so one unknown id does not fail the batch.`,
			inputSchema: {
				mode: z
					.enum(['replace', 'extend'])
					.optional()
					.describe(
						'"extend" (default) adds to existing labels; "replace" swaps out your earlier ones.'
					),
				items: z
					.array(
						z.object({
							recipeId: z.string().uuid().describe('ID of the recipe to label'),
							labels: z.array(z.string()).max(MAX_LABELS_PER_FOOD)
						})
					)
					.min(1)
					.max(MAX_BATCH_ITEMS)
					.describe(`Up to ${MAX_BATCH_ITEMS} recipes with their labels.`)
			},
			annotations: UPDATE
		},
		safe((args) => handleSetRecipeLabelsBatch(userId, args))
	);

	server.registerTool(
		'list_labels',
		{
			title: 'List Labels',
			description:
				'The user\'s label vocabulary, shared by foods and recipes: every label in use with how many foods and recipes carry it (count, split into foodCount and recipeCount), most common first. Check it before a labelling sweep so you reuse the nouns already in play ("bread", not "loaf") and search_foods keeps matching consistently.',
			inputSchema: {},
			annotations: READ_ONLY
		},
		safe(() => handleListLabels(userId))
	);

	server.registerTool(
		'list_ai_tasks',
		{
			title: 'List AI Tasks',
			description:
				"Meal-logging tasks the user queued for you to process. If a pending list carries a leading note that the user has routed tasks elsewhere (their iPhone or automatic processing), leave them alone unless the user explicitly asks you to process them in this conversation. Workflow for each pending task you do process: call get_ai_task (includes every meal photo the user attached) → identify each food/drink and estimate quantities → use search_foods to match items against the user's food database → log entries with log_food using the task's date, mealType and eatenAt — when eatenAt is null the user back-dated the task without a time, so pass an eatenAt on the task's date at a plausible clock time for its meal type instead of letting it default to now (foodId + servings for matched foods; quickName/quickCalories/quickProtein/quickCarbs/quickFat/quickFiber for unmatched estimates). Create a food only when the task carries a nutrition-label photo, a specific product description with nutrition facts, or a web link with the facts — try find_food_by_barcode first and always pass barcode when one is visible; for a plain meal description, log a matched existing foodId or a quick entry, never create a food. Finish with complete_ai_task, passing the created entry IDs and a short summary. Always close out every task you pick up: if you cannot log one, call dismiss_ai_task with a reason. Both outcomes show your text to the user in their AI Tasks list, and a dismissal also raises a notification, so never resolve a task silently.",
			inputSchema: {
				status: z
					.enum(aiTaskStatusValues)
					.optional()
					.describe('Filter by status. Defaults to pending.'),
				limit: z
					.number()
					.int()
					.min(1)
					.max(200)
					.optional()
					.describe('Max results to return. Defaults to 100.'),
				offset: z
					.number()
					.int()
					.min(0)
					.optional()
					.describe('Number of results to skip for pagination.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleListAiTasks(userId, args))
	);

	server.registerTool(
		'get_ai_task',
		{
			title: 'Get AI Task',
			description:
				'Get full details for a specific AI task, including every attached meal photo as an image. A task can carry several photos — parts of the same meal, packaging, or a nutrition label — so read all of them before logging.',
			inputSchema: {
				id: z.string().describe('ID of the AI task')
			},
			annotations: READ_ONLY
		},
		({ id }) => handleGetAiTask(userId, id)
	);

	server.registerTool(
		'complete_ai_task',
		{
			title: 'Complete AI Task',
			description:
				"Mark an AI task as completed after logging its food entries with log_food. Pass the created entry IDs so the task's history links back to the diary.",
			inputSchema: {
				id: z.string().uuid().describe('ID of the AI task to complete'),
				resultSummary: z
					.string()
					.min(1)
					.describe(
						'Short summary of what you logged, written for the user to read. Shown to them verbatim in their AI Tasks list, so address them directly and name the foods and amounts you entered.'
					),
				entryIds: z
					.array(z.string())
					.optional()
					.describe('IDs of the food entries created for this task')
			},
			annotations: UPDATE
		},
		safe((args) => handleCompleteAiTask(userId, args))
	);

	server.registerTool(
		'dismiss_ai_task',
		{
			title: 'Dismiss AI Task',
			description:
				'Dismiss an AI task without logging any entries, e.g. if it is a duplicate or not actionable. The user is notified of every dismissal, so a reason is required.',
			inputSchema: {
				id: z.string().uuid().describe('ID of the AI task to dismiss'),
				reason: z
					.string()
					.min(1)
					.describe(
						'Why you could not log this task, written for the user to read. They are notified with this text and it stays on the task in their AI Tasks list, so address them directly and say what you would need in order to log it.'
					)
			},
			annotations: UPDATE
		},
		safe((args) => handleDismissAiTask(userId, args))
	);

	// Fasting sessions
	const FAST_DOC =
		"Fasts are finished fasting sessions: startedAt and endedAt are ISO 8601 instants with an explicit UTC offset, targetHours is the goal length in hours (1-168). A fast that is running right now exists only in the fasting timer on the user's device: the server cannot see, start or stop it.";

	const FAST_FIELD_DOCS = {
		startedAt: 'When the fast started, ISO 8601 with UTC offset (e.g. "2026-11-19T20:00:00+01:00")',
		endedAt: 'When the fast ended, ISO 8601 with UTC offset; must be after startedAt',
		targetHours: 'Goal length of the fast in whole hours (1-168), e.g. 16 for 16:8'
	};

	server.registerTool(
		'list_fasts',
		{
			title: 'List Fasts',
			description: `List the user's recorded fasts, most recent first, with their length in minutes and whether the target was reached. ${FAST_DOC}`,
			inputSchema: {
				from: z
					.string()
					.datetime({ offset: true })
					.optional()
					.describe('Only fasts that started at or after this instant (ISO 8601 with UTC offset)'),
				to: z
					.string()
					.datetime({ offset: true })
					.optional()
					.describe('Only fasts that started at or before this instant (ISO 8601 with UTC offset)'),
				limit: z
					.number()
					.int()
					.min(1)
					.max(500)
					.optional()
					.describe('Max fasts to return. Defaults to 30.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleListFasts(userId, args))
	);

	const { startedAt, endedAt, targetHours } = fastingSessionUpsertSchema.shape;

	server.registerTool(
		'log_fast',
		{
			title: 'Log Fast',
			description: `Record a finished fast, e.g. one the user tells you about afterwards. ${FAST_DOC} The fast must be over (endedAt not in the future), last at most 14 days and not overlap a fast already recorded (see list_fasts). If the user is still timing the fast in the app, let them end it there: the app saves it itself, so logging it here as well would record it twice. Ending a fast with the app's timer also flags the day it ended as a fasting day; do that with set_day_properties (isFastingDay) when the user wants the same.`,
			inputSchema: describeShape({ startedAt, endedAt, targetHours }, FAST_FIELD_DOCS),
			annotations: WRITE
		},
		safe((args) => handleLogFast(userId, args))
	);

	server.registerTool(
		'update_fast',
		{
			title: 'Update Fast',
			description:
				'Change the start, end or target of a recorded fast (see list_fasts). Omitted fields keep their value. The changed fast must be over, last at most 14 days and not overlap another recorded fast.',
			inputSchema: {
				fastId: z.string().uuid().describe('ID of the fast to update'),
				...describeShape(fastingSessionUpdateSchema.shape, FAST_FIELD_DOCS)
			},
			annotations: UPDATE
		},
		safe((args) => handleUpdateFast(userId, args))
	);

	server.registerTool(
		'delete_fast',
		{
			title: 'Delete Fast',
			description: 'Delete a recorded fast.',
			inputSchema: {
				fastId: z.string().uuid().describe('ID of the fast to delete')
			},
			annotations: DESTRUCTIVE
		},
		safe((args) => handleDeleteFast(userId, args))
	);

	// Reminders
	const REMINDER_DOC =
		'A reminder prompts the user to log their weight, their sleep or a meal (kind "meal" with mealType) at a local wall-clock time on the chosen weekdays. The Android and iOS apps schedule it as a local notification with Snooze and Skip-today actions once they have synced it; the web app gets a Web Push notification from the server if the user has turned push notifications on. A reminder stays silent on a day when what it asks for is already logged (any weight entry, any sleep entry, or any entry in that meal), and enabled: false keeps it without notifying. Supplement reminders are separate: they are the reminderTimes of each supplement. mealType must be a meal the user has (a default or one of their custom meal types; "lunch" is stored as "Lunch"), and a reminder identical to an existing one (same kind, meal, time and weekdays) is refused.';

	const REMINDER_FIELD_DOCS = {
		kind: 'What to log: "weight", "sleep" or "meal"',
		mealType:
			'The meal a "meal" reminder is for, e.g. "Lunch" or a custom meal type from list_meal_types. Required for kind "meal", omitted otherwise.',
		time: 'Local time it fires, HH:MM (24h), e.g. "07:30"'
	};

	server.registerTool(
		'list_reminders',
		{
			title: 'List Reminders',
			description: `List the user's logging reminders with their time, weekdays and whether they are enabled. ${REMINDER_DOC}`,
			inputSchema: {},
			annotations: READ_ONLY
		},
		safe(() => handleListReminders(userId))
	);

	server.registerTool(
		'create_reminder',
		{
			title: 'Create Reminder',
			description: `Create a logging reminder. ${REMINDER_DOC}`,
			inputSchema: describeShape(reminderCreateSchema.shape, {
				...REMINDER_FIELD_DOCS,
				weekdays: 'Days of the week it fires, 0=Sun..6=Sat. Defaults to every day.',
				enabled: 'Whether it notifies. Defaults to true.'
			}),
			annotations: WRITE
		},
		safe((args) => handleCreateReminder(userId, args))
	);

	server.registerTool(
		'update_reminder',
		{
			title: 'Update Reminder',
			description:
				'Change a logging reminder (see list_reminders). Omitted fields keep their value; weekdays replaces the whole list. Switching kind to "meal" needs mealType; switching away from "meal" drops it.',
			inputSchema: {
				reminderId: z.string().uuid().describe('ID of the reminder to update'),
				...describeShape(reminderUpdateSchema.shape, {
					...REMINDER_FIELD_DOCS,
					weekdays: 'New days of the week it fires, 0=Sun..6=Sat, at least one',
					enabled: 'Whether it notifies; false keeps the reminder without notifying'
				})
			},
			annotations: UPDATE
		},
		safe((args) => handleUpdateReminder(userId, args))
	);

	server.registerTool(
		'delete_reminder',
		{
			title: 'Delete Reminder',
			description:
				'Delete a logging reminder. The devices stop notifying once they have synced the change.',
			inputSchema: {
				reminderId: z.string().uuid().describe('ID of the reminder to delete')
			},
			annotations: DESTRUCTIVE
		},
		safe((args) => handleDeleteReminder(userId, args))
	);

	// Preferences
	server.registerTool(
		'get_preferences',
		{
			title: 'Get Preferences',
			description:
				"Get the user's app preferences: which dashboard widgets are shown and in which order (widgetOrder), the meal order, the extra nutrients shown in the food form, what tapping a favourite does and the favourite meal time windows, the water goal, the start page, pinned insights, whether activity calories raise the day's goals, and the nutrient reference values. Also includes settings update_preferences cannot change: the app language (locale), the time zone, the biological sex used for nutrient references and how queued AI tasks are processed.",
			inputSchema: {},
			annotations: READ_ONLY
		},
		safe(() => handleGetPreferences(userId))
	);

	const preferenceShape = Object.fromEntries(
		ASSISTANT_PREFERENCE_FIELDS.map((key) => [key, preferencesUpdateSchema.shape[key]])
	) as Pick<typeof preferencesUpdateSchema.shape, (typeof ASSISTANT_PREFERENCE_FIELDS)[number]>;

	server.registerTool(
		'update_preferences',
		{
			title: 'Update Preferences',
			description:
				'Change the user\'s app preferences. Omitted fields keep their value; widgetOrder, mealOrder, visibleNutrients, pinnedInsights and favoriteMealTimeframes each replace the whole list, and repeated items are dropped. Meal names in mealOrder and favoriteMealTimeframes must be meals the user has and are stored under their stored names ("lunch" becomes "Lunch"); a custom meal named without customMealTypeId is matched to it, and a mealType that does not fit its customMealTypeId is refused. Only the fields listed here can be changed: the language, time zone, biological sex, AI task processing and account settings are for the user to change in the app\'s settings. Returns the stored values of the fields you changed.',
			inputSchema: describeShape(preferenceShape, {
				showChartWidget: 'Show the calorie and macro chart on the dashboard',
				showFavoritesWidget: 'Show the favourites card for one-tap logging',
				showSupplementsWidget: 'Show the supplement checklist',
				showWeightWidget: 'Show the weight card',
				showMealBreakdownWidget: 'Show the per-meal breakdown',
				showTopFoodsWidget: 'Show the most-logged foods',
				showSleepWidget: 'Show the sleep card',
				showFastingWidget: 'Show the fasting timer',
				showWaterWidget: 'Show the water card',
				showActivityWidget: 'Show the activity card',
				showNotesWidget: 'Show the day notes card',
				showRecipeSuggestionsWidget: 'Show recipe suggestions',
				showRatingPromptWidget: 'Ask "How was it?" about yesterday\'s biggest unrated meal',
				widgetOrder:
					'Dashboard sections from top to bottom, by key. Keys left out are put back at their default place; "day-properties" is a placeholder kept for older apps.',
				startPage: 'The page the app opens on',
				favoriteTapAction:
					'"instant" logs one serving of a favourite on tap; "picker" asks for the amount first',
				favoriteMealAssignmentMode:
					'"time_based" files a tapped favourite into the meal whose time window (favoriteMealTimeframes) contains the current time and asks outside the windows; "ask_meal" always asks which meal',
				favoriteMealTimeframes:
					'Time windows for time_based assignment, each { mealType, customMealTypeId?, startTime, endTime } with local HH:MM times; windows must not overlap. For a custom meal type pass its id from list_meal_types as customMealTypeId. Replaces every window; [] removes them all.',
				mealOrder:
					'Order of the meals in the diary, by name (default and custom meal types). Meals left out are appended.',
				pinnedInsights: `Insight cards pinned on the insights page, by id, at most ${MAX_PINNED_INSIGHTS}`,
				visibleNutrients:
					'Extended nutrient keys shown in the food form, named like the create_food fields',
				waterGoalMl: 'Daily water goal in ml (250-10000); null resets it to 2000',
				activityGoalAdjustment:
					"When true, a day's activity calories (set_day_properties activityCalories) raise that day's goals",
				activityCreditPercent:
					'Share of the activity calories added to the goals when activityGoalAdjustment is on, 0-100',
				todayHeroFigure: "Big number on Today: calories left (default), eaten, or the day's budget",
				nutrientReferenceSet:
					'Nutrient reference values: "us" (default), "ch" (Swiss FSVO) or "custom" (customNutrientReferences)',
				customNutrientReferences:
					'Own values for "custom": { nutrientKey: amount in the unit get_nutrient_gaps reports; niacin (vitaminB3) in mg of niacin equivalents }. Replaces the whole map (send every value to keep); null clears it'
			}),
			annotations: UPDATE
		},
		safe((args) => handleUpdatePreferences(userId, args))
	);

	// Custom meal types
	server.registerTool(
		'create_meal_type',
		{
			title: 'Create Meal Type',
			description:
				'Create a custom meal type (e.g. "Pre-workout") next to Breakfast, Lunch, Dinner and Snacks, for entries, meal reminders and favourite time windows. Names are unique ignoring case, and a default meal name is refused. It goes to the end of the meal order; move it with update_preferences (mealOrder).',
			inputSchema: describeShape(
				{
					...mealTypeCreateSchema.shape,
					sortOrder: mealTypeCreateSchema.shape.sortOrder.max(INT4_MAX).optional()
				},
				{
					name: 'Meal type name, up to 50 characters',
					sortOrder:
						'Position among the custom meal types (0 or more). Rarely needed: the diary follows the mealOrder preference. Defaults to after the last one.'
				}
			),
			annotations: WRITE
		},
		safe((args) => handleCreateMealType(userId, args))
	);

	server.registerTool(
		'update_meal_type',
		{
			title: 'Update Meal Type',
			description:
				'Rename a custom meal type (from list_meal_types), or change its sortOrder. A renamed meal keeps its place in the meal order, its favourite time windows and its meal reminders. Diary entries already logged under the old name keep that name and still show under it; move them with update_entry if the user wants them under the new one. Default meal types cannot be renamed.',
			inputSchema: {
				mealTypeId: z.string().uuid().describe('ID of the custom meal type'),
				...describeShape(
					{
						...mealTypeUpdateSchema.shape,
						sortOrder: mealTypeCreateSchema.shape.sortOrder.max(INT4_MAX).optional()
					},
					{
						name: 'New name, up to 50 characters',
						sortOrder: 'New position among the custom meal types'
					}
				)
			},
			annotations: UPDATE
		},
		safe((args) => handleUpdateMealType(userId, args))
	);

	server.registerTool(
		'delete_meal_type',
		{
			title: 'Delete Meal Type',
			description:
				'Delete a custom meal type. Diary entries logged with it keep its name and still show under it, but it can no longer be picked for new entries. Meal reminders for it keep notifying under that name until deleted with delete_reminder. Refused while a favourite time window uses it: change favoriteMealTimeframes with update_preferences first.',
			inputSchema: {
				mealTypeId: z.string().uuid().describe('ID of the custom meal type to delete')
			},
			annotations: DESTRUCTIVE
		},
		safe((args) => handleDeleteMealType(userId, args))
	);

	// Where-used, brands, nutrient database
	const usageLimit = z
		.number()
		.int()
		.min(1)
		.max(200)
		.optional()
		.describe('Most recent entries to return, 1-200. Defaults to 20.');

	server.registerTool(
		'get_food_usage',
		{
			title: 'Get Food Usage',
			description:
				'Where a food is used: how many diary entries log it (totalEntries) with the most recent ones (date, mealType, servings, eatenAt), the recipes that use it as an ingredient (totalRecipes, up to 50 listed; isLastIngredient: it is their only ingredient, so delete_food cannot remove it), and the supplements it backs (totalSupplements, up to 50 listed). Check it before deleting, merging or changing the nutrition of a food.',
			inputSchema: {
				foodId: z.string().uuid().describe('ID of the food'),
				limit: usageLimit
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetFoodUsage(userId, args))
	);

	server.registerTool(
		'get_recipe_usage',
		{
			title: 'Get Recipe Usage',
			description:
				'How many diary entries log a recipe (totalEntries), with the most recent ones (date, mealType, servings, eatenAt). Check it before deleting a recipe or changing its servings or cooked weight.',
			inputSchema: {
				recipeId: z.string().uuid().describe('ID of the recipe'),
				limit: usageLimit
			},
			annotations: READ_ONLY
		},
		safe((args) => handleGetRecipeUsage(userId, args))
	);

	server.registerTool(
		'list_food_brands',
		{
			title: 'List Food Brands',
			description:
				"The brands in the user's food database with how many foods carry each, most common first, and how many brands match (total). Spellings that differ only in case or spacing count as one brand, shown in its most common spelling.",
			inputSchema: {
				query: z
					.string()
					.max(200)
					.optional()
					.describe('Only brands containing this text, ignoring case'),
				limit: z
					.number()
					.int()
					.min(1)
					.max(500)
					.optional()
					.describe('Max brands to return. Defaults to 100.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleListFoodBrands(userId, args))
	);

	server.registerTool(
		'search_nutrient_database',
		{
			title: 'Search Nutrient Database',
			description:
				'Search the USDA FoodData Central nutrient database for generic and whole foods and plain packaged foods (produce, meat, fish, eggs, grains, nuts, milk, juice), raw or cooked. Returns up to six records with energy and macros (per100g) and every other nutrient the record has (nutrientsPer100g, keyed like the create_food fields), all per 100 g. To create a food from a record, scale the values to its serving and pass them to create_food. When the database is not configured on this server or cannot be reached, the result carries unavailable: true and a hint: use another source then.',
			inputSchema: {
				query: z
					.string()
					.trim()
					.min(1)
					.max(200)
					.describe('Food name in English, e.g. "pear raw" or "chicken breast roasted"')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleSearchNutrientDatabase(userId, args))
	);

	server.registerTool(
		'search_swiss_food_database',
		{
			title: 'Search Swiss Food Composition Database',
			description:
				"Search the Swiss Food Composition Database (naehrwertdaten.ch, FSVO) for generic foods as eaten in Switzerland: fruit, vegetables, meat, fish, eggs, milk and cheese, bread, cereals and common dishes, raw or prepared. The first choice for a generic food; almost every record is generic (use search_openfoodfacts for packaged and branded products). Returns products per 100 g (servingSize 100, servingUnit g) with energy, macros and every other nutrient the database has, keyed like the create_food fields; a nutrient it has no value for is left out, and 0 includes traces. To create a food from a product, scale the values to its serving, pass them to create_food and keep the product's brand (the source attribution the licence asks for). When the database cannot be reached the result carries unavailable: true and a hint: use another source then.",
			inputSchema: {
				query: z
					.string()
					.trim()
					.min(1)
					.max(200)
					.describe('Food name, e.g. "Apfel" or "Hühnerei" in German, "apple" or "egg" in English'),
				language: z
					.enum(['de', 'en'])
					.optional()
					.describe(
						"Language of the query and of the names returned. Defaults to the user's app language."
					),
				limit: z
					.number()
					.int()
					.min(1)
					.max(10)
					.optional()
					.describe('Max results to return, at most 10. Defaults to 5.')
			},
			annotations: READ_ONLY
		},
		safe((args) => handleSearchSwissFoodDatabase(userId, args))
	);

	// Meal plan and shopping list
	const planDate = dateStr.optional();
	const plannedMealShape = {
		date: dateStr,
		mealType: z.string(),
		foodId: z.string().optional(),
		recipeId: z.string().optional(),
		quickName: z.string().optional(),
		quickCalories: z.number().optional(),
		quickProtein: z.number().optional(),
		quickCarbs: z.number().optional(),
		quickFat: z.number().optional(),
		quickFiber: z.number().optional(),
		servings: z.number().optional().describe('Servings the user eats'),
		people: z.number().int().optional().describe('People eating'),
		cookedServings: z.number().optional().describe('Servings cooked, if more than eaten'),
		leftoverOfId: z.string().uuid().optional().describe('Planned meal whose leftovers this eats')
	};

	server.registerTool(
		'get_meal_plan',
		{
			title: 'Get Meal Plan',
			outputSchema: TOOL_OUTPUT.get_meal_plan,
			description: 'Planned meals and totals; defaults to the current week.',
			inputSchema: { from: planDate, to: planDate },
			annotations: READ_ONLY
		},
		safe((args) => handleGetMealPlan(userId, args))
	);

	server.registerTool(
		'plan_meals',
		{
			title: 'Plan Meals',
			description:
				'Plan meals, each with a foodId, recipeId or quickName; never plan dishes rated 1 or 2 stars.',
			inputSchema: { meals: z.array(z.object(plannedMealShape)).min(1).max(50) },
			annotations: WRITE
		},
		safe((args) => handlePlanMeals(userId, args))
	);

	server.registerTool(
		'update_planned_meal',
		{
			title: 'Update Planned Meal',
			description: 'Change a planned meal.',
			inputSchema: {
				id: z.string().uuid(),
				...plannedMealShape,
				date: planDate,
				mealType: plannedMealShape.mealType.optional(),
				cookedServings: z.number().nullable().optional(),
				leftoverOfId: z.string().uuid().nullable().optional()
			},
			annotations: UPDATE
		},
		safe((args) => handleUpdatePlannedMeal(userId, args))
	);

	server.registerTool(
		'delete_planned_meal',
		{
			title: 'Delete Planned Meal',
			description: 'Remove a planned meal.',
			inputSchema: { id: z.string().uuid() },
			annotations: DESTRUCTIVE
		},
		safe((args) => handleDeletePlannedMeal(userId, args))
	);

	server.registerTool(
		'get_shopping_list',
		{
			title: 'Get Shopping List',
			outputSchema: TOOL_OUTPUT.get_shopping_list,
			description: 'The shopping list by department.',
			inputSchema: {},
			annotations: READ_ONLY
		},
		safe(() => handleGetShoppingList(userId))
	);

	server.registerTool(
		'create_shopping_list',
		{
			title: 'Create Shopping List',
			description: 'Build or update the list from the meal plan; defaults to today through Sunday.',
			inputSchema: { from: planDate, to: planDate },
			annotations: UPDATE
		},
		safe((args) => handleCreateShoppingList(userId, args))
	);

	server.registerTool(
		'add_shopping_items',
		{
			title: 'Add Shopping Items',
			description: 'Add items such as "2 Zitronen" or "500 g Mehl".',
			inputSchema: { items: z.array(z.string()).min(1).max(50) },
			annotations: WRITE
		},
		safe((args) => handleAddShoppingItems(userId, args))
	);

	server.registerTool(
		'update_shopping_item',
		{
			title: 'Update Shopping Item',
			description: 'Change or tick a shopping list item.',
			inputSchema: {
				id: z.string().uuid(),
				name: z.string().optional(),
				amount: z.number().nullable().optional(),
				unit: z.enum(['g', 'ml']).nullable().optional(),
				count: z.number().nullable().optional(),
				category: z
					.string()
					.regex(new RegExp(`^(${DEPARTMENTS.join('|')}|order:.+)$`))
					.optional(),
				checked: z.boolean().optional()
			},
			annotations: UPDATE
		},
		safe((args) => handleUpdateShoppingItem(userId, args))
	);

	server.registerTool(
		'delete_shopping_item',
		{
			title: 'Delete Shopping Item',
			description: 'Delete a shopping list item.',
			inputSchema: { id: z.string().uuid() },
			annotations: DESTRUCTIVE
		},
		safe((args) => handleDeleteShoppingItem(userId, args))
	);

	registerPrompts(server);

	// Static resources
	server.registerResource(
		"Today's Diary",
		'diary://today',
		{
			description: 'Food entries logged today',
			mimeType: 'application/json'
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleListEntries(userId))
				}
			]
		})
	);

	server.registerResource(
		"Today's Status",
		'status://today',
		{
			description: "Today's nutrition status with totals and goals",
			mimeType: 'application/json'
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleGetDailyStatus(userId))
				}
			]
		})
	);

	server.registerResource(
		'Goals',
		'goals://current',
		{
			description: 'Current daily nutrition goals',
			mimeType: 'application/json'
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleGetGoals(userId))
				}
			]
		})
	);

	server.registerResource(
		'Favorites',
		'favorites://list',
		{
			description: 'Favorite foods and recipes',
			mimeType: 'application/json'
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleListFavorites(userId))
				}
			]
		})
	);

	server.registerResource(
		'All Recipes',
		'recipes://list',
		{
			description: 'All recipes in the database',
			mimeType: 'application/json'
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleListRecipes(userId))
				}
			]
		})
	);

	server.registerResource(
		'Supplements',
		'supplements://list',
		{
			description: 'All supplements',
			mimeType: 'application/json'
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleListSupplements(userId, {}))
				}
			]
		})
	);

	server.registerResource(
		'Supplement Status',
		'supplements://status',
		{
			description: "Today's supplement checklist",
			mimeType: 'application/json'
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleGetSupplementStatus(userId))
				}
			]
		})
	);

	server.registerResource(
		'Latest Weight',
		'weight://latest',
		{
			description: 'Latest weight entry',
			mimeType: 'application/json'
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleGetWeight(userId, {}))
				}
			]
		})
	);

	server.registerResource(
		'Weekly Stats',
		'stats://weekly',
		{
			description: 'Average daily nutrition over the past 7 days',
			mimeType: 'application/json'
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleGetWeeklyStats(userId))
				}
			]
		})
	);

	server.registerResource(
		'Monthly Stats',
		'stats://monthly',
		{
			description: 'Average daily nutrition over the past 30 days',
			mimeType: 'application/json'
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleGetMonthlyStats(userId))
				}
			]
		})
	);

	server.registerResource(
		'Streaks',
		'streaks://current',
		{
			description: 'Current and longest logging streaks',
			mimeType: 'application/json'
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleGetStreaks(userId))
				}
			]
		})
	);

	// Template resources
	server.registerResource(
		'Diary by Date',
		new ResourceTemplate('diary://{date}', { list: undefined }),
		{
			description: 'Food entries for a specific date (YYYY-MM-DD)',
			mimeType: 'application/json'
		},
		async (uri, { date }) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleListEntries(userId, date as string))
				}
			]
		})
	);

	server.registerResource(
		'Status by Date',
		new ResourceTemplate('status://{date}', { list: undefined }),
		{
			description: 'Nutrition status for a specific date (YYYY-MM-DD)',
			mimeType: 'application/json'
		},
		async (uri, { date }) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleGetDailyStatus(userId, date as string))
				}
			]
		})
	);

	server.registerResource(
		'Food by ID',
		new ResourceTemplate('food://{foodId}', { list: undefined }),
		{
			description: 'Full nutritional details for a specific food',
			mimeType: 'application/json'
		},
		async (uri, { foodId }) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleGetFood(userId, foodId as string))
				}
			]
		})
	);

	server.registerResource(
		'Recipe by ID',
		new ResourceTemplate('recipe://{recipeId}', { list: undefined }),
		{
			description: 'Recipe with full ingredient list and macros',
			mimeType: 'application/json'
		},
		async (uri, { recipeId }) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(await handleGetRecipe(userId, recipeId as string))
				}
			]
		})
	);

	server.registerResource(
		'Weight Trend',
		new ResourceTemplate('weight://{from}/{to}', { list: undefined }),
		{
			description: 'Weight trend over a date range (YYYY-MM-DD)',
			mimeType: 'application/json'
		},
		async (uri, { from, to }) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: 'application/json',
					text: JSON.stringify(
						await handleGetWeight(userId, { from: from as string, to: to as string })
					)
				}
			]
		})
	);

	return server;
}
