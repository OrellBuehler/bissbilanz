import * as Sentry from '@sentry/sveltekit';
import { getDB } from '$lib/server/db';
import {
	foods,
	foodEntries,
	foodLabels,
	recipeIngredients,
	recipes,
	supplementIngredients,
	supplements
} from '$lib/server/schema';
import { foodCreateSchema, foodUpdateSchema } from '$lib/server/validation';
import { foodColumnsWithLabels, seedCatalogLabels } from '$lib/server/food-labels';
import {
	aliasedTable,
	and,
	count,
	countDistinct,
	desc,
	eq,
	exists,
	getTableColumns,
	ilike,
	isNotNull,
	ne,
	notExists,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import { normalizeLabel } from '$lib/server/labels';
import { ApiError, withValidation } from '$lib/server/errors';
import { pickNutrients } from '$lib/nutrients';
import type { Result, DeleteResult } from '$lib/server/types';
import { roundNutrition } from '$lib/utils/round-nutrition';
import { lwwGuard, lwwStamp } from '$lib/server/sync/conflict';
import { encodeFoodCursor, type FoodCursor } from '$lib/server/food-cursor';
import type { TxOrDb } from '$lib/server/ownership';
import { unlinkUpload } from '$lib/server/images';

type FoodCreateInput = typeof foodCreateSchema._output;

// Drizzle wraps the Postgres error in a "Failed query" error, so the cause is checked too.
export function isDuplicateBarcodeError(error: unknown): boolean {
	if (!(error instanceof Error)) return false;
	const msg = error.message;
	if (msg.includes('unique constraint') && msg.includes('barcode')) return true;
	return error.cause !== error && isDuplicateBarcodeError(error.cause);
}

async function handleBarcodeConflict(
	error: unknown,
	userId: string,
	barcode: string | null | undefined,
	dbOverride?: TxOrDb
): Promise<ApiError | null> {
	if (!isDuplicateBarcodeError(error) || !barcode) return null;
	const existing = await findFoodByBarcode(userId, barcode, dbOverride).catch((err) => {
		Sentry.captureException(err, { level: 'warning' });
		return null;
	});
	const name = existing?.name ?? 'unknown';
	return new ApiError(409, `A food with barcode ${barcode} already exists: "${name}"`);
}

export type { DeleteResult };

export const toFoodInsert = (userId: string, input: FoodCreateInput) => {
	return {
		userId,
		name: input.name,
		brand: input.brand ?? null,
		servingSize: input.servingSize,
		servingUnit: input.servingUnit,
		calories: input.calories,
		protein: input.protein,
		carbs: input.carbs,
		fat: input.fat,
		fiber: input.fiber,
		barcode: input.barcode || null,
		isFavorite: input.isFavorite ?? false,
		rating: input.rating ?? null,
		ratingNote: input.ratingNote ?? null,
		// Open Food Facts quality data
		nutriScore: input.nutriScore ?? null,
		novaGroup: input.novaGroup ?? null,
		additives: input.additives ?? null,
		ingredientsText: input.ingredientsText ?? null,
		imageUrl: input.imageUrl ?? null,
		// All extended nutrients (keys derived from catalog)
		...pickNutrients(input as Record<string, unknown>)
	} as typeof foods.$inferInsert;
};

export type FoodWithLabels = typeof foods.$inferSelect & { labels: string[] };

export const getFood = async (userId: string, id: string) => {
	const db = getDB();
	const [food] = await db
		.select(foodColumnsWithLabels)
		.from(foods)
		.where(and(eq(foods.id, id), eq(foods.userId, userId)));
	return food ? roundNutrition(food) : null;
};

/** Every regular food id of the user, for clients to reconcile deletions (foods are hard-deleted). */
export const listFoodIds = async (userId: string): Promise<string[]> => {
	const rows = await getDB()
		.select({ id: foods.id })
		.from(foods)
		.where(and(eq(foods.userId, userId), eq(foods.kind, 'food')))
		.orderBy(foods.id);
	return rows.map((row) => row.id);
};

const DELTA_DEFAULT_LIMIT = 100;

/**
 * Foods in the order they were last written, resumable by cursor. Keyed on
 * `server_modified_at` (set by a trigger on every write), never on `updated_at`,
 * which is the client's own last-write-wins stamp: an offline edit made last week
 * and synced just now carries an old `updated_at` but is a new change here.
 *
 * Reads one row past the page to know whether another page exists, so no
 * `count(*)` is needed.
 */
const listFoodsDelta = async (
	db: ReturnType<typeof getDB>,
	whereClause: SQL | undefined,
	after: FoodCursor | undefined,
	modifiedSince: string | undefined,
	limit = DELTA_DEFAULT_LIMIT
) => {
	const keyset = after
		? sql`(${foods.serverModifiedAt}, ${foods.id}) > (${after.timestamp}::timestamptz, ${after.id}::uuid)`
		: undefined;
	const since = modifiedSince
		? sql`${foods.serverModifiedAt} > ${modifiedSince}::timestamptz`
		: undefined;
	const rows = await db
		.select({
			...foodColumnsWithLabels,
			cursorTimestamp: sql<string>`to_char(${foods.serverModifiedAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
		})
		.from(foods)
		.where(and(whereClause, keyset, since))
		.orderBy(foods.serverModifiedAt, foods.id)
		.limit(limit + 1);
	const page = rows.slice(0, limit);
	const last = page.at(-1);
	const nextCursor =
		rows.length > limit && last
			? encodeFoodCursor({ timestamp: last.cursorTimestamp, id: last.id })
			: null;
	const items = page.map(({ cursorTimestamp, ...food }) => food);
	return roundNutrition({ items, total: items.length, nextCursor });
};

/** Shorter queries trigram-match too much; substring and label matching cover them. */
const FUZZY_MIN_QUERY_LENGTH = 4;

export const listFoods = async (
	userId: string,
	options?: {
		query?: string;
		limit?: number;
		offset?: number;
		includeSupplements?: boolean;
		/** Only foods carrying fewer than this many labels (1 = unlabelled). */
		minLabels?: number;
		/** @deprecated alias for `minLabels: 1` */
		unlabeled?: boolean;
		/** Delta mode: only foods written after this (server_modified_at, id) position. */
		after?: FoodCursor;
		/** Delta mode: only foods written after this ISO timestamp. */
		modifiedSince?: string;
	}
): Promise<{ items: FoodWithLabels[]; total: number; nextCursor?: string | null }> => {
	const db = getDB();
	const offset = options?.offset ?? 0;
	const query = options?.query?.trim() || undefined;
	const escapedQuery = query?.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
	const pattern = escapedQuery ? `%${escapedQuery}%` : undefined;
	const kindFilter = options?.includeSupplements ? undefined : eq(foods.kind, 'food');

	// Four match tiers, ranked in this order:
	//  1. name substring — what the user typed is (part of) the food's name
	//  2. label — the query, normalized like a label, is one of the food's
	//     English labels, so "bread" finds "Vollkornbrot" whatever its language
	//  3. brand substring — "Coop", "Migros" surface their products
	//  4. trigram similarity on the name — typos and compound-word variants
	// The label tier is what makes a German database searchable in English (and
	// vice versa, once labelled); it sits between name and brand because a label
	// says what the food *is*, while a brand only says who made it.
	const nameMatch = pattern ? ilike(foods.name, pattern) : undefined;
	const brandMatch = pattern ? ilike(foods.brand, pattern) : undefined;
	const queryLabel = query ? normalizeLabel(query) : null;
	const labelMatch = queryLabel
		? exists(
				db
					.select({ one: sql`1` })
					.from(foodLabels)
					.where(and(eq(foodLabels.foodId, foods.id), eq(foodLabels.label, queryLabel)))
			)
		: undefined;
	const fuzzyMatch =
		query && query.length >= FUZZY_MIN_QUERY_LENGTH ? sql`${foods.name} % ${query}` : undefined;
	const matchClause = pattern ? or(nameMatch, labelMatch, brandMatch, fuzzyMatch) : undefined;

	// A labeller needs to find its work without paging the whole database and
	// diffing client-side, so "has fewer than n labels" is a server-side filter.
	const minLabels = options?.minLabels ?? (options?.unlabeled ? 1 : undefined);
	const labelCountFilter =
		minLabels !== undefined
			? sql`(SELECT count(*) FROM ${foodLabels} fl WHERE fl.food_id = ${foods.id}) < ${minLabels}`
			: undefined;
	const whereClause = and(eq(foods.userId, userId), matchClause, kindFilter, labelCountFilter);

	if (options?.after || options?.modifiedSince) {
		return listFoodsDelta(db, whereClause, options.after, options.modifiedSince, options.limit);
	}

	// `foods.id` is the tiebreaker, not decoration: names are not unique, and an
	// offset-paginated client (the account download) skips or repeats rows when
	// equal-name rows come back in a different order between page queries.
	const q = db.select(foodColumnsWithLabels).from(foods).where(whereClause);
	if (pattern && query) {
		const tier = sql`CASE
			WHEN ${nameMatch} THEN 0
			WHEN ${labelMatch ?? sql`false`} THEN 1
			WHEN ${brandMatch} THEN 2
			ELSE 3 END`;
		q.orderBy(tier, desc(sql`similarity(${foods.name}, ${query})`), foods.name, foods.id);
	} else {
		q.orderBy(foods.name, foods.id);
	}
	if (options?.limit !== undefined) q.limit(options.limit);

	const [items, countResult] = await Promise.all([
		q.offset(offset),
		db.select({ total: count() }).from(foods).where(whereClause)
	]);

	return roundNutrition({ items, total: countResult[0]?.total ?? 0 });
};

export const createFood = (
	userId: string,
	payload: unknown,
	dbOverride?: TxOrDb,
	clientEditedAt?: Date | null
): Promise<Result<FoodWithLabels>> =>
	withValidation(foodCreateSchema, payload, async (data) => {
		try {
			const db = dbOverride ?? getDB();
			const [created] = await db
				.insert(foods)
				.values({ ...toFoodInsert(userId, data), updatedAt: lwwStamp(clientEditedAt) })
				.returning();
			if (!created) {
				throw new Error('Failed to create food');
			}
			// A food that was just inserted has no labels beyond what its Open Food
			// Facts categories seed, so the array can be built without a re-read.
			const labels = data.categoriesTags?.length
				? await seedCatalogLabels(db, userId, created.id, data.categoriesTags)
				: [];
			return roundNutrition({ ...created, labels });
		} catch (error) {
			const conflict = await handleBarcodeConflict(error, userId, data.barcode, dbOverride);
			throw conflict ?? error;
		}
	});

type FoodUpdateInput = typeof foodUpdateSchema._output;

export const toFoodUpdate = (input: FoodUpdateInput) => {
	// Input-only: derived into food_labels, never a column on foods.
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	const { categoriesTags, ...update } = input;
	if (input.barcode !== undefined) update.barcode = input.barcode || null;
	return update;
};

const offCheckedAtAfterBarcodeChange = (barcode: string | null) =>
	sql`CASE WHEN ${foods.barcode} IS NOT DISTINCT FROM ${barcode} THEN ${foods.offCheckedAt} END`;

export type FoodServerWrite = {
	offCheckedAt?: Date;
	where?: SQL;
	keepUpdatedAt?: boolean;
	tx?: TxOrDb;
};

export const updateFood = (
	userId: string,
	id: string,
	payload: unknown,
	clientEditedAt?: Date | null,
	server: FoodServerWrite = {}
): Promise<Result<FoodWithLabels | undefined>> =>
	withValidation(foodUpdateSchema, payload, async (data) => {
		try {
			const db = server.tx ?? getDB();
			const [previous] =
				data.imageUrl !== undefined
					? await db
							.select({ imageUrl: foods.imageUrl })
							.from(foods)
							.where(and(eq(foods.id, id), eq(foods.userId, userId)))
					: [];
			const update = toFoodUpdate(data);
			const offCheckedAt =
				server.offCheckedAt ??
				(update.barcode !== undefined
					? offCheckedAtAfterBarcodeChange(update.barcode ?? null)
					: undefined);
			const [updated] = await db
				.update(foods)
				.set({
					...update,
					offCheckedAt,
					updatedAt: server.keepUpdatedAt ? undefined : lwwStamp(clientEditedAt)
				})
				.where(
					and(
						eq(foods.id, id),
						eq(foods.userId, userId),
						lwwGuard(foods.updatedAt, clientEditedAt),
						server.where
					)
				)
				.returning(foodColumnsWithLabels);
			// Only once the write actually landed, and only when the image really
			// changed — an LWW-rejected update leaves the old URL in place.
			if (updated && previous?.imageUrl && previous.imageUrl !== updated.imageUrl) {
				await unlinkUpload(previous.imageUrl, userId);
			}
			// "Enrich from Open Food Facts" is an update, so it seeds too; the
			// returned array is the one the client will cache, so merge the seeds in.
			if (updated && data.categoriesTags?.length) {
				const seeded = await seedCatalogLabels(db, userId, id, data.categoriesTags);
				updated.labels = [...new Set([...updated.labels, ...seeded])].sort();
			}
			return updated ? roundNutrition(updated) : updated;
		} catch (error) {
			const conflict = await handleBarcodeConflict(error, userId, data.barcode);
			throw conflict ?? error;
		}
	});

const otherIngredients = aliasedTable(recipeIngredients, 'other_ingredients');

/**
 * The user's recipes for which this food is the only ingredient (every
 * ingredient row of the recipe is this food). Deleting the food would leave
 * such a recipe empty, and a recipe must always have an ingredient.
 */
export const findLastIngredientRecipes = (
	db: TxOrDb,
	userId: string,
	foodId: string
): Promise<{ id: string; name: string }[]> =>
	db
		.selectDistinct({ id: recipes.id, name: recipes.name })
		.from(recipes)
		.innerJoin(recipeIngredients, eq(recipeIngredients.recipeId, recipes.id))
		.where(
			and(
				eq(recipes.userId, userId),
				eq(recipeIngredients.foodId, foodId),
				notExists(
					db
						.select({ one: sql`1` })
						.from(otherIngredients)
						.where(
							and(eq(otherIngredients.recipeId, recipes.id), ne(otherIngredients.foodId, foodId))
						)
				)
			)
		)
		.orderBy(recipes.name);

export const deleteFood = async (
	userId: string,
	id: string,
	force = false
): Promise<DeleteResult> => {
	const db = getDB();

	const result = await db.transaction(async (tx) => {
		const [entries, ingredients, supplementIngs, lastIngredientRecipes] = await Promise.all([
			tx
				.select({ count: count() })
				.from(foodEntries)
				.where(and(eq(foodEntries.foodId, id), eq(foodEntries.userId, userId))),
			tx
				.select({ count: count(), recipeCount: countDistinct(recipeIngredients.recipeId) })
				.from(recipeIngredients)
				.innerJoin(recipes, eq(recipes.id, recipeIngredients.recipeId))
				.where(and(eq(recipeIngredients.foodId, id), eq(recipes.userId, userId))),
			tx
				.select({ count: count() })
				.from(supplementIngredients)
				.innerJoin(supplements, eq(supplements.id, supplementIngredients.supplementId))
				.where(and(eq(supplementIngredients.foodId, id), eq(supplements.userId, userId))),
			findLastIngredientRecipes(tx, userId, id)
		]);
		const entryCount = entries[0].count;
		const ingredientCount = ingredients[0].count;
		const recipeCount = ingredients[0].recipeCount;
		const supplementIngredientCount = supplementIngs[0].count;

		// Supplement ingredients use ON DELETE RESTRICT on foodId, so they would
		// block a hard delete at the DB level. Surface that as a blocked result
		// and require the user to unlink via the supplement UI — `force` does
		// not override this (we'd leave dangling supplements otherwise).
		if (supplementIngredientCount > 0) {
			return {
				deleted: {
					blocked: true,
					entryCount,
					ingredientCount,
					recipeCount,
					supplementIngredientCount,
					...(lastIngredientRecipes.length > 0 && { lastIngredientRecipes })
				} as DeleteResult,
				imageUrl: null
			};
		}

		// Same for the last ingredient of a recipe: `force` removes a food from
		// recipes that keep other ingredients, never one that would end up empty.
		if (lastIngredientRecipes.length > 0) {
			return {
				deleted: {
					blocked: true,
					entryCount,
					ingredientCount,
					recipeCount,
					lastIngredientRecipes
				} as DeleteResult,
				imageUrl: null
			};
		}

		if ((entryCount > 0 || ingredientCount > 0) && !force) {
			return {
				deleted: { blocked: true, entryCount, ingredientCount, recipeCount } as DeleteResult,
				imageUrl: null
			};
		}

		if (entryCount > 0) {
			await tx
				.delete(foodEntries)
				.where(and(eq(foodEntries.foodId, id), eq(foodEntries.userId, userId)));
		}
		const [deleted] = await tx
			.delete(foods)
			.where(and(eq(foods.id, id), eq(foods.userId, userId)))
			.returning({ imageUrl: foods.imageUrl });

		return { deleted: { blocked: false } as DeleteResult, imageUrl: deleted?.imageUrl ?? null };
	});

	// After commit, so a rolled-back delete never destroys the file.
	if (!result.deleted.blocked) await unlinkUpload(result.imageUrl, userId);
	return result.deleted;
};

export const findFoodByBarcode = async (userId: string, barcode: string, dbOverride?: TxOrDb) => {
	const db = dbOverride ?? getDB();
	const [food] = await db
		.select(foodColumnsWithLabels)
		.from(foods)
		.where(and(eq(foods.userId, userId), eq(foods.barcode, barcode)));
	return food ?? null;
};

export const listRecentFoods = async (userId: string, limit = 25) => {
	const db = getDB();
	// One row per food: the most recently logged entry. DISTINCT ON keeps the
	// first row per food_id given the ORDER BY, so ordering by created_at DESC
	// within each food yields its latest entry (and its servings).
	const recentSq = db
		.selectDistinctOn([foodEntries.foodId], {
			foodId: foodEntries.foodId,
			lastUsed: foodEntries.createdAt,
			lastServings: foodEntries.servings
		})
		.from(foodEntries)
		.where(and(eq(foodEntries.userId, userId), isNotNull(foodEntries.foodId)))
		.orderBy(foodEntries.foodId, desc(foodEntries.createdAt))
		.as('recent');

	const rows = await db
		.select({
			...getTableColumns(foods),
			lastServings: recentSq.lastServings,
			lastUsedAt: recentSq.lastUsed,
			// How often the food was logged overall — the signal that separates a
			// staple from something tried once, which a "log again" list lives on.
			logCount: sql<number>`(
				SELECT count(*)::int FROM ${foodEntries} fe
				WHERE fe.food_id = ${foods.id} AND fe.user_id = ${foods.userId}
			)`
		})
		.from(foods)
		.innerJoin(recentSq, eq(foods.id, recentSq.foodId))
		.where(and(eq(foods.userId, userId), eq(foods.kind, 'food')))
		.orderBy(desc(recentSq.lastUsed))
		.limit(limit);
	return roundNutrition(rows);
};

export type BrandStat = { brand: string; count: number };

/**
 * Distinct brands of the user's foods with how many foods carry each one.
 * Spellings are grouped case- and whitespace-insensitively ("Migros" and
 * "migros " are one brand) and shown in their most common spelling.
 */
export const listFoodBrands = async (userId: string): Promise<BrandStat[]> => {
	const db = getDB();
	const key = sql`lower(btrim(${foods.brand}))`;
	const rows = await db
		.select({
			brand: sql<string>`mode() WITHIN GROUP (ORDER BY btrim(${foods.brand}))`,
			count: count()
		})
		.from(foods)
		.where(
			and(
				eq(foods.userId, userId),
				eq(foods.kind, 'food'),
				isNotNull(foods.brand),
				sql`btrim(${foods.brand}) <> ''`
			)
		)
		.groupBy(key)
		.orderBy(desc(count()), key);
	return rows.map((row) => ({ brand: row.brand, count: Number(row.count) }));
};
