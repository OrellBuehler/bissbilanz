import { beforeEach, describe, expect, test, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { createMockDB } from '../helpers/mock-db';

const { db, queueResults, reset, getCalls } = createMockDB();

vi.mock('$lib/server/db', () => ({ getDB: () => db }));

const { countEnrichmentCandidates, enrichmentCandidate, nextEnrichmentCandidates } =
	await import('$lib/server/food-enrichment/candidates');
const { SWISS_EXTENDED_KEYS } = await import('$lib/server/swiss-foods/mapping');

const render = (value: SQL) => new PgDialect().sqlToQuery(value);

beforeEach(() => reset());

describe('enrichmentCandidate', () => {
	test('is a regular food of the user due for Open Food Facts or the Swiss database', () => {
		const { sql, params } = render(enrichmentCandidate('user-1'));
		expect(sql).toMatch(/^\("foods"\."user_id" = \$1 and "foods"\."kind" = \$2 and \(\(/);
		expect(sql).toContain(
			'("foods"."barcode" ~ \'\\S\'' +
				' and ("foods"."nutri_score" is null or "foods"."nova_group" is null' +
				' or coalesce("foods"."ingredients_text", \'\') !~ \'\\S\')' +
				' and ("foods"."off_checked_at" is null' +
				' or "foods"."off_checked_at" < now() - interval \'30 days\'))'
		);
		expect(sql).toContain(
			'(coalesce("foods"."barcode", \'\') !~ \'\\S\'' +
				' and (coalesce("foods"."brand", \'\') !~ \'\\S\' or btrim("foods"."brand") in ($3, $4))' +
				' and "foods"."serving_unit" in ($5, $6, $7, $8) and "foods"."serving_size" > $9'
		);
		expect(sql).toContain(
			'not exists (select 1 from "swiss_food_matches" where "swiss_food_matches"."food_id" = "foods"."id"' +
				' and ("swiss_food_matches"."swiss_food_id" is not null' +
				' or btrim("foods"."brand") in ($10, $11)' +
				' or "swiss_food_matches"."checked_at" > now() - interval \'30 days\'))'
		);
		const sources = ['Swiss Food Composition Database, FSVO', 'Schweizer Nährwertdatenbank, BLV'];
		expect(params).toEqual(['user-1', 'food', ...sources, 'g', 'kg', 'oz', 'lb', 0, ...sources]);
	});

	test('a generic food is due while it lacks a nutrient the Swiss records carry', () => {
		const { sql } = render(enrichmentCandidate('user-1'));
		for (const column of ['"foods"."vitamin_b12" is null', '"foods"."omega3" is null']) {
			expect(sql).toContain(column);
		}
		expect(sql).not.toContain('"foods"."caffeine" is null');
		expect(sql.match(/"foods"\."[a-z0-9_]+" is null/g)).toHaveLength(
			SWISS_EXTENDED_KEYS.length + 3
		);
	});
});

describe('countEnrichmentCandidates', () => {
	test('counts with the shared predicate, split by the lookup each food is due for', async () => {
		queueResults([[{ total: 7, barcode: '4', swiss: 3 }]]);
		expect(await countEnrichmentCandidates('user-1')).toEqual({
			candidates: 7,
			barcodeCandidates: 4,
			swissCandidates: 3
		});
		const where = getCalls().find((call) => call.method === 'where');
		expect(render(where!.args[0]).sql).toBe(render(enrichmentCandidate('user-1')).sql);
		const [fields] = getCalls().find((call) => call.method === 'select')!.args;
		expect(render(fields.barcode).sql).toMatch(
			/^count\(\*\) filter \(where \("foods"\."barcode" ~/
		);
		expect(render(fields.swiss).sql).toMatch(
			/^count\(\*\) filter \(where \(coalesce\("foods"\."barcode", ''\) !~/
		);
	});

	test('is zero without rows', async () => {
		queueResults([[]]);
		expect(await countEnrichmentCandidates('user-1')).toEqual({
			candidates: 0,
			barcodeCandidates: 0,
			swissCandidates: 0
		});
	});
});

describe('nextEnrichmentCandidates', () => {
	test('pages by id after the cursor and says which lookups each food is due for', async () => {
		queueResults([
			[
				{ id: 'b', barcode: '4000000000000', off: true, swiss: false },
				{ id: 'c', barcode: null, off: false, swiss: true }
			]
		]);
		expect(await nextEnrichmentCandidates('user-1', 'a', 25)).toEqual([
			{ id: 'b', barcode: '4000000000000', off: true, swiss: false },
			{ id: 'c', barcode: '', off: false, swiss: true }
		]);
		const where = render(getCalls().find((call) => call.method === 'where')!.args[0]);
		expect(where.sql).toContain('"foods"."id" > $12');
		expect(where.params.at(-1)).toBe('a');
		expect(getCalls().find((call) => call.method === 'limit')!.args).toEqual([25]);
	});

	test('starts from the beginning without a cursor', async () => {
		queueResults([[{ id: 'a', barcode: null, off: null, swiss: null }]]);
		expect(await nextEnrichmentCandidates('user-1', null, 25)).toEqual([
			{ id: 'a', barcode: '', off: false, swiss: false }
		]);
		const where = render(getCalls().find((call) => call.method === 'where')!.args[0]);
		expect(where.sql).not.toContain('"foods"."id" >');
	});
});
