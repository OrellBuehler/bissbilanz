// What the functions no route calls yet answer on the rows of
// internal/foods/testdata/noroute.sql. It needs an empty database of its own:
//   DATABASE_URL=$(devdb foods_vectors) bun --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/foods-db.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { getDB, runMigrations } from '$lib/server/db';
import { createEntry, listEntriesByDateRange } from '$lib/server/entries';
import { expandIncludedRecipes, listRecipeIngredientNames } from '$lib/server/recipes';
import { importFoods } from '$lib/server/food-bulk';
import { foodCreateSchema } from '$lib/server/validation/foods';

const testdata = join(import.meta.dir, '../../internal/foods/testdata');
await runMigrations();
await getDB().execute(sql.raw(readFileSync(join(testdata, 'noroute.sql'), 'utf8')));

const me = '00000000-0000-4000-8000-000000000001';
const [dough, mash, theirs] = [1, 2, 3].map((n) => `20000000-0000-4000-8000-00000000000${n}`);

const answer = async (run: () => Promise<unknown>) => {
	try {
		return await run();
	} catch (error) {
		return { error: (error as Error).message };
	}
};

const results: Record<string, unknown> = {
	range: await listEntriesByDateRange(me, '2026-03-01', '2026-03-03'),
	eaten: await listEntriesByDateRange(me, '2026-03-01', '2026-03-03', { eatenOnly: true }),
	noRange: await listEntriesByDateRange(me, '2026-04-01', '2026-03-01'),
	names: Object.fromEntries(await listRecipeIngredientNames(me, [mash, dough, theirs])),
	noNames: Object.fromEntries(await listRecipeIngredientNames(me, []))
};

const includes = {
	servings: [{ recipeId: dough, servings: 2 }],
	grams: [{ recipeId: dough, grams: 250 }],
	both: [{ recipeId: dough, servings: 1, grams: 70 }],
	two: [
		{ recipeId: mash, servings: 0.001 },
		{ recipeId: dough, servings: 1 }
	],
	nothing: [],
	noAmount: [{ recipeId: dough }],
	zero: [{ recipeId: dough, grams: 0 }],
	noWeight: [{ recipeId: mash, grams: 10 }],
	foreign: [{ recipeId: theirs, servings: 1 }]
};
for (const [name, list] of Object.entries(includes)) {
	results[name] = await answer(() => expandIncludedRecipes(me, list));
}

const entry = {
	quickCalories: 1,
	mealType: 'lunch',
	servings: 1,
	date: '2026-05-01',
	eatenAt: '2026-05-01T10:00:00Z'
};
const create = async (userId: string, id: string, servings: number) => {
	const result = await createEntry(userId, { ...entry, servings }, null, { id });
	return result.success
		? { id: result.data.id, servings: result.data.servings }
		: { error: (result.error as Error).message };
};
const minted = '40000000-0000-4000-8000-0000000000aa';
results.minted = await create(me, minted, 1);
results.retried = await create(me, minted, 2);
results.taken = await create('00000000-0000-4000-8000-000000000002', minted, 3);

const imports = JSON.parse(readFileSync(join(testdata, 'noroute-import.json'), 'utf8'));
const generated = ['id', 'userId', 'createdAt', 'updatedAt', 'serverModifiedAt'];
for (const [name, rows] of Object.entries(imports as Record<string, unknown[]>)) {
	const outcome = await answer(async () => {
		const { foods, skipped } = await importFoods(
			'00000000-0000-4000-8000-000000000003',
			rows.map((row) => foodCreateSchema.parse(row))
		);
		return {
			foods: foods
				.map((food) =>
					Object.fromEntries(Object.entries(food).filter(([key]) => !generated.includes(key)))
				)
				.sort((a, b) => String(a.name).localeCompare(String(b.name), 'en')),
			skipped
		};
	});
	// The drivers word a refused statement differently.
	results[name] = 'error' in (outcome as object) ? { error: true } : outcome;
}

writeFileSync(join(testdata, 'noroute.json'), JSON.stringify(results));
console.log(Object.keys(results).join(' '));
process.exit(0);
