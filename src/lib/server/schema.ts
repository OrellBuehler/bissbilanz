import {
	pgTable,
	bigint,
	pgEnum,
	uuid,
	text,
	timestamp,
	real,
	boolean,
	integer,
	date,
	index,
	jsonb,
	primaryKey,
	uniqueIndex,
	unique,
	check,
	numeric,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import type { Recap } from '../recap/types';
import { sql } from 'drizzle-orm';

import { DEFAULT_HIDDEN_MUSCLES } from '../training/preferences';
import type {
	BodySide,
	ExerciseDoc,
	GoalDoc,
	MainGoal,
	MeasurementDoc,
	MeasurementKind,
	PlanDoc,
	SessionDoc
} from '../training/types';

import { servingUnitValues } from '../units';
export type { ServingUnit } from '../units';
export { servingUnitValues } from '../units';
export const servingUnitEnum = pgEnum('serving_unit', servingUnitValues);

import { scheduleTypeValues } from '../supplement-units';
export type { ScheduleType } from '../supplement-units';
export { scheduleTypeValues } from '../supplement-units';
export const scheduleTypeEnum = pgEnum('schedule_type', scheduleTypeValues);

export const foodKindValues = ['food', 'supplement'] as const;
export type FoodKind = (typeof foodKindValues)[number];
export const foodKindEnum = pgEnum('food_kind', foodKindValues);

export const aiTaskStatusValues = ['pending', 'completed', 'dismissed'] as const;
export type AiTaskStatus = (typeof aiTaskStatusValues)[number];
export const aiTaskStatusEnum = pgEnum('ai_task_status', aiTaskStatusValues);

export const labelSourceValues = ['user', 'llm', 'external', 'catalog'] as const;
export type LabelSource = (typeof labelSourceValues)[number];
export const labelSourceEnum = pgEnum('label_source', labelSourceValues);

export const reminderKindValues = ['weight', 'meal', 'sleep'] as const;
export type ReminderKind = (typeof reminderKindValues)[number];
export const reminderKindEnum = pgEnum('reminder_kind', reminderKindValues);

// Who resolves queued AI tasks: the MCP assistant, or the user's own iPhone
// running Foundation Models on-device (or falling back to Private Cloud Compute).
export const aiTaskProcessorValues = ['assistant', 'device'] as const;
export type AiTaskProcessor = (typeof aiTaskProcessorValues)[number];

// What the database, requests and the extensible Kind fields accept. The legacy
// arrays above keep driving the legacy response enums so shipped clients never
// see 'claude' there.
export const aiTaskProcessorKindValues = ['assistant', 'device', 'claude'] as const;
export type AiTaskProcessorKind = (typeof aiTaskProcessorKindValues)[number];

// Which processor actually resolved a given task, recorded for display once it
// is completed or dismissed.
export const aiTaskProcessedByValues = ['assistant', 'on_device', 'private_cloud'] as const;
export type AiTaskProcessedBy = (typeof aiTaskProcessedByValues)[number];
export const aiTaskProcessedByKindValues = [...aiTaskProcessedByValues, 'claude'] as const;
export type AiTaskProcessedByKind = (typeof aiTaskProcessedByKindValues)[number];

export const claudeUsageStatusValues = ['reserved', 'succeeded', 'failed', 'abandoned'] as const;
export type ClaudeUsageStatus = (typeof claudeUsageStatusValues)[number];
export const claudeRunStateValues = [
	'queued',
	'running',
	'retry_wait',
	'blocked',
	'proposed',
	'succeeded',
	'dismissed',
	'superseded'
] as const;
export type ClaudeRunState = (typeof claudeRunStateValues)[number];
export const claudeFailureCodeValues = [
	'not_configured',
	'disabled',
	'no_access',
	'user_budget_exhausted',
	'global_budget_exhausted',
	'claude_error',
	'claude_refused',
	'claude_incomplete',
	'claude_stopped'
] as const;
export type ClaudeFailureCode = (typeof claudeFailureCodeValues)[number];
export const claudeCorrectionStateValues = [
	'queued',
	'running',
	'retry_wait',
	'succeeded',
	'failed'
] as const;
export type ClaudeCorrectionState = (typeof claudeCorrectionStateValues)[number];
export const claudeTaskMessageRoleValues = ['user', 'assistant'] as const;
export type ClaudeTaskMessageRole = (typeof claudeTaskMessageRoleValues)[number];
export const claudeTaskMessageOutcomeValues = ['answered', 'changed', 'failed'] as const;
export type ClaudeTaskMessageOutcome = (typeof claudeTaskMessageOutcomeValues)[number];
export const adminAuditActionValues = [
	'admin.grant',
	'admin.revoke',
	'claude_access.grant',
	'claude_access.revoke',
	'claude_access.update',
	'settings.claude_enabled',
	'settings.claude_models',
	'ai_model.create',
	'ai_model.update',
	'ai_model.delete',
	'account.merge'
] as const;
export type AdminAuditAction = (typeof adminAuditActionValues)[number];
export const foodEnrichmentJobStateValues = [
	'queued',
	'running',
	'completed',
	'cancelled',
	'failed'
] as const;
export type FoodEnrichmentJobState = (typeof foodEnrichmentJobStateValues)[number];
export const chatMessageRoleValues = ['user', 'assistant'] as const;
export type ChatMessageRole = (typeof chatMessageRoleValues)[number];
export const chatMessageStatusValues = [
	'in_progress',
	'completed',
	'failed',
	'cancelled',
	'interrupted'
] as const;
export type ChatMessageStatus = (typeof chatMessageStatusValues)[number];
export const chatRunStatusValues = [
	'queued',
	'running',
	'awaiting_confirmation',
	'completed',
	'failed',
	'cancelled',
	'interrupted'
] as const;
export type ChatRunStatus = (typeof chatRunStatusValues)[number];
export const chatActiveRunStatusValues = ['queued', 'running', 'awaiting_confirmation'] as const;
export const chatToolKindValues = ['read', 'write', 'confirm'] as const;
export type ChatToolKind = (typeof chatToolKindValues)[number];
export const chatActionStatusValues = [
	'pending',
	'approved',
	'rejected',
	'expired',
	'cancelled'
] as const;
export type ChatActionStatus = (typeof chatActionStatusValues)[number];
export const chatToolExecutionValues = ['started', 'succeeded', 'failed', 'unknown'] as const;
export type ChatToolExecution = (typeof chatToolExecutionValues)[number];

const sqlInList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

// Users (identified via one or more linked identities: OIDC providers and 'local')
export const users = pgTable('users', {
	id: uuid('id').primaryKey().defaultRandom(),
	infomaniakSub: text('infomaniak_sub').unique(),
	email: text('email'),
	name: text('name'),
	avatarUrl: text('avatar_url'),
	locale: text('locale').default('en'),
	// Only changed by the `admin:*` CLI; no API can change it.
	isAdmin: boolean('is_admin').notNull().default(false),
	createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
});

// Ownership is recorded when bytes are uploaded, never inferred from editable URLs.
export const uploads = pgTable(
	'uploads',
	{
		filename: text('filename').primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		// Stored bytes, for the per-user upload quota. Rows from before the column
		// existed read 0, so the quota only counts what was written since.
		sizeBytes: integer('size_bytes').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [index('uploads_user_id_idx').on(table.userId)]
);

// Linked sign-in identities (one user can have several). For a local account the
// provider is 'local' and the subject the lowercase username.
export const identities = pgTable(
	'identities',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		provider: text('provider').notNull(),
		subject: text('subject').notNull(),
		email: text('email'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		unique('uq_identities_provider_subject').on(table.provider, table.subject),
		index('idx_identities_user_id').on(table.userId)
	]
);

// Sessions
export const sessions = pgTable(
	'sessions',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		refreshToken: text('refresh_token'),
		// SHA-256 of the cookie token. Null on sessions created before hashing, whose
		// id is still the cookie value; those are upgraded on first use.
		tokenHash: text('token_hash'),
		// When this session last proved who is using it: at sign-in, or by a password,
		// code or passkey later. Changing how the account signs in needs a recent one.
		confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		uniqueIndex('idx_sessions_token_hash').on(table.tokenHash),
		index('idx_sessions_user_id').on(table.userId),
		index('idx_sessions_expires_at').on(table.expiresAt)
	]
);

// Password of a local account (its username is the 'local' identity).
export const localCredentials = pgTable('local_credentials', {
	userId: uuid('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	passwordHash: text('password_hash').notNull(),
	passwordChangedAt: timestamp('password_changed_at', { withTimezone: true })
		.notNull()
		.defaultNow(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

// Authenticator app (TOTP). Two-factor sign-in is on once confirmedAt is set.
export const totpCredentials = pgTable('totp_credentials', {
	userId: uuid('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	// Encrypted with SESSION_SECRET.
	secret: text('secret').notNull(),
	confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
	// Time step of the last accepted code, so a code works once.
	lastUsedStep: bigint('last_used_step', { mode: 'number' }),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const recoveryCodes = pgTable(
	'recovery_codes',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		codeHash: text('code_hash').notNull(),
		usedAt: timestamp('used_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [uniqueIndex('idx_recovery_codes_user_code').on(table.userId, table.codeHash)]
);

// WebAuthn credentials. credentialId and publicKey are base64url.
export const passkeys = pgTable(
	'passkeys',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		credentialId: text('credential_id').notNull(),
		publicKey: text('public_key').notNull(),
		counter: bigint('counter', { mode: 'number' }).notNull().default(0),
		transports: text('transports').array(),
		backedUp: boolean('backed_up').notNull().default(false),
		name: text('name').notNull(),
		lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		uniqueIndex('idx_passkeys_credential_id').on(table.credentialId),
		index('idx_passkeys_user_id').on(table.userId)
	]
);

// Foods (user-created database)
export const foods = pgTable(
	'foods',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		brand: text('brand'),
		kind: foodKindEnum('kind').notNull().default('food'),
		servingSize: real('serving_size').notNull(),
		servingUnit: servingUnitEnum('serving_unit').notNull(),
		calories: real('calories').notNull(),
		protein: real('protein').notNull(),
		carbs: real('carbs').notNull(),
		fat: real('fat').notNull(),
		fiber: real('fiber').notNull(),
		// Advanced nutrients — fat breakdown
		saturatedFat: real('saturated_fat'),
		monounsaturatedFat: real('monounsaturated_fat'),
		polyunsaturatedFat: real('polyunsaturated_fat'),
		transFat: real('trans_fat'),
		cholesterol: real('cholesterol'),
		omega3: real('omega3'),
		omega6: real('omega6'),
		// Sugar & carb details
		sugar: real('sugar'),
		addedSugars: real('added_sugars'),
		sugarAlcohols: real('sugar_alcohols'),
		starch: real('starch'),
		// Minerals
		sodium: real('sodium'),
		potassium: real('potassium'),
		calcium: real('calcium'),
		iron: real('iron'),
		magnesium: real('magnesium'),
		phosphorus: real('phosphorus'),
		zinc: real('zinc'),
		copper: real('copper'),
		manganese: real('manganese'),
		selenium: real('selenium'),
		iodine: real('iodine'),
		fluoride: real('fluoride'),
		chromium: real('chromium'),
		molybdenum: real('molybdenum'),
		chloride: real('chloride'),
		// Vitamins
		vitaminA: real('vitamin_a'),
		vitaminC: real('vitamin_c'),
		vitaminD: real('vitamin_d'),
		vitaminE: real('vitamin_e'),
		vitaminK: real('vitamin_k'),
		vitaminB1: real('vitamin_b1'),
		vitaminB2: real('vitamin_b2'),
		vitaminB3: real('vitamin_b3'),
		vitaminB5: real('vitamin_b5'),
		vitaminB6: real('vitamin_b6'),
		vitaminB7: real('vitamin_b7'),
		vitaminB9: real('vitamin_b9'),
		vitaminB12: real('vitamin_b12'),
		// Other
		caffeine: real('caffeine'),
		alcohol: real('alcohol'),
		water: real('water'),
		salt: real('salt'),
		barcode: text('barcode'),
		isFavorite: boolean('is_favorite').notNull().default(false),
		// The user's own verdict: 1 to 5 stars, null while unrated.
		rating: integer('rating'),
		ratingNote: text('rating_note'),
		// Open Food Facts quality data
		nutriScore: text('nutri_score'),
		novaGroup: integer('nova_group'),
		additives: text('additives').array(),
		ingredientsText: text('ingredients_text'),
		imageUrl: text('image_url'),
		offCheckedAt: timestamp('off_checked_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
		// Set by the foods_server_modified_at trigger on every insert and update.
		// `updated_at` is the client's last-write-wins stamp, so a late-synced
		// offline edit can carry an old one; delta sync must key on this instead.
		serverModifiedAt: timestamp('server_modified_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		index('idx_foods_user_id').on(table.userId),
		index('idx_foods_user_server_modified').on(table.userId, table.serverModifiedAt, table.id),
		uniqueIndex('idx_foods_barcode')
			.on(table.userId, table.barcode)
			.where(sql`barcode IS NOT NULL`),
		index('idx_foods_user_name').on(table.userId, table.name),
		index('idx_foods_user_kind').on(table.userId, table.kind),
		check('foods_serving_positive', sql`${table.servingSize} > 0`),
		check(
			'foods_nutrition_nonnegative',
			sql`${table.calories} >= 0 AND ${table.protein} >= 0 AND ${table.carbs} >= 0 AND ${table.fat} >= 0 AND ${table.fiber} >= 0`
		),
		check(
			'foods_fat_breakdown_nonneg',
			sql`(${table.saturatedFat} IS NULL OR ${table.saturatedFat} >= 0) AND (${table.monounsaturatedFat} IS NULL OR ${table.monounsaturatedFat} >= 0) AND (${table.polyunsaturatedFat} IS NULL OR ${table.polyunsaturatedFat} >= 0) AND (${table.transFat} IS NULL OR ${table.transFat} >= 0) AND (${table.cholesterol} IS NULL OR ${table.cholesterol} >= 0) AND (${table.omega3} IS NULL OR ${table.omega3} >= 0) AND (${table.omega6} IS NULL OR ${table.omega6} >= 0)`
		),
		check(
			'foods_sugar_carb_nonneg',
			sql`(${table.sugar} IS NULL OR ${table.sugar} >= 0) AND (${table.addedSugars} IS NULL OR ${table.addedSugars} >= 0) AND (${table.sugarAlcohols} IS NULL OR ${table.sugarAlcohols} >= 0) AND (${table.starch} IS NULL OR ${table.starch} >= 0)`
		),
		check(
			'foods_minerals_nonneg',
			sql`(${table.sodium} IS NULL OR ${table.sodium} >= 0) AND (${table.potassium} IS NULL OR ${table.potassium} >= 0) AND (${table.calcium} IS NULL OR ${table.calcium} >= 0) AND (${table.iron} IS NULL OR ${table.iron} >= 0) AND (${table.magnesium} IS NULL OR ${table.magnesium} >= 0) AND (${table.phosphorus} IS NULL OR ${table.phosphorus} >= 0) AND (${table.zinc} IS NULL OR ${table.zinc} >= 0) AND (${table.copper} IS NULL OR ${table.copper} >= 0) AND (${table.manganese} IS NULL OR ${table.manganese} >= 0) AND (${table.selenium} IS NULL OR ${table.selenium} >= 0) AND (${table.iodine} IS NULL OR ${table.iodine} >= 0) AND (${table.fluoride} IS NULL OR ${table.fluoride} >= 0) AND (${table.chromium} IS NULL OR ${table.chromium} >= 0) AND (${table.molybdenum} IS NULL OR ${table.molybdenum} >= 0) AND (${table.chloride} IS NULL OR ${table.chloride} >= 0)`
		),
		check(
			'foods_vitamins_nonneg',
			sql`(${table.vitaminA} IS NULL OR ${table.vitaminA} >= 0) AND (${table.vitaminC} IS NULL OR ${table.vitaminC} >= 0) AND (${table.vitaminD} IS NULL OR ${table.vitaminD} >= 0) AND (${table.vitaminE} IS NULL OR ${table.vitaminE} >= 0) AND (${table.vitaminK} IS NULL OR ${table.vitaminK} >= 0) AND (${table.vitaminB1} IS NULL OR ${table.vitaminB1} >= 0) AND (${table.vitaminB2} IS NULL OR ${table.vitaminB2} >= 0) AND (${table.vitaminB3} IS NULL OR ${table.vitaminB3} >= 0) AND (${table.vitaminB5} IS NULL OR ${table.vitaminB5} >= 0) AND (${table.vitaminB6} IS NULL OR ${table.vitaminB6} >= 0) AND (${table.vitaminB7} IS NULL OR ${table.vitaminB7} >= 0) AND (${table.vitaminB9} IS NULL OR ${table.vitaminB9} >= 0) AND (${table.vitaminB12} IS NULL OR ${table.vitaminB12} >= 0)`
		),
		check(
			'foods_other_nutrients_nonneg',
			sql`(${table.caffeine} IS NULL OR ${table.caffeine} >= 0) AND (${table.alcohol} IS NULL OR ${table.alcohol} >= 0) AND (${table.water} IS NULL OR ${table.water} >= 0) AND (${table.salt} IS NULL OR ${table.salt} >= 0)`
		),
		check(
			'foods_nutri_score_valid',
			sql`${table.nutriScore} IS NULL OR ${table.nutriScore} IN ('a', 'b', 'c', 'd', 'e')`
		),
		check('foods_rating_range', sql`${table.rating} IS NULL OR ${table.rating} BETWEEN 1 AND 5`),
		check(
			'foods_nova_group_valid',
			sql`${table.novaGroup} IS NULL OR (${table.novaGroup} >= 1 AND ${table.novaGroup} <= 4)`
		)
	]
);

// Food Labels — general en_US nouns describing what a food physically is, as a
// camera would see it ("banana", "bottle", "sandwich"). Kept apart from
// `foods.name`, which is user-authored and locale-dependent: a German user's
// "Banane" must still carry the label "banana".
//
// LABELS ARE ALWAYS en_US, whatever the user's locale. Apple's Visual
// Intelligence hands an app general en_US nouns and nothing else, so a localized
// label can never match — and localizing this column later would silently break
// every match rather than fail loudly.
//
// One row per (food, label) rather than a text[] on `foods` so several labellers
// (the user, an LLM, an external classifier) can coexist and a re-run can be
// scoped to its own source. See src/lib/server/labels.ts for the write rules.
export const foodLabels = pgTable(
	'food_labels',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		foodId: uuid('food_id')
			.notNull()
			.references(() => foods.id, { onDelete: 'cascade' }),
		// Denormalized as elsewhere in this schema, so "which of my foods are
		// labelled banana" is one index scan on (user_id, label) with no join.
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		label: text('label').notNull(),
		source: labelSourceEnum('source').notNull(),
		confidence: real('confidence'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		// Makes every write idempotent: a labeller re-run cannot duplicate.
		uniqueIndex('idx_food_labels_food_label').on(table.foodId, table.label),
		index('idx_food_labels_user_label').on(table.userId, table.label),
		index('idx_food_labels_food_id').on(table.foodId),
		check(
			'food_labels_confidence_range',
			sql`${table.confidence} IS NULL OR (${table.confidence} >= 0 AND ${table.confidence} <= 1)`
		)
	]
);

// Food Entries (daily log)
export const foodEntries = pgTable(
	'food_entries',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		foodId: uuid('food_id').references(() => foods.id, { onDelete: 'restrict' }),
		recipeId: uuid('recipe_id').references(() => recipes.id, { onDelete: 'restrict' }),
		supplementId: uuid('supplement_id').references(() => supplements.id, { onDelete: 'set null' }),
		plannedMealId: uuid('planned_meal_id').references((): AnyPgColumn => plannedMeals.id, {
			onDelete: 'set null'
		}),
		date: date('date').notNull(),
		mealType: text('meal_type').notNull(),
		servings: real('servings').notNull(),
		notes: text('notes'),
		quickName: text('quick_name'),
		quickCalories: real('quick_calories'),
		quickProtein: real('quick_protein'),
		quickCarbs: real('quick_carbs'),
		quickFat: real('quick_fat'),
		quickFiber: real('quick_fiber'),
		quickNutrients: jsonb('quick_nutrients').$type<Record<string, number>>(),
		eatenAt: timestamp('eaten_at', { withTimezone: true }).notNull().defaultNow(),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_food_entries_user_date').on(table.userId, table.date),
		index('idx_food_entries_food_id').on(table.foodId),
		index('idx_food_entries_recipe_id').on(table.recipeId),
		index('idx_food_entries_supplement_id').on(table.supplementId),
		index('idx_food_entries_user_supplement_date').on(table.userId, table.supplementId, table.date),
		// One log per (supplement, day, ingredient) — prevents concurrent double-taps
		// from producing duplicate ingredient sets. Partial: only applies to
		// supplement-tagged entries so regular food logs aren't constrained.
		uniqueIndex('idx_food_entries_supplement_day_food_unique')
			.on(table.userId, table.supplementId, table.date, table.foodId)
			.where(sql`supplement_id IS NOT NULL`),
		// A planned meal is eaten once: two devices logging it offline end up with one entry.
		uniqueIndex('idx_food_entries_planned_meal_unique')
			.on(table.plannedMealId)
			.where(sql`planned_meal_id IS NOT NULL`),
		index('idx_food_entries_created_at').on(table.createdAt),
		check('food_entries_servings_positive', sql`${table.servings} > 0`),
		check(
			'food_entries_has_source',
			sql`${table.foodId} IS NOT NULL OR ${table.recipeId} IS NOT NULL OR ${table.quickCalories} IS NOT NULL`
		),
		check(
			'food_entries_meal_type_length',
			sql`length(${table.mealType}) > 0 AND length(${table.mealType}) <= 50`
		)
	]
);

// Meal plan: what the user means to eat. It counts only once it is logged, and the
// diary entry then carries `planned_meal_id`, so deleting the entry reopens it.
export const plannedMeals = pgTable(
	'planned_meals',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		date: date('date').notNull(),
		mealType: text('meal_type').notNull(),
		foodId: uuid('food_id').references(() => foods.id, { onDelete: 'cascade' }),
		recipeId: uuid('recipe_id').references(() => recipes.id, { onDelete: 'cascade' }),
		servings: real('servings').notNull().default(1),
		// How many people eat it; only cooking and shopping multiply by it.
		people: integer('people').notNull().default(1),
		// Servings cooked in one go when that is more than what this meal eats.
		cookedServings: real('cooked_servings'),
		leftoverOfId: uuid('leftover_of_id').references((): AnyPgColumn => plannedMeals.id, {
			onDelete: 'set null'
		}),
		quickName: text('quick_name'),
		quickCalories: real('quick_calories'),
		quickProtein: real('quick_protein'),
		quickCarbs: real('quick_carbs'),
		quickFat: real('quick_fat'),
		quickFiber: real('quick_fiber'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		index('idx_planned_meals_user_date').on(table.userId, table.date),
		index('idx_planned_meals_food_id').on(table.foodId),
		index('idx_planned_meals_recipe_id').on(table.recipeId),
		index('idx_planned_meals_leftover_of_id').on(table.leftoverOfId),
		check('planned_meals_servings_positive', sql`${table.servings} > 0`),
		check('planned_meals_people_range', sql`${table.people} BETWEEN 1 AND 50`),
		check(
			'planned_meals_cooked_positive',
			sql`${table.cookedServings} IS NULL OR ${table.cookedServings} > 0`
		),
		check(
			'planned_meals_has_source',
			sql`${table.foodId} IS NOT NULL OR ${table.recipeId} IS NOT NULL OR ${table.quickName} IS NOT NULL`
		),
		check(
			'planned_meals_meal_type_length',
			sql`length(${table.mealType}) > 0 AND length(${table.mealType}) <= 50`
		)
	]
);

export type ShoppingUse = {
	date: string;
	mealType: string;
	name: string | null;
	amount: number | null;
	count: number | null;
};

export const shoppingItems = pgTable(
	'shopping_items',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		// The normalized name of the food it stands for; what `shopping_prefs` remember goes by it.
		key: text('key').notNull(),
		// Grams or millilitres in all; `count` is the number of servings or pieces.
		amount: real('amount'),
		unit: text('unit'),
		count: real('count'),
		category: text('category').notNull(),
		fromPlan: boolean('from_plan').notNull().default(false),
		// The planned meals it is for, empty for what the user added.
		uses: jsonb('uses').$type<ShoppingUse[]>().notNull().default([]),
		checked: boolean('checked').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		index('idx_shopping_items_user_id').on(table.userId),
		check('shopping_items_name_length', sql`length(${table.name}) BETWEEN 1 AND 200`),
		check('shopping_items_unit_valid', sql`${table.unit} IS NULL OR ${table.unit} IN ('g', 'ml')`)
	]
);

// What the user taught the shopping list, by food name (`name:olivenöl`) or brand
// (`brand:every`): another name, another department, "I still have that".
export const shoppingPrefs = pgTable(
	'shopping_prefs',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		key: text('key').notNull(),
		name: text('name'),
		category: text('category'),
		pantry: boolean('pantry'),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [primaryKey({ columns: [table.userId, table.key] })]
);

// User Goals
export const userGoals = pgTable(
	'user_goals',
	{
		userId: uuid('user_id')
			.primaryKey()
			.references(() => users.id, { onDelete: 'cascade' }),
		calorieGoal: real('calorie_goal').notNull(),
		proteinGoal: real('protein_goal').notNull(),
		carbGoal: real('carb_goal').notNull(),
		fatGoal: real('fat_goal').notNull(),
		fiberGoal: real('fiber_goal').notNull(),
		// Advanced nutrient goals (optional)
		sodiumGoal: real('sodium_goal'),
		sugarGoal: real('sugar_goal'),
		// Body weight target (optional)
		targetWeightKg: real('target_weight'),
		targetDate: date('target_date'),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		check(
			'user_goals_positive',
			sql`${table.calorieGoal} > 0 AND ${table.proteinGoal} >= 0 AND ${table.carbGoal} >= 0 AND ${table.fatGoal} >= 0 AND ${table.fiberGoal} >= 0`
		),
		check(
			'user_goals_optional_nonnegative',
			sql`(${table.sodiumGoal} IS NULL OR ${table.sodiumGoal} >= 0) AND (${table.sugarGoal} IS NULL OR ${table.sugarGoal} >= 0)`
		),
		check(
			'user_goals_target_weight_range',
			sql`${table.targetWeightKg} IS NULL OR (${table.targetWeightKg} > 0 AND ${table.targetWeightKg} <= 500)`
		)
	]
);

// User Preferences
export const userPreferences = pgTable(
	'user_preferences',
	{
		userId: uuid('user_id')
			.primaryKey()
			.references(() => users.id, { onDelete: 'cascade' }),
		showChartWidget: boolean('show_chart_widget').notNull().default(true),
		showFavoritesWidget: boolean('show_favorites_widget').notNull().default(true),
		showSupplementsWidget: boolean('show_supplements_widget').notNull().default(true),
		showWeightWidget: boolean('show_weight_widget').notNull().default(true),
		showMealBreakdownWidget: boolean('show_meal_breakdown_widget').notNull().default(true),
		showTopFoodsWidget: boolean('show_top_foods_widget').notNull().default(true),
		showSleepWidget: boolean('show_sleep_widget').notNull().default(true),
		showFastingWidget: boolean('show_fasting_widget').notNull().default(true),
		showDayPropertiesWidget: boolean('show_day_properties_widget').notNull().default(true),
		showWaterWidget: boolean('show_water_widget').notNull().default(true),
		showActivityWidget: boolean('show_activity_widget').notNull().default(true),
		showNotesWidget: boolean('show_notes_widget').notNull().default(true),
		showRecipeSuggestionsWidget: boolean('show_recipe_suggestions_widget').notNull().default(true),
		// "How was it?" under the headline of Today; it has no place in widget_order.
		showRatingPromptWidget: boolean('show_rating_prompt_widget').notNull().default(true),
		widgetOrder: text('widget_order')
			.array()
			.notNull()
			.default(sql`ARRAY['chart', 'favorites', 'supplements', 'weight', 'daylog']::text[]`),
		startPage: text('start_page').notNull().default('dashboard'),
		favoriteTapAction: text('favorite_tap_action').notNull().default('instant'),
		favoriteMealAssignmentMode: text('favorite_meal_assignment_mode')
			.notNull()
			.default('time_based'),
		visibleNutrients: text('visible_nutrients')
			.array()
			.notNull()
			.default(sql`ARRAY['sodium', 'sugar', 'saturatedFat', 'cholesterol']::text[]`),
		pinnedInsights: text('pinned_insights')
			.array()
			.notNull()
			.default(sql`ARRAY[]::text[]`),
		mealOrder: text('meal_order')
			.array()
			.notNull()
			.default(sql`ARRAY['Breakfast', 'Lunch', 'Dinner', 'Snacks']::text[]`),
		caloricLagDaysOverride: integer('caloric_lag_days_override'),
		// 'male' | 'female' | null. Drives sex-specific dietary reference intakes
		// (EAR/RDA/AI) in the nutrient-adequacy insights; unset shows both.
		biologicalSex: text('biological_sex'),
		correlationWindowDays: integer('correlation_window_days').notNull().default(30),
		waterGoalMl: integer('water_goal_ml').notNull().default(2000),
		timeZone: text('time_zone').notNull().default('UTC'),
		// When enabled, the day's activityCalories (day_properties) raises that
		// day's macro goals — see $lib/utils/activity-goals.ts for the formula.
		activityGoalAdjustment: boolean('activity_goal_adjustment').notNull().default(false),
		// Percentage of activityCalories credited back to the goal (0-100).
		activityCreditPercent: integer('activity_credit_percent').notNull().default(50),
		// Who resolves queued AI tasks — the MCP assistant or the user's iPhone.
		aiTaskProcessor: text('ai_task_processor').notNull().default('assistant'),
		// When the device processor is picked, whether it logs estimates straight
		// away or leaves them for the user to review first.
		aiTaskAutoLog: boolean('ai_task_auto_log').notNull().default(false),
		// What the server-side assistant (AI tasks and chat) may do; each one
		// shapes its system prompt or tool list. See claude/assistant-options.ts.
		aiResearchNutrients: boolean('ai_research_nutrients').notNull().default(true),
		aiWebResearch: boolean('ai_web_research').notNull().default(true),
		aiRealServings: boolean('ai_real_servings').notNull().default(true),
		aiTaskCreateFoods: boolean('ai_task_create_foods').notNull().default(true),
		// What the assistant chat may do without a confirmation card. See
		// claude/chat/approvals.ts; everything asks by default.
		chatAutoApproveAll: boolean('chat_auto_approve_all').notNull().default(false),
		chatAutoApproveDiaryDeletes: boolean('chat_auto_approve_diary_deletes')
			.notNull()
			.default(false),
		chatAutoApproveLibraryDeletes: boolean('chat_auto_approve_library_deletes')
			.notNull()
			.default(false),
		chatAutoApproveLibraryChanges: boolean('chat_auto_approve_library_changes')
			.notNull()
			.default(false),
		chatAutoApproveBulkChanges: boolean('chat_auto_approve_bulk_changes').notNull().default(false),
		chatAutoApprovePreferences: boolean('chat_auto_approve_preferences').notNull().default(false),
		// The big number on Today: 'remaining' | 'eaten' | 'budget' ($lib/utils/today-hero).
		todayHeroFigure: text('today_hero_figure').notNull().default('remaining'),
		// Micronutrient reference values: 'us' | 'ch' | 'custom' ($lib/analytics/nutrient-reference-sets).
		nutrientReferenceSet: text('nutrient_reference_set').notNull().default('us'),
		customNutrientReferences: jsonb('custom_nutrient_references').$type<Record<string, number>>(),
		// The workout module ($lib/training/preferences).
		trainingEnabled: boolean('training_enabled').notNull().default(false),
		showTrainingWidget: boolean('show_training_widget').notNull().default(false),
		effortPrompt: text('effort_prompt').notNull().default('last'),
		effortScale: text('effort_scale').notNull().default('left'),
		hiddenMuscles: text('hidden_muscles')
			.array()
			.notNull()
			.default(sql`ARRAY[${sqlInList(DEFAULT_HIDDEN_MUSCLES)}]::text[]`),
		trainingNotes: text('training_notes')
			.array()
			.notNull()
			.default(sql`ARRAY['low_food']::text[]`),
		maxHeartRate: integer('max_heart_rate'),
		maxHeartRateSource: text('max_heart_rate_source'),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		check(
			'user_preferences_activity_credit_percent_range',
			sql`${table.activityCreditPercent} >= 0 AND ${table.activityCreditPercent} <= 100`
		),
		check(
			'user_preferences_ai_task_processor_valid',
			sql`${table.aiTaskProcessor} IN (${sqlInList(aiTaskProcessorKindValues)})`
		),
		check(
			'user_preferences_max_heart_rate_range',
			sql`${table.maxHeartRate} >= 60 AND ${table.maxHeartRate} <= 250`
		)
	]
);

// Recipes
export const recipes = pgTable(
	'recipes',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		totalServings: real('total_servings').notNull(),
		isFavorite: boolean('is_favorite').notNull().default(false),
		rating: integer('rating'),
		ratingNote: text('rating_note'),
		imageUrl: text('image_url'),
		// Grams of the finished dish, so an entry can be logged by weight
		// instead of by serving count (servings = grams / (cookedWeight / totalServings)).
		cookedWeight: real('cooked_weight'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_recipes_user_id').on(table.userId),
		index('idx_recipes_created_at').on(table.createdAt),
		check('recipes_servings_positive', sql`${table.totalServings} > 0`),
		check('recipes_rating_range', sql`${table.rating} IS NULL OR ${table.rating} BETWEEN 1 AND 5`),
		check(
			'recipes_cooked_weight_positive',
			sql`${table.cookedWeight} IS NULL OR ${table.cookedWeight} > 0`
		)
	]
);

// Recipe labels mirror food_labels exactly (same sources, same write rules,
// same shared label vocabulary) so one labeller can cover foods and recipes.
export const recipeLabels = pgTable(
	'recipe_labels',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		recipeId: uuid('recipe_id')
			.notNull()
			.references(() => recipes.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		label: text('label').notNull(),
		source: labelSourceEnum('source').notNull(),
		confidence: real('confidence'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		uniqueIndex('idx_recipe_labels_recipe_label').on(table.recipeId, table.label),
		index('idx_recipe_labels_user_label').on(table.userId, table.label),
		index('idx_recipe_labels_recipe_id').on(table.recipeId),
		check(
			'recipe_labels_confidence_range',
			sql`${table.confidence} IS NULL OR (${table.confidence} >= 0 AND ${table.confidence} <= 1)`
		)
	]
);

// Recipe Ingredients
export const recipeIngredients = pgTable(
	'recipe_ingredients',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		recipeId: uuid('recipe_id')
			.notNull()
			.references(() => recipes.id, { onDelete: 'cascade' }),
		foodId: uuid('food_id')
			.notNull()
			.references(() => foods.id, { onDelete: 'cascade' }),
		quantity: real('quantity').notNull(),
		servingUnit: servingUnitEnum('serving_unit').notNull(),
		sortOrder: integer('sort_order').notNull()
	},
	(table) => [
		index('idx_recipe_ingredients_recipe_id').on(table.recipeId),
		index('idx_recipe_ingredients_food_id').on(table.foodId),
		check('recipe_ingredients_quantity_positive', sql`${table.quantity} > 0`)
	]
);

// Recipe Steps (optional cooking instructions, ordered)
export const recipeSteps = pgTable(
	'recipe_steps',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		recipeId: uuid('recipe_id')
			.notNull()
			.references(() => recipes.id, { onDelete: 'cascade' }),
		sortOrder: integer('sort_order').notNull(),
		text: text('text').notNull(),
		imageUrl: text('image_url'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [index('idx_recipe_steps_recipe_id').on(table.recipeId)]
);

// Custom Meal Types
export const customMealTypes = pgTable(
	'custom_meal_types',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		sortOrder: integer('sort_order').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow()
	},
	(table) => [index('idx_custom_meal_types_user_id').on(table.userId)]
);

// Favorites meal auto-assignment timeframes (used for quick logging)
export const favoriteMealTimeframes = pgTable(
	'favorite_meal_timeframes',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		mealType: text('meal_type').notNull(),
		customMealTypeId: uuid('custom_meal_type_id').references(() => customMealTypes.id, {
			onDelete: 'restrict'
		}),
		startMinute: integer('start_minute').notNull(),
		endMinute: integer('end_minute').notNull(),
		sortOrder: integer('sort_order').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_favorite_meal_timeframes_user_id').on(table.userId),
		index('idx_favorite_meal_timeframes_custom_meal_type_id').on(table.customMealTypeId),
		check(
			'favorite_meal_timeframes_minute_bounds',
			sql`${table.startMinute} >= 0 AND ${table.startMinute} <= 1439 AND ${table.endMinute} >= 1 AND ${table.endMinute} <= 1439`
		),
		check('favorite_meal_timeframes_valid_range', sql`${table.startMinute} < ${table.endMinute}`)
	]
);

// Supplements — scheduling/reminder container; nutrients live on backing foods per ingredient
export const supplements = pgTable(
	'supplements',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		scheduleType: scheduleTypeEnum('schedule_type').notNull(),
		scheduleDays: integer('schedule_days').array(),
		scheduleStartDate: date('schedule_start_date'),
		// Recurrence rule (a subset of iCalendar RRULE, see `$lib/utils/supplement-schedule`)
		// anchored at scheduleStartDate. NULL means "derive it from scheduleType and
		// scheduleDays"; those two keep carrying the nearest legacy approximation for
		// app builds that do not know the rule.
		scheduleRule: text('schedule_rule'),
		isActive: boolean('is_active').notNull().default(true),
		sortOrder: integer('sort_order').notNull().default(0),
		timeOfDay: text('time_of_day'),
		// Optional local wall-clock reminder times as 'HH:MM' (24h). Timezone-naive on
		// purpose: 08:00 means 08:00 wherever the device currently is. The mobile apps
		// schedule local notifications from these; the server dispatcher resolves them
		// against the user's stored timezone and sends a Web Push for the PWA.
		reminderTimes: text('reminder_times').array(),
		// Dedupe marker for the push reminder dispatcher — the minute a reminder was
		// last sent for this supplement. Claimed atomically so a restart or an
		// overlapping tick can never send twice within the same minute.
		lastRemindedAt: timestamp('last_reminded_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_supplements_user_id').on(table.userId),
		index('idx_supplements_user_active').on(table.userId, table.isActive),
		check(
			'supplements_schedule_days_required',
			sql`${table.scheduleType} NOT IN ('weekly', 'specific_days') OR (${table.scheduleDays} IS NOT NULL AND array_length(${table.scheduleDays}, 1) > 0)`
		),
		// Cardinality only — Postgres CHECK can't run a per-element regex without a
		// helper function, so 'HH:MM' format is enforced in Zod.
		check(
			'supplements_reminder_times_max',
			sql`${table.reminderTimes} IS NULL OR array_length(${table.reminderTimes}, 1) <= 6`
		)
	]
);

// Supplement Ingredients — each ingredient is backed by a food (kind='supplement') carrying its nutrients
export const supplementIngredients = pgTable(
	'supplement_ingredients',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		supplementId: uuid('supplement_id')
			.notNull()
			.references(() => supplements.id, { onDelete: 'cascade' }),
		foodId: uuid('food_id')
			.notNull()
			.references(() => foods.id, { onDelete: 'restrict' }),
		servings: real('servings').notNull().default(1),
		sortOrder: integer('sort_order').notNull().default(0)
	},
	(table) => [
		index('idx_supplement_ingredients_supplement_id').on(table.supplementId),
		index('idx_supplement_ingredients_food_id').on(table.foodId),
		check('supplement_ingredients_servings_positive', sql`${table.servings} > 0`)
	]
);

// Reminders — general logging reminders (weight / meal / sleep), synced across
// devices. Distinct from supplements.reminderTimes, which is a supplement's own
// schedule; these fire independently and are skipped when the thing they remind
// about is already logged for the local day.
export const reminders = pgTable(
	'reminders',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		kind: reminderKindEnum('kind').notNull(),
		// Required (and only meaningful) when kind='meal'. Plain text, not a foreign
		// key — same as food_entries.mealType, so a deleted custom meal type doesn't
		// invalidate the reminder.
		mealType: text('meal_type'),
		// Local wall-clock 'HH:MM' (24h) the reminder fires at. Timezone-naive on
		// purpose, same convention as supplements.reminderTimes.
		time: text('time').notNull(),
		// Days of week the reminder is active, Sun=0..Sat=6. Same numbering as
		// supplements.scheduleDays.
		weekdays: integer('weekdays').array().notNull(),
		enabled: boolean('enabled').notNull().default(true),
		// Dedupe marker for the web-push dispatcher, claimed atomically like
		// supplements.lastRemindedAt.
		lastRemindedAt: timestamp('last_reminded_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_reminders_user_id').on(table.userId),
		check(
			'reminders_meal_type_required',
			sql`(${table.kind} = 'meal' AND ${table.mealType} IS NOT NULL) OR (${table.kind} != 'meal' AND ${table.mealType} IS NULL)`
		),
		check('reminders_time_format', sql`${table.time} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`),
		check('reminders_weekdays_not_empty', sql`array_length(${table.weekdays}, 1) > 0`)
	]
);

// Day Properties (fasting day, etc.)
export const dayProperties = pgTable(
	'day_properties',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		date: date('date').notNull(),
		isFastingDay: boolean('is_fasting_day').notNull().default(false),
		notes: text('notes'),
		waterMl: integer('water_ml'),
		activityCalories: integer('activity_calories'),
		// Where activityCalories came from: 'manual' | 'apple_health' | 'health_connect'.
		// Null means manual/legacy (rows written before this column existed).
		activityCaloriesSource: text('activity_calories_source'),
		activityNote: text('activity_note'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [primaryKey({ columns: [table.userId, table.date] })]
);

// Fasting Sessions — completed timed fasts synced up from the mobile apps.
// The running fast stays device-local; only finished ones reach the server.
export const fastingSessions = pgTable(
	'fasting_sessions',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
		endedAt: timestamp('ended_at', { withTimezone: true }).notNull(),
		targetHours: integer('target_hours').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_fasting_sessions_user_started').on(table.userId, table.startedAt),
		check('fasting_sessions_range_valid', sql`${table.endedAt} > ${table.startedAt}`),
		check(
			'fasting_sessions_target_valid',
			sql`${table.targetHours} >= 1 AND ${table.targetHours} <= 168`
		)
	]
);

// Workouts: five tables of one shape. The id comes from the client and is unique per
// user, so an upload never collides with another account; ids that point at other rows
// are not foreign keys, because offline phones send rows in any order.
const trainingColumns = () => ({
	userId: uuid('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	id: uuid('id').notNull(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const trainingSessions = pgTable(
	'training_sessions',
	{
		...trainingColumns(),
		date: date('date').notNull(),
		startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
		// Null while the workout runs; every total ignores such a row.
		endedAt: timestamp('ended_at', { withTimezone: true }),
		planId: uuid('plan_id'),
		netKcal: integer('net_kcal'),
		doc: jsonb('doc').$type<SessionDoc>().notNull()
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.id] }),
		index('idx_training_sessions_user_date').on(table.userId, table.date),
		index('idx_training_sessions_user_started').on(table.userId, table.startedAt, table.id),
		check('training_sessions_range_valid', sql`${table.endedAt} >= ${table.startedAt}`),
		check('training_sessions_net_kcal_valid', sql`${table.netKcal} >= 0`)
	]
);

export const trainingPlans = pgTable(
	'training_plans',
	{
		...trainingColumns(),
		name: text('name').notNull(),
		archived: boolean('archived').notNull().default(false),
		doc: jsonb('doc').$type<PlanDoc>().notNull()
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.id] }),
		check('training_plans_name_valid', sql`char_length(${table.name}) BETWEEN 1 AND 100`)
	]
);

