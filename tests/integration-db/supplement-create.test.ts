import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { closeTestDB, createTestDatabase, dropTestDatabase, runTestMigrations } from './helpers';
import * as schema from '$lib/server/schema';

const DB_NAME = 'test_supplement_create';
let dbUrl: string;
let client: ReturnType<typeof postgres>;

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	client = postgres(dbUrl, { max: 2 });
	const db = drizzle(client, { schema });
	vi.doMock('$lib/server/db', () => ({
		...schema,
		getDB: () => db,
		withDbRetry: <T>(fn: () => Promise<T>) => fn()
	}));
});

afterAll(async () => {
	await client.end({ timeout: 1 });
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

describe('creating more supplements at once than there are connections', () => {
	it('answers every one of them', async () => {
		const { getDB } = await import('$lib/server/db');
		const { createSupplement } = await import('$lib/server/supplements');
		const [user] = await getDB()
			.insert(schema.users)
			.values({ infomaniakSub: 'supplement-create' })
			.returning();

		const results = await Promise.all(
			Array.from({ length: 6 }, (_, index) =>
				createSupplement(user.id, {
					name: `Pill ${index}`,
					scheduleType: 'daily',
					ingredients: [
						{
							food: {
								name: `Pill ${index}`,
								servingSize: 1,
								servingUnit: 'g',
								calories: 0,
								protein: 0,
								carbs: 0,
								fat: 0,
								fiber: 0
							}
						}
					]
				})
			)
		);
		expect(results.every((result) => result.success)).toBe(true);
		expect(await getDB().select().from(schema.supplements)).toHaveLength(6);
	}, 15_000);
});
