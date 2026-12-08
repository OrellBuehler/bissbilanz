import { and, count, eq, gt, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { getDB } from '$lib/server/db';
import { nutrientColumn } from '$lib/server/nutrient-columns';
import { foods, swissFoodMatches } from '$lib/server/schema';
import { SWISS_SOURCE_NAMES } from '$lib/server/swiss-foods';
import { SWISS_EXTENDED_KEYS } from '$lib/server/swiss-foods/mapping';

export const OFF_RECHECK_DAYS = 30;
export const SWISS_RECHECK_DAYS = 30;

const olderThan = (days: number) => sql.raw(`interval '${days} days'`);

/** A barcode food that lacks Open Food Facts quality data and was not looked up lately. */
const offDue = (): SQL =>
	and(
		sql`${foods.barcode} ~ '\\S'`,
		or(
			isNull(foods.nutriScore),
			isNull(foods.novaGroup),
			sql`coalesce(${foods.ingredientsText}, '') !~ '\\S'`
		),
		or(
			isNull(foods.offCheckedAt),
			sql`${foods.offCheckedAt} < now() - ${olderThan(OFF_RECHECK_DAYS)}`
		)
	) as SQL;

const swissBrand = () => inArray(sql`btrim(${foods.brand})`, Object.values(SWISS_SOURCE_NAMES));

/**
 * A generic food (no barcode; no brand, or the Swiss database as its source)
 * served by weight that lacks a nutrient Swiss records carry. Mirrors
 * `isSwissCandidate`. A food compared without a match is compared again after
 * 30 days; one that took values from a Swiss record, or carries the database
 * as its brand (adopted), is compared once.
 */
const swissDue = (): SQL =>
	and(
		sql`coalesce(${foods.barcode}, '') !~ '\\S'`,
		or(sql`coalesce(${foods.brand}, '') !~ '\\S'`, swissBrand()),
		inArray(foods.servingUnit, ['g', 'kg', 'oz', 'lb']),
		gt(foods.servingSize, 0),
		or(...SWISS_EXTENDED_KEYS.map((key) => isNull(nutrientColumn(foods, key)))),
		sql`not exists (select 1 from ${swissFoodMatches} where ${swissFoodMatches.foodId} = ${foods.id} and (${swissFoodMatches.swissFoodId} is not null or ${swissBrand()} or ${swissFoodMatches.checkedAt} > now() - ${olderThan(SWISS_RECHECK_DAYS)}))`
	) as SQL;

export const enrichmentCandidate = (userId: string): SQL =>
	and(eq(foods.userId, userId), eq(foods.kind, 'food'), or(offDue(), swissDue())) as SQL;

export type EnrichmentCandidateCounts = {
	candidates: number;
	/** Due for Open Food Facts: foods with a barcode. */
	barcodeCandidates: number;
	/** Due for the Swiss Food Composition Database: generic foods without a barcode. */
	swissCandidates: number;
};

export async function countEnrichmentCandidates(
	userId: string
): Promise<EnrichmentCandidateCounts> {
	const [row] = await getDB()
		.select({
			total: count(),
			barcode: sql<number>`count(*) filter (where ${offDue()})`,
			swiss: sql<number>`count(*) filter (where ${swissDue()})`
		})
		.from(foods)
		.where(enrichmentCandidate(userId));
	return {
		candidates: Number(row?.total ?? 0),
		barcodeCandidates: Number(row?.barcode ?? 0),
		swissCandidates: Number(row?.swiss ?? 0)
	};
}

/** `off` and `swiss` say which lookups the food is due for. */
export type EnrichmentCandidate = { id: string; barcode: string; off: boolean; swiss: boolean };

export async function nextEnrichmentCandidates(
	userId: string,
	after: string | null,
	limit: number
): Promise<EnrichmentCandidate[]> {
	const rows = await getDB()
		.select({
			id: foods.id,
			barcode: foods.barcode,
			off: sql<boolean>`coalesce(${offDue()}, false)`,
			swiss: sql<boolean>`coalesce(${swissDue()}, false)`
		})
		.from(foods)
		.where(and(enrichmentCandidate(userId), after ? gt(foods.id, after) : undefined))
		.orderBy(foods.id)
		.limit(limit);
	return rows.map((row) => ({
		id: row.id,
		barcode: row.barcode ?? '',
		off: row.off === true,
		swiss: row.swiss === true
	}));
}