export const trainingGoals = pgTable(
	'training_goals',
	{
		...trainingColumns(),
		startDate: date('start_date').notNull(),
		endDate: date('end_date'),
		mainGoal: text('main_goal').$type<MainGoal>().notNull(),
		doc: jsonb('doc').$type<GoalDoc>().notNull()
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.id] }),
		index('idx_training_goals_user_start').on(table.userId, table.startDate),
		check('training_goals_starts_monday', sql`EXTRACT(ISODOW FROM ${table.startDate}) = 1`),
		check('training_goals_range_valid', sql`${table.endDate} >= ${table.startDate}`)
	]
);

export const trainingExercises = pgTable(
	'training_exercises',
	{
		...trainingColumns(),
		name: text('name').notNull(),
		archived: boolean('archived').notNull().default(false),
		doc: jsonb('doc').$type<ExerciseDoc>().notNull()
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.id] }),
		check('training_exercises_name_valid', sql`char_length(${table.name}) BETWEEN 1 AND 100`)
	]
);

export const trainingMeasurements = pgTable(
	'training_measurements',
	{
		...trainingColumns(),
		kind: text('kind').$type<MeasurementKind>().notNull(),
		date: date('date').notNull(),
		side: text('side').$type<BodySide>(),
		value: real('value').notNull(),
		doc: jsonb('doc').$type<MeasurementDoc>().notNull()
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.id] }),
		index('idx_training_measurements_user_kind_date').on(table.userId, table.kind, table.date),
		check('training_measurements_value_valid', sql`${table.value} >= 0 AND ${table.value} <= 200`)
	]
);

