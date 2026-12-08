import { eq, sql } from 'drizzle-orm';
import { getDB } from '$lib/server/db';
import { unwrapResult } from '$lib/server/errors';
import { updateFood, type FoodWithLabels } from '$lib/server/foods';
import { foods, users } from '$lib/server/schema';
import {
	swissFoodService,
	swissLang,
	type SwissFoodService,
	type SwissLang
} from '$lib/server/swiss-foods';
import { recordSwissMatch } from '$lib/server/swiss-foods/adopt';
import {
	isSwissCandidate,
	mergeSwissNutrients,
	pickSwissMatch,
	swissNameCandidates,
	swissServingScale
} from '$lib/server/swiss-foods/match';
import { readVersioned } from './enrich';

/** The language the user's foods are named in: their app language. */
export async function userSwissLang(userId: string): Promise<SwissLang> {
	const [row] = await getDB()
		.select({ locale: users.locale })
		.from(users)
		.where(eq(users.id, userId));
	return swissLang(row?.locale);
}

const MAX_WRITE_ATTEMPTS = 3;
// Records loaded per food: the best name matches, enough for the tie rule.
const MAX_RECORDS = 4;

export type SwissEnrichOutcome =
	| { status: 'updated'; food: FoodWithLabels }
	| { status: 'unchanged' | 'not_found' | 'unavailable' | 'skipped' | 'gone' };

/**
 * Fills the extended nutrients a generic food lacks from the Swiss Food
 * Composition Database: only from a confident match (`pickSwissMatch`), only
 * where the food has no value, without moving its edit clock. The comparison
 * is recorded in `swiss_food_matches`, with the Swiss food it took values
 * from; nothing is recorded while the database cannot be reached, so the next
 * run asks again.
 */
export async function enrichFromSwiss(
	userId: string,
	foodId: string,
	lang: SwissLang,
	service: SwissFoodService = swissFoodService
): Promise<SwissEnrichOutcome> {
	const food = await readVersioned(userId, foodId);
	if (!food) return { status: 'gone' };
	if (!isSwissCandidate(food)) {
		await recordSwissMatch(foodId, null);
		return { status: 'not_found' };
	}
	// The run's lookups have a budget of their own, apart from the user's searches.
	const options = { userId: `enrich:${userId}` };
	const found = await service.hits(food.name, lang, options);
	if (found.unavailable) return { status: 'unavailable' };
	const wanted = swissNameCandidates(food.name, found.hits).slice(0, MAX_RECORDS);
	const loaded = await service.records(wanted, lang, options);
	if (loaded.unavailable) return { status: 'unavailable' };

	let current = food;
	for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
		if (attempt > 0) {
			const next = await readVersioned(userId, foodId);
			if (!next) return { status: 'gone' };
			if (next.name !== food.name) return { status: 'skipped' };
			current = next;
		}
		const record = pickSwissMatch(current, loaded.foods);
		if (!record) {
			await recordSwissMatch(foodId, null);
			return { status: 'not_found' };
		}
		const patch = mergeSwissNutrients(current, record, swissServingScale(current)!);
		if (Object.keys(patch).length === 0) {
			await recordSwissMatch(foodId, record.foodId);
			return { status: 'unchanged' };
		}
		const updated = unwrapResult(
			await updateFood(userId, foodId, patch, null, {
				where: sql`${foods.serverModifiedAt} = ${current.version}::timestamptz`,
				keepUpdatedAt: true
			})
		);
		if (updated) {
			await recordSwissMatch(foodId, record.foodId);
			return { status: 'updated', food: updated };
		}
	}
	return { status: 'skipped' };
}
