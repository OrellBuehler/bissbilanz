// The Drizzle side of the tests of backend/internal/db.
// Usage: bun backend/tools/db-drizzle.ts <database url> <command> [argument]
import { and, eq, getTableName, inArray, is, sql } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from '../../src/lib/server/schema';

const [url, command, argument] = process.argv.slice(2);
const client = postgres(url, { max: 1, onnotice: () => {} });
const db = drizzle(client);

const tables = Object.values(schema).filter((value) => is(value, PgTable)) as PgTable[];

async function read() {
	const out: Record<string, unknown[]> = {};
	for (const table of tables) {
		const columns = getTableConfig(table).columns;
		const order = columns.map((c) => sql`${c}::text`);
		out[getTableName(table)] = await db
			.select()
			.from(table)
			.orderBy(...order);
	}
	return out;
}

async function write() {
	const id = argument;
	const when = new Date('2024-03-04T05:06:07.089Z');
	await db.insert(schema.users).values({ id, name: 'Drizzle \ud800 ü 😀', createdAt: when });
	await db.insert(schema.foods).values({
		userId: id,
		name: 'back\\slash "quote"',
		servingSize: 0.1,
		servingUnit: 'fl_oz',
		calories: 1234.567,
		protein: 1e-7,
		carbs: 3.4e38,
		fat: 0,
		fiber: 1 / 3,
		additives: ['a,b', '"c"', 'd\\e', '{f}', '', 'NULL', ' g '],
		isFavorite: true,
		rating: 5,
		createdAt: new Date('1900-01-01T00:00:00.001Z'),
		updatedAt: new Date('9999-12-31T23:59:59.999Z')
	});
	await db.insert(schema.foodEntries).values({
		userId: id,
		date: '0001-01-01',
		mealType: 'Lunch',
		servings: 2,
		quickCalories: 1,
		quickNutrients: {
			b: 1,
			'10': 2,
			'2': 0.1,
			ü: 1e-7,
			a: null as never,
			nested: { z: [null, {}, []] } as never
		}
	});
	await db.insert(schema.appSettings).values([
		{ key: 'string', value: '123' },
		{ key: 'text', value: 'plain' },
		{ key: 'number', value: 3.4e38 },
		{ key: 'bool', value: false }
	]);
	await db.insert(schema.userPreferences).values({ userId: id });
	await db
		.insert(schema.totpCredentials)
		.values({ userId: id, secret: 's', lastUsedStep: 2 ** 40 });
	await db.insert(schema.claudeAccess).values({ userId: id, monthlyBudgetUsd: 12.3 });
	await db.insert(schema.supplements).values({
		userId: id,
		name: 'D3',
		scheduleType: 'weekly',
		scheduleDays: [0, 6],
		reminderTimes: []
	});
}

// Statements whose SQL the Go builders have to reproduce.
function statements() {
	const id = '00000000-0000-0000-0000-000000000001';
	const when = new Date('2024-03-04T05:06:07.089Z');
	const queries = [
		db
			.insert(schema.foods)
			.values([
				{
					userId: id,
					name: 'a',
					brand: null,
					servingSize: 0.1,
					servingUnit: 'g',
					calories: 1e-7,
					protein: 3.4e38,
					carbs: 1,
					fat: 2,
					fiber: 3,
					additives: ['a "b"', 'c\\d'],
					createdAt: when
				},
				{
					id,
					userId: id,
					name: 'b',
					servingSize: 1,
					servingUnit: 'ml',
					calories: 1,
					protein: 1,
					carbs: 1,
					fat: 1,
					fiber: 1,
					isFavorite: false,
					brand: undefined,
					updatedAt: sql`now()`
				}
			])
			.returning(),
		db
			.insert(schema.userPreferences)
			.values({ userId: id, customNutrientReferences: { iron: 8, '2': 1 }, waterGoalMl: 5 })
			.onConflictDoUpdate({
				target: schema.userPreferences.userId,
				set: { waterGoalMl: 5, updatedAt: when, biologicalSex: null, timeZone: undefined }
			}),
		db
			.update(schema.foods)
			.set({
				updatedAt: when,
				name: 'n',
				brand: null,
				rating: undefined,
				additives: [],
				calories: sql`${schema.foods.calories} + ${1.5}`
			})
			.where(and(eq(schema.foods.id, id), inArray(schema.foods.userId, [id, id]))),
		db.insert(schema.appSettings).values({ key: 'k', value: 'v' }).onConflictDoNothing()
	];
	return queries.map((query) => query.toSQL());
}

const commands: Record<string, () => unknown> = {
	migrate: () => migrate(db, { migrationsFolder: argument }),
	read,
	write,
	statements,
	dates: () =>
		(JSON.parse(argument) as string[]).map((text) => {
			const date = new Date(text);
			return Number.isNaN(date.getTime()) ? null : date.toISOString();
		})
};

const result = await commands[command]();
if (command !== 'migrate' && command !== 'write') process.stdout.write(JSON.stringify(result));
await client.end();