export const yearRecaps = pgTable(
	'year_recaps',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		year: integer('year').notNull(),
		version: integer('version').notNull(),
		data: jsonb('data').$type<Recap>().notNull(),
		shareItems: text('share_items').array(),
		finalizedAt: timestamp('finalized_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [primaryKey({ columns: [table.userId, table.year] })]
);

// Weight Entries
export const weightEntries = pgTable(
	'weight_entries',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		weightKg: real('weight_kg').notNull(),
		entryDate: date('entry_date').notNull(),
		loggedAt: timestamp('logged_at', { withTimezone: true }).notNull(),
		notes: text('notes'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		unique('weight_entries_user_date_unique').on(table.userId, table.entryDate),
		index('idx_weight_entries_user_date').on(table.userId, table.entryDate),
		index('idx_weight_entries_user_logged').on(table.userId, table.loggedAt),
		check('weight_entries_valid', sql`${table.weightKg} > 0 AND ${table.weightKg} <= 500`)
	]
);

// Sleep Entries
export const sleepEntries = pgTable(
	'sleep_entries',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		entryDate: date('entry_date').notNull(),
		durationMinutes: integer('duration_minutes').notNull(),
		// Stored as a float so synced sources (e.g. a 0–100 sleep score mapped to
		// the 1–10 scale) can carry one decimal; the manual slider stays integer.
		quality: real('quality').notNull(),
		bedtime: timestamp('bedtime', { withTimezone: true }),
		wakeTime: timestamp('wake_time', { withTimezone: true }),
		wakeUps: integer('wake_ups'),
		sleepLatencyMinutes: integer('sleep_latency_minutes'),
		deepSleepMinutes: integer('deep_sleep_minutes'),
		lightSleepMinutes: integer('light_sleep_minutes'),
		remSleepMinutes: integer('rem_sleep_minutes'),
		source: text('source'),
		notes: text('notes'),
		loggedAt: timestamp('logged_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		unique('sleep_entries_user_date_unique').on(table.userId, table.entryDate),
		index('idx_sleep_entries_user_date').on(table.userId, table.entryDate),
		check('sleep_quality_range', sql`${table.quality} >= 1 AND ${table.quality} <= 10`),
		check(
			'sleep_duration_range',
			sql`${table.durationMinutes} > 0 AND ${table.durationMinutes} <= 1440`
		),
		check('sleep_wakeups_valid', sql`${table.wakeUps} IS NULL OR ${table.wakeUps} >= 0`)
	]
);

export type SleepEntry = typeof sleepEntries.$inferSelect;
export type NewSleepEntry = typeof sleepEntries.$inferInsert;

// AI Task Queue — user-captured meal-logging tasks (description and/or photo)
// picked up later by an MCP client for automated processing.
export const aiTasks = pgTable(
	'ai_tasks',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		status: aiTaskStatusEnum('status').notNull().default('pending'),
		description: text('description'),
		photoUrls: text('photo_urls').array(),
		date: date('date').notNull(),
		mealType: text('meal_type'),
		// When the meal was eaten. Set by the client, else by the server to the
		// creation time when the task is for today; null on a back-dated task
		// without a time, where the agent picks a plausible clock time.
		eatenAt: timestamp('eaten_at', { withTimezone: true }),
		source: text('source'),
		resultSummary: text('result_summary'),
		// Informational only — deliberately no FK, so a later entry deletion
		// doesn't need to touch completed task history.
		createdEntryIds: text('created_entry_ids').array(),
		completedAt: timestamp('completed_at', { withTimezone: true }),
		dismissedAt: timestamp('dismissed_at', { withTimezone: true }),
		// Null means the user has not yet seen how this task ended. Only agent-side
		// dismissals leave it null — that is what drives the unread badge and the
		// local notification each device raises on its next refresh.
		acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
		// Which processor actually resolved this task. Null until completed or
		// dismissed.
		processedBy: text('processed_by'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_ai_tasks_user_status').on(table.userId, table.status),
		index('idx_ai_tasks_created_at').on(table.createdAt),
		index('idx_ai_tasks_unacknowledged').on(table.userId, table.acknowledgedAt),
		check(
			'ai_tasks_has_content',
			sql`${table.description} IS NOT NULL OR coalesce(array_length(${table.photoUrls}, 1), 0) > 0`
		),
		check(
			'ai_tasks_processed_by_valid',
			sql`${table.processedBy} IS NULL OR ${table.processedBy} IN (${sqlInList(aiTaskProcessedByKindValues)})`
		)
	]
);

export type AiTask = typeof aiTasks.$inferSelect;
export type NewAiTask = typeof aiTasks.$inferInsert;

// Claude integration. Access, spend and run state live in their own tables so
// the public ai_tasks shape does not grow.
export const claudeAccess = pgTable(
	'claude_access',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.unique()
			.references(() => users.id, { onDelete: 'cascade' }),
		enabled: boolean('enabled').notNull().default(false),
		// Null falls back to the default user budget from the environment.
		monthlyBudgetUsd: numeric('monthly_budget_usd', { precision: 10, scale: 2, mode: 'number' }),
		// The models the user may use, tried in this order: model, then fallbackModels. Null uses the
		// admin's default list (app_settings) for both.
		model: text('model'),
		fallbackModels: text('fallback_models')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		// The same for AI tasks and their replies; null uses the chat list above.
		taskModel: text('task_model'),
		taskFallbackModels: text('task_fallback_models')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		grantedBy: uuid('granted_by').references(() => users.id, { onDelete: 'set null' }),
		grantedAt: timestamp('granted_at', { withTimezone: true }),
		note: text('note'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		check(
			'claude_access_budget_range',
			sql`${table.monthlyBudgetUsd} IS NULL OR (${table.monthlyBudgetUsd} >= 0 AND ${table.monthlyBudgetUsd} <= 1000)`
		)
	]
);

export type ClaudeAccess = typeof claudeAccess.$inferSelect;
export type NewClaudeAccess = typeof claudeAccess.$inferInsert;

export const aiModelProviderValues = ['openrouter'] as const;
export type AiModelProvider = (typeof aiModelProviderValues)[number];

// Models of other providers an admin added. id is what claude_access stores
// ('openrouter:<slug>'); Anthropic models stay in the code (claude/pricing.ts).
export const aiModels = pgTable(
	'ai_models',
	{
		id: text('id').primaryKey(),
		provider: text('provider').notNull(),
		providerModel: text('provider_model').notNull(),
		label: text('label').notNull(),
		inputUsdPerMtok: numeric('input_usd_per_mtok', {
			precision: 14,
			scale: 6,
			mode: 'number'
		}).notNull(),
		outputUsdPerMtok: numeric('output_usd_per_mtok', {
			precision: 14,
			scale: 6,
			mode: 'number'
		}).notNull(),
		cacheReadUsdPerMtok: numeric('cache_read_usd_per_mtok', {
			precision: 14,
			scale: 6,
			mode: 'number'
		}).notNull(),
		cacheWriteUsdPerMtok: numeric('cache_write_usd_per_mtok', {
			precision: 14,
			scale: 6,
			mode: 'number'
		}).notNull(),
		// OpenRouter's long-prompt tier: above this many prompt tokens the whole call bills at the
		// long_* prices. Null when the model has one price.
		longPromptAboveTokens: integer('long_prompt_above_tokens'),
		longInputUsdPerMtok: numeric('long_input_usd_per_mtok', {
			precision: 14,
			scale: 6,
			mode: 'number'
		}),
		longOutputUsdPerMtok: numeric('long_output_usd_per_mtok', {
			precision: 14,
			scale: 6,
			mode: 'number'
		}),
		longCacheReadUsdPerMtok: numeric('long_cache_read_usd_per_mtok', {
			precision: 14,
			scale: 6,
			mode: 'number'
		}),
		longCacheWriteUsdPerMtok: numeric('long_cache_write_usd_per_mtok', {
			precision: 14,
			scale: 6,
			mode: 'number'
		}),
		contextLength: integer('context_length').notNull(),
		maxOutputTokens: integer('max_output_tokens'),
		supportsTools: boolean('supports_tools').notNull(),
		supportsImages: boolean('supports_images').notNull(),
		// Whether output_config.effort reaches the model (OpenRouter maps it to its reasoning effort).
		supportsReasoning: boolean('supports_reasoning').notNull().default(false),
		enabled: boolean('enabled').notNull().default(true),
		// Set when an admin typed the prices; a refresh from the provider clears it.
		pricesOverridden: boolean('prices_overridden').notNull().default(false),
		pricesUpdatedAt: timestamp('prices_updated_at', { withTimezone: true }).notNull().defaultNow(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		unique('ai_models_provider_model').on(table.provider, table.providerModel),
		check(
			'ai_models_provider_valid',
			sql`${table.provider} IN (${sqlInList(aiModelProviderValues)})`
		),
		check(
			'ai_models_prices_valid',
			sql`${table.inputUsdPerMtok} >= 0 AND ${table.outputUsdPerMtok} >= 0 AND ${table.cacheReadUsdPerMtok} >= 0 AND ${table.cacheWriteUsdPerMtok} >= 0`
		)
	]
);

export type AiModel = typeof aiModels.$inferSelect;
export type NewAiModel = typeof aiModels.$inferInsert;

// userId is nullable on purpose: deleting an account anonymizes its rows but
// keeps the spend in the global month total.
export const claudeUsage = pgTable(
	'claude_usage',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
		feature: text('feature').notNull(),
		model: text('model').notNull(),
		status: text('status').notNull().default('reserved'),
		inputTokens: integer('input_tokens').notNull().default(0),
		outputTokens: integer('output_tokens').notNull().default(0),
		cacheReadInputTokens: integer('cache_read_input_tokens').notNull().default(0),
		cacheCreationInputTokens: integer('cache_creation_input_tokens').notNull().default(0),
		reservedUsd: numeric('reserved_usd', { precision: 12, scale: 6, mode: 'number' })
			.notNull()
			.default(0),
		costUsd: numeric('cost_usd', { precision: 12, scale: 6, mode: 'number' }).notNull().default(0),
		errorCode: text('error_code'),
		requestId: text('request_id'),
		aiTaskId: uuid('ai_task_id').references(() => aiTasks.id, { onDelete: 'set null' }),
		chatConversationId: uuid('chat_conversation_id').references(() => chatConversations.id, {
			onDelete: 'set null'
		}),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		settledAt: timestamp('settled_at', { withTimezone: true })
	},
	(table) => [
		index('idx_claude_usage_user_created').on(table.userId, table.createdAt),
		index('idx_claude_usage_created').on(table.createdAt),
		index('idx_claude_usage_ai_task').on(table.aiTaskId),
		index('idx_claude_usage_chat_conversation').on(table.chatConversationId),
		index('idx_claude_usage_reserved')
			.on(table.createdAt)
			.where(sql`${table.status} = 'reserved'`),
		check(
			'claude_usage_status_valid',
			sql`${table.status} IN (${sqlInList(claudeUsageStatusValues)})`
		)
	]
);

export type ClaudeUsage = typeof claudeUsage.$inferSelect;
export type NewClaudeUsage = typeof claudeUsage.$inferInsert;

export const adminAuditLog = pgTable(
	'admin_audit_log',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
		// Actor email at the time of the action, or 'cli'.
		actorLabel: text('actor_label').notNull(),
		action: text('action').notNull(),
		targetUserId: uuid('target_user_id').references(() => users.id, { onDelete: 'set null' }),
		before: jsonb('before'),
		after: jsonb('after'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		index('idx_admin_audit_log_target_created').on(table.targetUserId, table.createdAt),
		index('idx_admin_audit_log_created').on(table.createdAt),
		check(
			'admin_audit_log_action_valid',
			sql`${table.action} IN (${sqlInList(adminAuditActionValues)})`
		)
	]
);

export type AdminAuditLogEntry = typeof adminAuditLog.$inferSelect;

// Only key today: 'claude_enabled' (JSON boolean). A missing row means off.
export const appSettings = pgTable('app_settings', {
	key: text('key').primaryKey(),
	value: jsonb('value').notNull(),
	updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

// One row per task, internal. attempt is the fencing token: +1 on every claim.
export const claudeTaskRuns = pgTable(
	'claude_task_runs',
	{
		taskId: uuid('task_id')
			.primaryKey()
			.references(() => aiTasks.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		state: text('state').notNull().default('queued'),
		mode: text('mode'),
		attempt: integer('attempt').notNull().default(0),
		failures: integer('failures').notNull().default(0),
		leaseOwner: text('lease_owner'),
		leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
		nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
		proposal: jsonb('proposal'),
		failureCode: text('failure_code'),
		failureDetail: text('failure_detail'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		index('idx_claude_task_runs_state_next').on(table.state, table.nextAttemptAt),
		index('idx_claude_task_runs_user').on(table.userId),
		check(
			'claude_task_runs_state_valid',
			sql`${table.state} IN (${sqlInList(claudeRunStateValues)})`
		),
		check(
			'claude_task_runs_mode_valid',
			sql`${table.mode} IS NULL OR ${table.mode} IN ('auto_log', 'review')`
		),
		check(
			'claude_task_runs_failure_code_valid',
			sql`${table.failureCode} IS NULL OR ${table.failureCode} IN (${sqlInList(claudeFailureCodeValues)})`
		)
	]
);

export type ClaudeTaskRun = typeof claudeTaskRuns.$inferSelect;
export type NewClaudeTaskRun = typeof claudeTaskRuns.$inferInsert;

export const foodEnrichmentJobs = pgTable(
	'food_enrichment_jobs',
	{
		userId: uuid('user_id')
			.primaryKey()
			.references(() => users.id, { onDelete: 'cascade' }),
		state: text('state').notNull().default('queued'),
		total: integer('total').notNull().default(0),
		processed: integer('processed').notNull().default(0),
		updated: integer('updated').notNull().default(0),
		notFound: integer('not_found').notNull().default(0),
		failed: integer('failed').notNull().default(0),
		cursor: uuid('cursor'),
		leaseOwner: text('lease_owner'),
		leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
		startedAt: timestamp('started_at', { withTimezone: true }),
		finishedAt: timestamp('finished_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		index('idx_food_enrichment_jobs_state').on(table.state, table.leaseExpiresAt),
		check(
			'food_enrichment_jobs_state_valid',
			sql`${table.state} IN (${sqlInList(foodEnrichmentJobStateValues)})`
		)
	]
);

export type FoodEnrichmentJob = typeof foodEnrichmentJobs.$inferSelect;

// entryId is pre-generated before the insert and deliberately has no FK (same
// reasoning as ai_tasks.created_entry_ids). Rows are only removed by cascade.
export const claudeTaskLedger = pgTable(
	'claude_task_ledger',
	{
		taskId: uuid('task_id')
			.notNull()
			.references(() => aiTasks.id, { onDelete: 'cascade' }),
		key: text('key').notNull(),
		entryId: uuid('entry_id').notNull(),
		summary: text('summary').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [primaryKey({ columns: [table.taskId, table.key] })]
);

export type ClaudeTaskLedgerRow = typeof claudeTaskLedger.$inferSelect;

// The conversation on a task Claude completed: the user's replies and Claude's
// answers, oldest first. userId is the task's owner, kept for the reply rate
// limit and the account export.
export const claudeTaskMessages = pgTable(
	'claude_task_messages',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		taskId: uuid('task_id')
			.notNull()
			.references(() => aiTasks.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		role: text('role').notNull(),
		text: text('text').notNull(),
		// Claude's messages only: whether the correction changed the diary, only
		// answered, or did not work.
		outcome: text('outcome'),
		// Claude's messages only: null until the user has seen the answer.
		readAt: timestamp('read_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		index('idx_claude_task_messages_task').on(table.taskId, table.createdAt),
		index('idx_claude_task_messages_user').on(table.userId, table.role, table.createdAt),
		check(
			'claude_task_messages_role_valid',
			sql`${table.role} IN (${sqlInList(claudeTaskMessageRoleValues)})`
		),
		check(
			'claude_task_messages_outcome_valid',
			sql`${table.outcome} IS NULL OR ${table.outcome} IN (${sqlInList(claudeTaskMessageOutcomeValues)})`
		)
	]
);

export type ClaudeTaskMessage = typeof claudeTaskMessages.$inferSelect;

// The correction run a reply starts, one row per task reused by every reply.
// Same lease and fencing as claude_task_runs: attempt is +1 on every claim.
export const claudeTaskCorrections = pgTable(
	'claude_task_corrections',
	{
		taskId: uuid('task_id')
			.primaryKey()
			.references(() => aiTasks.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		// The user's message this run answers.
		messageId: uuid('message_id')
			.notNull()
			.references(() => claudeTaskMessages.id, { onDelete: 'cascade' }),
		state: text('state').notNull().default('queued'),
		attempt: integer('attempt').notNull().default(0),
		failures: integer('failures').notNull().default(0),
		leaseOwner: text('lease_owner'),
		leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
		nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
		failureCode: text('failure_code'),
		failureDetail: text('failure_detail'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		index('idx_claude_task_corrections_state').on(table.state, table.nextAttemptAt),
		check(
			'claude_task_corrections_state_valid',
			sql`${table.state} IN (${sqlInList(claudeCorrectionStateValues)})`
		)
	]
);

export type ClaudeTaskCorrection = typeof claudeTaskCorrections.$inferSelect;

// Foods Claude created for a task, in its first run or a correction. These are
// the only foods a correction may change; a row goes with its task or its food.
export const claudeTaskFoods = pgTable(
	'claude_task_foods',
	{
		taskId: uuid('task_id')
			.notNull()
			.references(() => aiTasks.id, { onDelete: 'cascade' }),
		foodId: uuid('food_id')
			.notNull()
			.references(() => foods.id, { onDelete: 'cascade' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		primaryKey({ columns: [table.taskId, table.foodId] }),
		index('idx_claude_task_foods_food').on(table.foodId)
	]
);

// The system prompt and tool set a chat conversation was started with, keyed
// by their hash. A conversation keeps replaying the same snapshot while its
// model stays the same, so a deploy that changes the prompt or the MCP tools
// never edits the prefix of an existing conversation's thinking blocks.
// system and tools are JSON text, not jsonb: jsonb reorders object keys, and
// the replayed bytes must be exactly the ones first sent.
export const chatPrompts = pgTable('chat_prompts', {
	id: text('id').primaryKey(),
	model: text('model').notNull(),
	system: text('system').notNull(),
	tools: text('tools').notNull(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

// nextSeq is the last event seq handed out for the conversation.
export const chatConversations = pgTable(
	'chat_conversations',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		title: text('title'),
		nextSeq: integer('next_seq').notNull().default(0),
		promptId: text('prompt_id').references(() => chatPrompts.id),
		// Transcript position from which promptId applies. Thinking blocks of
		// earlier turns were bound to another prompt and are left out on replay.
		promptFromPosition: integer('prompt_from_position').notNull().default(0),
		lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull().defaultNow(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [index('idx_chat_conversations_user_last').on(table.userId, table.lastMessageAt)]
);

export type ChatConversation = typeof chatConversations.$inferSelect;

// The display form of a conversation: the user's messages and the assistant's
// replies as ordered parts. The raw API transcript lives in chat_raw_messages.
export const chatMessages = pgTable(
	'chat_messages',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		conversationId: uuid('conversation_id')
			.notNull()
			.references(() => chatConversations.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		runId: uuid('run_id'),
		role: text('role').notNull(),
		status: text('status').notNull().default('completed'),
		reason: text('reason'),
		parts: jsonb('parts').notNull().default([]),
		imageUrls: text('image_urls').array(),
		context: jsonb('context'),
		createdSeq: integer('created_seq'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		index('idx_chat_messages_conversation').on(table.conversationId, table.createdAt),
		index('idx_chat_messages_user_role').on(table.userId, table.role, table.createdAt),
		check('chat_messages_role_valid', sql`${table.role} IN (${sqlInList(chatMessageRoleValues)})`),
		check(
			'chat_messages_status_valid',
			sql`${table.status} IN (${sqlInList(chatMessageStatusValues)})`
		)
	]
);

export type ChatMessageRow = typeof chatMessages.$inferSelect;

// The API transcript, append-only: content blocks exactly as Anthropic returned
// them (thinking blocks included) and the user turns as sent, except that an
// image is kept as { type: 'image', upload: '<filename>' } and read from disk
// when the transcript is replayed. content is JSON text, not jsonb, so the
// bytes replayed later are the ones first sent (jsonb reorders keys).
export const chatRawMessages = pgTable(
	'chat_raw_messages',
	{
		conversationId: uuid('conversation_id')
			.notNull()
			.references(() => chatConversations.id, { onDelete: 'cascade' }),
		position: integer('position').notNull(),
		role: text('role').notNull(),
		content: text('content').notNull(),
		runId: uuid('run_id'),
		bytes: integer('bytes').notNull().default(0),
		// Base64 size of the photos the turn refers to; they are sent inline.
		imageBytes: integer('image_bytes').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		primaryKey({ columns: [table.conversationId, table.position] }),
		check(
			'chat_raw_messages_role_valid',
			sql`${table.role} IN (${sqlInList(chatMessageRoleValues)})`
		)
	]
);

// At most one queued, running or paused run per conversation (partial unique
// index). heartbeatAt is refreshed while a process works on the run; a running
// run whose heartbeat went stale was interrupted by a restart.
export const chatRuns = pgTable(
	'chat_runs',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		conversationId: uuid('conversation_id')
			.notNull()
			.references(() => chatConversations.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		userMessageId: uuid('user_message_id')
			.notNull()
			.references(() => chatMessages.id, { onDelete: 'cascade' }),
		assistantMessageId: uuid('assistant_message_id').references(() => chatMessages.id, {
			onDelete: 'set null'
		}),
		status: text('status').notNull().default('queued'),
		reason: text('reason'),
		model: text('model'),
		iterations: integer('iterations').notNull().default(0),
		changes: jsonb('changes').notNull().default([]),
		leaseOwner: text('lease_owner'),
		heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		startedAt: timestamp('started_at', { withTimezone: true }),
		finishedAt: timestamp('finished_at', { withTimezone: true })
	},
	(table) => [
		uniqueIndex('idx_chat_runs_active_conversation')
			.on(table.conversationId)
			.where(sql`${table.status} IN (${sqlInList(chatActiveRunStatusValues)})`),
		index('idx_chat_runs_status_heartbeat').on(table.status, table.heartbeatAt),
		index('idx_chat_runs_conversation').on(table.conversationId, table.createdAt),
		index('idx_chat_runs_user_message').on(table.userMessageId),
		index('idx_chat_runs_assistant_message').on(table.assistantMessageId),
		check('chat_runs_status_valid', sql`${table.status} IN (${sqlInList(chatRunStatusValues)})`)
	]
);

export type ChatRun = typeof chatRuns.$inferSelect;

// Everything a client renders, in order: seq increases by one per event within
// a conversation. text_delta rows are pruned a day after they were written;
// the finished message carries the full text.
export const chatEvents = pgTable(
	'chat_events',
	{
		conversationId: uuid('conversation_id')
			.notNull()
			.references(() => chatConversations.id, { onDelete: 'cascade' }),
		seq: integer('seq').notNull(),
		runId: uuid('run_id'),
		type: text('type').notNull(),
		payload: jsonb('payload').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		primaryKey({ columns: [table.conversationId, table.seq] }),
		index('idx_chat_events_delta_created')
			.on(table.createdAt)
			.where(sql`${table.type} = 'text_delta'`)
	]
);

export type ChatEventRow = typeof chatEvents.$inferSelect;

// One row per tool call of the assistant, keyed by the tool_use id: the ledger
// that keeps a write from running twice, and, for tools that need the user's
// confirmation, the pending action (its id is the action id).
export const chatToolCalls = pgTable(
	'chat_tool_calls',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		conversationId: uuid('conversation_id')
			.notNull()
			.references(() => chatConversations.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		runId: uuid('run_id')
			.notNull()
			.references(() => chatRuns.id, { onDelete: 'cascade' }),
		messageId: uuid('message_id'),
		toolUseId: text('tool_use_id').notNull(),
		toolName: text('tool_name').notNull(),
		kind: text('kind').notNull(),
		input: jsonb('input').notNull(),
		actionStatus: text('action_status'),
		preview: jsonb('preview'),
		partIndex: integer('part_index'),
		expiresAt: timestamp('expires_at', { withTimezone: true }),
		decidedAt: timestamp('decided_at', { withTimezone: true }),
		execution: text('execution'),
		resultText: text('result_text'),
		isError: boolean('is_error').notNull().default(false),
		changes: jsonb('changes').notNull().default([]),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		finishedAt: timestamp('finished_at', { withTimezone: true })
	},
	(table) => [
		uniqueIndex('idx_chat_tool_calls_tool_use').on(table.conversationId, table.toolUseId),
		index('idx_chat_tool_calls_run').on(table.runId),
		index('idx_chat_tool_calls_pending')
			.on(table.expiresAt)
			.where(sql`${table.actionStatus} = 'pending'`),
		check('chat_tool_calls_kind_valid', sql`${table.kind} IN (${sqlInList(chatToolKindValues)})`),
		check(
			'chat_tool_calls_action_status_valid',
			sql`${table.actionStatus} IS NULL OR ${table.actionStatus} IN (${sqlInList(chatActionStatusValues)})`
		),
		check(
			'chat_tool_calls_execution_valid',
			sql`${table.execution} IS NULL OR ${table.execution} IN (${sqlInList(chatToolExecutionValues)})`
		)
	]
);

export type ChatToolCall = typeof chatToolCalls.$inferSelect;

// Messages sent while a run of their conversation was active. Each becomes a
// chat message with a run of its own, oldest first, once no run is active; the
// row goes then. With a holdReason a row waits for the user instead.
export const chatQueuedMessages = pgTable(
	'chat_queued_messages',
	{
		id: uuid('id').primaryKey(),
		conversationId: uuid('conversation_id')
			.notNull()
			.references(() => chatConversations.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		text: text('text').notNull(),
		imageUrls: text('image_urls').array(),
		// Base64 size of the photos, as in chat_raw_messages.
		imageBytes: integer('image_bytes').notNull().default(0),
		context: jsonb('context').notNull(),
		holdReason: text('hold_reason'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		index('idx_chat_queued_messages_conversation').on(table.conversationId, table.createdAt),
		index('idx_chat_queued_messages_user').on(table.userId)
	]
);

export type ChatQueuedMessage = typeof chatQueuedMessages.$inferSelect;

// One row per accepted chat message, for the daily limit. Unlike
// chat_messages it survives deleting the conversation; old rows are pruned.
export const chatMessageLog = pgTable(
	'chat_message_log',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [index('idx_chat_message_log_user_created').on(table.userId, table.createdAt)]
);

// OAuth Clients - per-user or dynamically registered (RFC 7591)
export const oauthClients = pgTable(
	'oauth_clients',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
		clientId: text('client_id').unique().notNull(),
		clientSecretHash: text('client_secret_hash'),
		clientName: text('client_name'),
		allowedRedirectUris: text('allowed_redirect_uris')
			.array()
			.notNull()
			.default(sql`ARRAY[]::text[]`),
		tokenEndpointAuthMethod: text('token_endpoint_auth_method')
			.notNull()
			.default('client_secret_post'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_oauth_clients_user_id').on(table.userId),
		index('idx_oauth_clients_client_id').on(table.clientId)
	]
);

// OAuth Authorizations - tracks which clients user has approved
export const oauthAuthorizations = pgTable(
	'oauth_authorizations',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClients.clientId, { onDelete: 'cascade' }),
		approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_oauth_authorizations_user_id').on(table.userId),
		index('idx_oauth_authorizations_client_id').on(table.clientId),
		uniqueIndex('idx_oauth_authorizations_user_client').on(table.userId, table.clientId)
	]
);

// OAuth Tokens - access and refresh tokens
export const oauthTokens = pgTable(
	'oauth_tokens',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClients.clientId, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		accessTokenHash: text('access_token_hash').notNull(),
		refreshTokenHash: text('refresh_token_hash'),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
		scopes: text('scopes')
			.array()
			.notNull()
			.default(sql`ARRAY['mcp:access']::text[]`),
		// Rotation keeps the family and its absolute expiry, so a refresh chain cannot
		// outlive familyExpiresAt. Null on tokens issued before this existed.
		familyId: uuid('family_id'),
		familyExpiresAt: timestamp('family_expires_at', { withTimezone: true }),
		// Set when the refresh token was rotated. The row is kept so that presenting the
		// token again can be told apart from an unknown one (reuse detection).
		refreshTokenConsumedAt: timestamp('refresh_token_consumed_at', { withTimezone: true }),
		// Set on the first request authenticated with the access token. A replayed refresh
		// token whose replacement was never used is a lost response, not theft.
		accessTokenUsedAt: timestamp('access_token_used_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_oauth_tokens_family_id').on(table.familyId),
		index('idx_oauth_tokens_client_id').on(table.clientId),
		index('idx_oauth_tokens_user_id').on(table.userId),
		index('idx_oauth_tokens_expires_at').on(table.expiresAt),
		index('idx_oauth_tokens_access_token_hash').on(table.accessTokenHash),
		index('idx_oauth_tokens_refresh_token_hash').on(table.refreshTokenHash)
	]
);

// OAuth Authorization Codes - short-lived codes for PKCE flow
export const oauthAuthorizationCodes = pgTable(
	'oauth_authorization_codes',
	{
		code: text('code').primaryKey(),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClients.clientId, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		redirectUri: text('redirect_uri').notNull(),
		codeChallenge: text('code_challenge').notNull(),
		codeChallengeMethod: text('code_challenge_method').notNull(),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		usedAt: timestamp('used_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_oauth_codes_client_id').on(table.clientId),
		index('idx_oauth_codes_expires_at').on(table.expiresAt),
		check('oauth_codes_method_check', sql`code_challenge_method = 'S256'`)
	]
);

export const catalogDatasets = pgTable('catalog_datasets', {
	id: uuid('id').primaryKey().defaultRandom(),
	key: text('key').notNull().unique(),
	name: text('name').notNull(),
	source: text('source').notNull(),
	priority: integer('priority').notNull().default(100),
	description: text('description'),
	productCount: integer('product_count'),
	version: text('version'),
	snapshotAt: timestamp('snapshot_at', { withTimezone: true }),
	createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow()
});

export const catalogFoods = pgTable(
	'catalog_foods',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		datasetId: uuid('dataset_id')
			.notNull()
			.references(() => catalogDatasets.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		brand: text('brand'),
		language: text('language'),
		servingSize: real('serving_size').notNull(),
		servingUnit: servingUnitEnum('serving_unit').notNull(),
		calories: real('calories').notNull(),
		protein: real('protein').notNull(),
		carbs: real('carbs').notNull(),
		fat: real('fat').notNull(),
		fiber: real('fiber').notNull(),
		// Advanced nutrients — fat breakdown
		saturatedFat: real('saturated_fat'),
		monounsaturatedFat: real('monounsaturated_fat'),
		polyunsaturatedFat: real('polyunsaturated_fat'),
		transFat: real('trans_fat'),
		cholesterol: real('cholesterol'),
		omega3: real('omega3'),
		omega6: real('omega6'),
		// Sugar & carb details
		sugar: real('sugar'),
		addedSugars: real('added_sugars'),
		sugarAlcohols: real('sugar_alcohols'),
		starch: real('starch'),
		// Minerals
		sodium: real('sodium'),
		potassium: real('potassium'),
		calcium: real('calcium'),
		iron: real('iron'),
		magnesium: real('magnesium'),
		phosphorus: real('phosphorus'),
		zinc: real('zinc'),
		copper: real('copper'),
		manganese: real('manganese'),
		selenium: real('selenium'),
		iodine: real('iodine'),
		fluoride: real('fluoride'),
		chromium: real('chromium'),
		molybdenum: real('molybdenum'),
		chloride: real('chloride'),
		// Vitamins
		vitaminA: real('vitamin_a'),
		vitaminC: real('vitamin_c'),
		vitaminD: real('vitamin_d'),
		vitaminE: real('vitamin_e'),
		vitaminK: real('vitamin_k'),
		vitaminB1: real('vitamin_b1'),
		vitaminB2: real('vitamin_b2'),
		vitaminB3: real('vitamin_b3'),
		vitaminB5: real('vitamin_b5'),
		vitaminB6: real('vitamin_b6'),
		vitaminB7: real('vitamin_b7'),
		vitaminB9: real('vitamin_b9'),
		vitaminB12: real('vitamin_b12'),
		// Other
		caffeine: real('caffeine'),
		alcohol: real('alcohol'),
		water: real('water'),
		salt: real('salt'),
		barcode: text('barcode'),
		nutriScore: text('nutri_score'),
		novaGroup: integer('nova_group'),
		additives: text('additives').array(),
		ingredientsText: text('ingredients_text'),
		imageUrl: text('image_url'),
		sourceUrl: text('source_url'),
		sourceRef: text('source_ref'),
		crawledAt: timestamp('crawled_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow()
	},
	(table) => [
		index('idx_catalog_foods_dataset').on(table.datasetId),
		index('idx_catalog_foods_dataset_barcode').on(table.datasetId, table.barcode),
		check('catalog_foods_serving_positive', sql`${table.servingSize} > 0`),
		check(
			'catalog_foods_nutrition_nonnegative',
			sql`${table.calories} >= 0 AND ${table.protein} >= 0 AND ${table.carbs} >= 0 AND ${table.fat} >= 0 AND ${table.fiber} >= 0`
		)
	]
);

// Idempotency keys — dedupe offline-queue replays. A client stamps each queued
// mutation with a stable Idempotency-Key; if a success ack is lost and the item
// is retried, the server replays the original response instead of re-applying the
// write (which would create duplicate entries). Scoped per user; pruned by age.
export const idempotencyKeys = pgTable(
	'idempotency_keys',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		key: text('key').notNull(),
		method: text('method').notNull(),
		path: text('path').notNull(),
		// NULL while the request is in flight (claim placeholder); set once the
		// handler has produced a final response that is safe to replay.
		statusCode: integer('status_code'),
		responseBody: text('response_body'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.key] }),
		index('idx_idempotency_keys_created_at').on(table.createdAt)
	]
);

export const catalogAccess = pgTable(
	'catalog_access',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		datasetId: uuid('dataset_id')
			.notNull()
			.references(() => catalogDatasets.id, { onDelete: 'cascade' }),
		grantedAt: timestamp('granted_at', { withTimezone: true }).defaultNow()
	},
	(table) => [primaryKey({ columns: [table.userId, table.datasetId] })]
);

// Web Push subscriptions — one row per browser/PWA install that opted in to
// supplement reminders. The endpoint is the push service URL and is globally
// unique, so re-subscribing the same browser upserts rather than duplicates.
export const pushSubscriptions = pgTable(
	'push_subscriptions',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		endpoint: text('endpoint').notNull().unique(),
		p256dh: text('p256dh').notNull(),
		auth: text('auth').notNull(),
		userAgent: text('user_agent'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
		lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
		// Consecutive delivery failures; the row is dropped once it crosses the
		// dispatcher's threshold (a 404/410 from the push service drops it at once).
		failureCount: integer('failure_count').notNull().default(0)
	},
	(table) => [index('idx_push_subscriptions_user_id').on(table.userId)]
);

// One row per app installation whose widgets reload from the server: the APNs
// widget push token (null until the device reports one) and the token family
// minted for the widget extension's own read-only access.
export const widgetInstallations = pgTable(
	'widget_installations',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		installationId: uuid('installation_id').notNull(),
		bundleId: text('bundle_id'),
		environment: text('environment'),
		pushToken: text('push_token'),
		originFamilyId: uuid('origin_family_id'),
		accessFamilyId: uuid('access_family_id'),
		lastPushedAt: timestamp('last_pushed_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		uniqueIndex('idx_widget_installations_user_installation').on(
			table.userId,
			table.installationId
		),
		index('idx_widget_installations_push_token').on(table.pushToken)
	]
);

// Type exports
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Identity = typeof identities.$inferSelect;
export type NewIdentity = typeof identities.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;
export type Passkey = typeof passkeys.$inferSelect;
export type Food = typeof foods.$inferSelect;
export type NewFood = typeof foods.$inferInsert;
export type RecipeLabel = typeof recipeLabels.$inferSelect;
export type NewRecipeLabel = typeof recipeLabels.$inferInsert;
export type FoodLabel = typeof foodLabels.$inferSelect;
export type NewFoodLabel = typeof foodLabels.$inferInsert;
export type FoodEntry = typeof foodEntries.$inferSelect;
export type NewFoodEntry = typeof foodEntries.$inferInsert;
export type UserGoal = typeof userGoals.$inferSelect;
export type NewUserGoal = typeof userGoals.$inferInsert;
export type Recipe = typeof recipes.$inferSelect;
export type NewRecipe = typeof recipes.$inferInsert;
export type RecipeIngredient = typeof recipeIngredients.$inferSelect;
export type NewRecipeIngredient = typeof recipeIngredients.$inferInsert;
export type RecipeStep = typeof recipeSteps.$inferSelect;
export type NewRecipeStep = typeof recipeSteps.$inferInsert;
export type CustomMealType = typeof customMealTypes.$inferSelect;
export type NewCustomMealType = typeof customMealTypes.$inferInsert;
export type Supplement = typeof supplements.$inferSelect;
export type NewSupplement = typeof supplements.$inferInsert;
export type SupplementIngredient = typeof supplementIngredients.$inferSelect;
export type NewSupplementIngredient = typeof supplementIngredients.$inferInsert;
export type Reminder = typeof reminders.$inferSelect;
export type NewReminder = typeof reminders.$inferInsert;
export type OAuthClient = typeof oauthClients.$inferSelect;
export type NewOAuthClient = typeof oauthClients.$inferInsert;
export type OAuthAuthorization = typeof oauthAuthorizations.$inferSelect;
export type NewOAuthAuthorization = typeof oauthAuthorizations.$inferInsert;
export type OAuthToken = typeof oauthTokens.$inferSelect;
export type NewOAuthToken = typeof oauthTokens.$inferInsert;
export type OAuthAuthorizationCode = typeof oauthAuthorizationCodes.$inferSelect;
export type NewOAuthAuthorizationCode = typeof oauthAuthorizationCodes.$inferInsert;
export type UserPreference = typeof userPreferences.$inferSelect;
export type NewUserPreference = typeof userPreferences.$inferInsert;
export type WeightEntry = typeof weightEntries.$inferSelect;
export type NewWeightEntry = typeof weightEntries.$inferInsert;
export type DayProperty = typeof dayProperties.$inferSelect;
export type NewDayProperty = typeof dayProperties.$inferInsert;
export type IdempotencyKey = typeof idempotencyKeys.$inferSelect;
export type NewIdempotencyKey = typeof idempotencyKeys.$inferInsert;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;
export type NewPushSubscription = typeof pushSubscriptions.$inferInsert;

// Which app builds still talk to the server, so an old API shape is only
// removed once nothing depends on it (docs/api-stability.md). Aggregate per
// platform + version; deliberately not linked to users.
export const clientVersions = pgTable(
	'client_versions',
	{
		platform: text('platform').notNull(),
		version: text('version').notNull(),
		firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
		lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [primaryKey({ columns: [table.platform, table.version] })]
);

// Swiss Food Composition Database (naehrwertdaten.ch, FSVO) cache, shared by
// every user: it holds public reference data only. `swiss_foods` keeps one
// record per food and language with its nutrients mapped onto the app's keys
// (per 100 g); `swiss_food_searches` remembers which normalized queries the
// API has answered and with which foods, empty answers included, so a query is
// sent to the API once and served from here until the database version
// changes or the entry is 30 days old. See `$lib/server/swiss-foods`.
export const swissFoods = pgTable(
	'swiss_foods',
	{
		foodId: integer('food_id').notNull(),
		lang: text('lang').notNull(),
		dbid: integer('dbid').notNull(),
		name: text('name').notNull(),
		category: text('category'),
		generic: boolean('generic').notNull(),
		nutrients: jsonb('nutrients').$type<Record<string, number | null>>().notNull(),
		dbVersion: text('db_version'),
		fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [primaryKey({ columns: [table.foodId, table.lang] })]
);

export type SwissSearchHit = {
	foodId: number;
	dbid: number;
	name: string;
	category: string | null;
	generic: boolean;
};

export const swissFoodSearches = pgTable(
	'swiss_food_searches',
	{
		query: text('query').notNull(),
		lang: text('lang').notNull(),
		results: jsonb('results').$type<SwissSearchHit[]>().notNull(),
		dbVersion: text('db_version'),
		fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [primaryKey({ columns: [table.query, table.lang] })]
);

// Enhance Foods' record of a food it compared with the Swiss database: which
// Swiss food it took values from (null when none matched confidently) and
// when, so the food is checked again only after 30 days. A food adopted from
// the Swiss database gets its row on creation. Server-side only, never synced.
export const swissFoodMatches = pgTable('swiss_food_matches', {
	foodId: uuid('food_id')
		.primaryKey()
		.references(() => foods.id, { onDelete: 'cascade' }),
	swissFoodId: integer('swiss_food_id'),
	checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow()
});
