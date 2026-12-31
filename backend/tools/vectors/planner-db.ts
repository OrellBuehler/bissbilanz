// What the functions only the MCP tools call answer on the rows of
// internal/planner/testdata/noroute.sql, step by step, and the rows they leave behind. It needs an
// empty database of its own:
//   DATABASE_URL=$(devdb planner_vectors) bun --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/planner-db.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { getDB, runMigrations } from '$lib/server/db';
import { listPlannedMealsWithLeftovers, planMeals, updatePlannedMeal } from '$lib/server/meal-plan';
import { addShoppingItems, buildShoppingList, editShoppingItem } from '$lib/server/shopping-list';
import { getShoppingList } from '$lib/server/shopping';

const testdata = join(import.meta.dir, '../../internal/planner/testdata');
await runMigrations();
await getDB().execute(sql.raw(readFileSync(join(testdata, 'noroute.sql'), 'utf8')));

const me = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const meal = (n: number) => `50000000-0000-4000-8000-00000000000${n}`;
const item = (n: number) => `60000000-0000-4000-8000-00000000000${n}`;
const food = (n: number) => `10000000-0000-4000-8000-00000000000${n}`;
const recipe = (n: number) => `20000000-0000-4000-8000-00000000000${n}`;

type Step = [string, string, ...unknown[]];
const steps: Step[] = JSON.parse(
	readFileSync(join(testdata, 'steps.json'), 'utf8')
		.replace(/"me"/g, `"${me}"`)
		.replace(/"other"/g, `"${other}"`)
		.replace(/"meal(\d)"/g, (_, n) => `"${meal(+n)}"`)
		.replace(/"item(\d)"/g, (_, n) => `"${item(+n)}"`)
		.replace(/"food(\d)"/g, (_, n) => `"${food(+n)}"`)
		.replace(/"recipe(\d)"/g, (_, n) => `"${recipe(+n)}"`)
);

const unwrap = (result: any) => {
	if (result === undefined || result === null || !('success' in result)) return result;
	if (result.success) return result.data ?? null;
	return { error: result.error.message, status: result.error.status };
};

const run: Record<string, (user: string, ...args: any[]) => Promise<unknown>> = {
	plan: async (user, meals) => unwrap(await planMeals(user, meals)),
	update: async (user, id, payload, editedAt) =>
		unwrap(await updatePlannedMeal(user, id, payload, editedAt ? new Date(editedAt) : null)),
	list: (user, from, to) => listPlannedMealsWithLeftovers(user, from, to),
	build: (user, period) => buildShoppingList(user, period),
	add: async (user, texts) => unwrap(await addShoppingItems(user, texts)),
	edit: async (user, id, patch) => unwrap(await editShoppingItem(user, id, patch)),
	shopping: (user) => getShoppingList(user),
	sql: async (_, text) => {
		await getDB().execute(sql.raw(text));
		return null;
	}
};

const results: unknown[] = [];
for (const [name, user, ...args] of steps) results.push((await run[name](user, ...args)) ?? null);

writeFileSync(join(testdata, 'noroute.json'), JSON.stringify(results));
console.log(results.length);
process.exit(0);
