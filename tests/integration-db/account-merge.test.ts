import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, asc, eq, getTableName, is, sql } from 'drizzle-orm';
import { getTableConfig, PgTable, type PgColumn } from 'drizzle-orm/pg-core';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations
} from './helpers';
import { ids, seedSyncWorld } from './sync-fixtures-seed';
import * as t from '$lib/server/schema';
import { totpCode, totpStep } from '$lib/server/local-auth/totp';
import type { MergePreference } from '$lib/sign-in/merge';

const DB_NAME = 'test_account_merge';
const ORIGIN = 'https://food.example.com';

const config = vi.hoisted(() => ({
	localAccounts: { enabled: true, signup: true },
	signup: { allowedEmails: null },
	session: { secret: 'test-secret-32-bytes-long-string!' },
	app: { url: 'https://food.example.com', secureCookies: true },
	google: { clientId: 'id', clientSecret: 'secret' },
	infomaniak: {},
	apple: { clientId: 'id', teamId: 'team', keyId: 'key', privateKey: 'pem' }
}));
const notifyWidgetChange = vi.hoisted(() => vi.fn());
const provider = vi.hoisted(() => ({ sub: 'other-google' }));

let dbUrl: string;
const db = () => getTestDB(dbUrl);

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	const testDb = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', async () => {
		const schema = await vi.importActual<typeof import('$lib/server/schema')>('$lib/server/schema');
		return { getDB: () => testDb, ...schema };
	});
	vi.doMock('$lib/server/env', () => ({ config }));
	vi.doMock('$lib/server/client-ip', () => ({ getRequestIp: () => '203.0.113.9' }));
	vi.doMock('$lib/server/rate-limit', () => ({ rateLimit: () => undefined }));
	vi.doMock('$lib/server/widgets/notify', () => ({ notifyWidgetChange }));
	vi.doMock('$lib/server/oidc', async (original) => ({
		...(await original<typeof import('$lib/server/oidc')>()),
		exchangeCodeForTokens: async () => ({ id_token: 'id', access_token: 'at' }),
		fetchUserInfo: async () => undefined
	}));
	vi.doMock('$lib/server/oidc-jwt', () => ({ verifyIdToken: async () => provider }));
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

beforeEach(async () => {
	const { deleteAccount } = await import('$lib/server/account');
	for (const { id } of await db().select({ id: t.users.id }).from(t.users)) await deleteAccount(id);
	for (const table of [
		t.catalogDatasets,
		t.oauthClients,
		t.adminAuditLog,
		t.claudeUsage,
		t.appSettings
	]) {
		await db().delete(table);
	}
	notifyWidgetChange.mockClear();
});

const merge = async (keptId: string, goneId: string, prefer: MergePreference = 'this') => {
	const { mergeAccounts } = await import('$lib/server/account-merge');
	await mergeAccounts({ keptId, goneId, prefer });
};

const newUser = async (values: Partial<typeof t.users.$inferInsert> = {}) => {
	const [user] = await db().insert(t.users).values(values).returning();
	return user.id;
};

const food = (userId: string, values: Partial<typeof t.foods.$inferInsert> = {}) => ({
	userId,
	name: 'Haferflocken',
	servingSize: 100,
	servingUnit: 'g' as const,
	calories: 370,
	protein: 13,
	carbs: 60,
	fat: 7,
	fiber: 10,
	...values
});

const addFood = async (userId: string, values: Partial<typeof t.foods.$inferInsert> = {}) => {
	const [row] = await db().insert(t.foods).values(food(userId, values)).returning();
	return row;
};

const later = (ms: number) => new Date(Date.now() + ms);

/** Rows in every table the sync fixtures leave out, so each one that names a user has some. */
async function seedRest(userId: string) {
	const own = { userId };
	const day = new Date('2026-03-01T08:00:00Z');
	await db()
		.insert(t.uploads)
		.values({ filename: `${userId}.webp`, userId, sizeBytes: 5 });
	await db()
		.insert(t.identities)
		.values([
			{ ...own, provider: 'google', subject: `google-${userId}` },
			{ ...own, provider: 'local', subject: `name-${userId}` }
		]);
	await db()
		.insert(t.localCredentials)
		.values({ ...own, passwordHash: 'hash' });
	await db()
		.insert(t.totpCredentials)
		.values({ ...own, secret: `secret-${userId}`, confirmedAt: day });
	await db()
		.insert(t.recoveryCodes)
		.values({ ...own, codeHash: 'code' });
	await db()
		.insert(t.passkeys)
		.values({ ...own, credentialId: `key-${userId}`, publicKey: 'pk', name: 'Phone' });
	await db()
		.insert(t.sessions)
		.values({ ...own, tokenHash: `hash-${userId}`, expiresAt: later(60_000) });
	const [task] = await db()
		.insert(t.aiTasks)
		.values({ ...own, description: 'Soup', date: '2026-03-01' })
		.returning();
	await db()
		.insert(t.claudeTaskRuns)
		.values({ ...own, taskId: task.id, state: 'succeeded' });
	const [reply] = await db()
		.insert(t.claudeTaskMessages)
		.values({ ...own, taskId: task.id, role: 'user', text: 'Two bowls' })
		.returning();
	await db()
		.insert(t.claudeTaskCorrections)
		.values({ ...own, taskId: task.id, messageId: reply.id, state: 'succeeded' });
	await db()
		.insert(t.claudeAccess)
		.values({ ...own, enabled: true, grantedBy: userId });
	await db()
		.insert(t.claudeUsage)
		.values({ ...own, feature: 'chat', model: 'm', aiTaskId: task.id });
	await db().insert(t.adminAuditLog).values({
		actorUserId: userId,
		targetUserId: userId,
		actorLabel: 'cli',
		action: 'admin.grant'
	});
	await db()
		.insert(t.appSettings)
		.values({ key: `setting-${userId}`, value: true, updatedBy: userId });
	const [chat] = await db()
		.insert(t.chatConversations)
		.values({ ...own, title: 'Dinner' })
		.returning();
	const inChat = { ...own, conversationId: chat.id };
	const [question] = await db()
		.insert(t.chatMessages)
		.values({ ...inChat, role: 'user' })
		.returning();
	const [run] = await db()
		.insert(t.chatRuns)
		.values({ ...inChat, userMessageId: question.id, status: 'completed' })
		.returning();
	await db()
		.insert(t.chatToolCalls)
		.values({
			...inChat,
			runId: run.id,
			toolUseId: 'tool',
			toolName: 'log_food',
			kind: 'write',
			input: {}
		});
	await db()
		.insert(t.chatQueuedMessages)
		.values({ ...inChat, id: crypto.randomUUID(), text: 'And tomorrow?', context: {} });
	await db().insert(t.chatMessageLog).values(own);
	await db()
		.insert(t.yearRecaps)
		.values({ ...own, year: 2025, version: 1, data: {} as never, finalizedAt: day });
	const clientId = `client-${userId}`;
	await db()
		.insert(t.oauthClients)
		.values({ ...own, clientId });
	await db()
		.insert(t.oauthAuthorizations)
		.values({ ...own, clientId });
	await db()
		.insert(t.oauthTokens)
		.values({ ...own, clientId, accessTokenHash: 'a', expiresAt: later(60_000) });
	await db()
		.insert(t.oauthAuthorizationCodes)
		.values({
			...own,
			code: `code-${userId}`,
			clientId,
			redirectUri: 'https://x',
			codeChallenge: 'c',
			codeChallengeMethod: 'S256',
			expiresAt: later(60_000)
		});
	const [dataset] = await db()
		.insert(t.catalogDatasets)
		.values({ key: `set-${userId}`, name: 'Shop', source: 'shop' })
		.returning();
	await db()
		.insert(t.catalogAccess)
		.values({ ...own, datasetId: dataset.id });
	await db()
		.insert(t.idempotencyKeys)
		.values({ ...own, key: 'key-1', method: 'POST', path: '/api/entries' });
	await db()
		.insert(t.pushSubscriptions)
		.values({ ...own, endpoint: `https://push/${userId}`, p256dh: 'p', auth: 'a' });
	await db()
		.insert(t.widgetInstallations)
		.values({ ...own, installationId: crypto.randomUUID() });
	await db().insert(t.foodEnrichmentJobs).values(own);
}

/** Every column that points at an account, as the schema has them. */
const userColumns = (Object.values(t) as unknown[])
	.filter((value): value is PgTable => is(value, PgTable))
	.flatMap((table) =>
		getTableConfig(table).foreignKeys.flatMap((key) => {
			const { columns, foreignTable } = key.reference();
			return foreignTable === (t.users as PgTable)
				? columns.map((column) => ({ table, column }))
				: [];
		})
	);

const nameOf = (column: PgColumn) => `${getTableName(column.table)}.${column.name}`;

/** All rows of an account by table, without the owner and the stamp a trigger sets. */
async function everythingOf(userId: string) {
	const found: Record<string, unknown[]> = {};
	for (const { table, column } of userColumns) {
		const rows = (await db().select().from(table).where(eq(column, userId))) as object[];
		found[nameOf(column)] = rows
			.map((row) =>
				JSON.stringify(row, (key, value) =>
					value === userId || key === 'serverModifiedAt' ? undefined : value
				)
			)
			.sort();
	}
	return found;
}

describe('what a merge does with each table', () => {
	it('covers every column that names a user, once', async () => {
		const m = await import('$lib/server/account-merge');
		const covered = [
			...[...m.MOVED_TABLES, ...m.RUN_TABLES, ...m.RULED_TABLES, ...m.DROPPED_TABLES].map((table) =>
				nameOf(table.userId)
			),
			...m.KEYED_TABLES.map(({ table }) => nameOf(table.userId)),
			...m.REFERENCE_COLUMNS.map(nameOf)
		];
		expect(covered.sort()).toEqual(userColumns.map(({ column }) => nameOf(column)).sort());
	});

	it('keeps every row of a full account that moves into an empty one', async () => {
		await seedSyncWorld(db());
		await seedRest(ids.user);
		const before = await everythingOf(ids.user);
		expect(Object.entries(before).filter(([, rows]) => rows.length === 0)).toEqual([]);

		const kept = await newUser({ email: 'kept@example.com' });
		await merge(kept, ids.user);

		const { DROPPED_TABLES } = await import('$lib/server/account-merge');
		const dropped = new Set(DROPPED_TABLES.map((table) => nameOf(table.userId)));
		const after = await everythingOf(kept);
		for (const [name, rows] of Object.entries(before)) {
			expect({ name, rows: after[name] }).toEqual({ name, rows: dropped.has(name) ? [] : rows });
		}
		expect(await db().select().from(t.users).where(eq(t.users.id, ids.user))).toEqual([]);
		const [user] = await db().select().from(t.users).where(eq(t.users.id, kept));
		expect(user).toMatchObject({
			email: 'kept@example.com',
			name: 'Fixture User',
			infomaniakSub: 'sync-fixtures-user',
			isAdmin: false
		});
	});

	it('hands the moved foods to the devices of the account that stays', async () => {
		const { listFoods } = await import('$lib/server/foods');
		const [kept, gone] = [await newUser(), await newUser()];
		await addFood(kept);
		const moved = await addFood(gone, { name: 'Birchermüesli' });
		const checkpoint = new Date().toISOString();
		await merge(kept, gone);
		const { items } = await listFoods(kept, { modifiedSince: checkpoint });
		expect(items.map(({ id }) => id)).toEqual([moved.id]);
	});

	it('leaves other accounts alone', async () => {
		await seedSyncWorld(db());
		await seedRest(ids.user);
		const before = await everythingOf(ids.user);
		await merge(await newUser(), await newUser());
		expect(await everythingOf(ids.user)).toEqual(before);
	});
});

describe('where both accounts have a value', () => {
	const DAY = '2026-05-04';

	const weights = (userId: string) =>
		db()
			.select({ date: t.weightEntries.entryDate, kg: t.weightEntries.weightKg })
			.from(t.weightEntries)
			.where(eq(t.weightEntries.userId, userId))
			.orderBy(asc(t.weightEntries.entryDate));

	it.each([
		['this', 2000, 'de-kept', 80],
		['other', 1500, 'other', 60]
	] as const)('prefers the values of %s', async (prefer, calorieGoal, startPage, kg) => {
		const kept = await newUser();
		const gone = await newUser();
		const goals = { proteinGoal: 1, carbGoal: 1, fatGoal: 1, fiberGoal: 1 };
		await db()
			.insert(t.userGoals)
			.values([
				{ userId: kept, calorieGoal: 2000, ...goals },
				{ userId: gone, calorieGoal: 1500, ...goals }
			]);
		await db()
			.insert(t.userPreferences)
			.values([
				{ userId: kept, startPage: 'de-kept' },
				{ userId: gone, startPage: 'other' }
			]);
		const at = new Date();
		await db()
			.insert(t.weightEntries)
			.values([
				{ userId: kept, entryDate: DAY, weightKg: 80, loggedAt: at },
				{ userId: kept, entryDate: '2026-05-01', weightKg: 81, loggedAt: at },
				{ userId: gone, entryDate: DAY, weightKg: 60, loggedAt: at },
				{ userId: gone, entryDate: '2026-05-07', weightKg: 61, loggedAt: at }
			]);
		await db()
			.insert(t.sleepEntries)
			.values([
				{ userId: kept, entryDate: DAY, durationMinutes: 400, quality: 5, loggedAt: at },
				{ userId: gone, entryDate: DAY, durationMinutes: 500, quality: 5, loggedAt: at }
			]);
		await db()
			.insert(t.shoppingPrefs)
			.values([
				{ userId: kept, key: 'name:öl', category: 'kept' },
				{ userId: gone, key: 'name:öl', category: 'other' },
				{ userId: gone, key: 'name:salz', pantry: true }
			]);

		await merge(kept, gone, prefer);

		const [goal] = await db().select().from(t.userGoals);
		expect(goal).toMatchObject({ userId: kept, calorieGoal });
		const [preferences] = await db().select().from(t.userPreferences);
		expect(preferences).toMatchObject({ userId: kept, startPage });
		expect(await weights(kept)).toEqual([
			{ date: '2026-05-01', kg: 81 },
			{ date: DAY, kg },
			{ date: '2026-05-07', kg: 61 }
		]);
		const sleep = await db().select().from(t.sleepEntries);
		expect(sleep.map((row) => row.durationMinutes)).toEqual([prefer === 'this' ? 400 : 500]);
		const taught = await db().select().from(t.shoppingPrefs).orderBy(asc(t.shoppingPrefs.key));
		expect(taught.map(({ key, category }) => [key, category])).toEqual([
			['name:öl', prefer === 'this' ? 'kept' : 'other'],
			['name:salz', null]
		]);
	});

	it('keeps the only goals there are, whichever account is preferred', async () => {
		const kept = await newUser();
		const gone = await newUser();
		await db().insert(t.userGoals).values({
			userId: kept,
			calorieGoal: 2000,
			proteinGoal: 1,
			carbGoal: 1,
			fatGoal: 1,
			fiberGoal: 1
		});
		await merge(kept, gone, 'other');
		expect(await db().select().from(t.userGoals)).toMatchObject([
			{ userId: kept, calorieGoal: 2000 }
		]);
	});

	it('fills a day’s gaps from the other account and keeps calories with their source', async () => {
		const kept = await newUser();
		const gone = await newUser();
		await db()
			.insert(t.dayProperties)
			.values([
				{ userId: kept, date: DAY, waterMl: 500, notes: null, isFastingDay: false },
				{
					userId: gone,
					date: DAY,
					waterMl: 900,
					notes: 'Run',
					isFastingDay: true,
					activityCalories: 300,
					activityCaloriesSource: 'apple_health'
				},
				{ userId: gone, date: '2026-05-05', waterMl: 100 }
			]);
		await merge(kept, gone);
		const days = await db().select().from(t.dayProperties).orderBy(asc(t.dayProperties.date));
		expect(days).toMatchObject([
			{
				userId: kept,
				date: DAY,
				waterMl: 500,
				notes: 'Run',
				isFastingDay: true,
				activityCalories: 300,
				activityCaloriesSource: 'apple_health'
			},
			{ userId: kept, date: '2026-05-05', waterMl: 100 }
		]);
	});

	it.each(['this', 'other'] as const)(
		'makes one food of two with the same barcode and keeps the amounts (%s)',
		async (prefer) => {
			const kept = await newUser();
			const gone = await newUser();
			const mine = await addFood(kept, { barcode: '7610000000017', name: 'Mine', rating: 4 });
			const theirs = await addFood(gone, {
				barcode: '7610000000017',
				name: 'Theirs',
				servingSize: 50,
				calories: 185,
				brand: 'Every'
			});
			const log = (userId: string, foodId: string, servings: number) => ({
				userId,
				foodId,
				servings,
				date: DAY,
				mealType: 'Breakfast'
			});
			await db()
				.insert(t.foodEntries)
				.values([log(kept, mine.id, 1), log(gone, theirs.id, 1)]);

			await merge(kept, gone, prefer);

			const foods = await db().select().from(t.foods);
			expect(foods).toHaveLength(1);
			expect(foods[0]).toMatchObject({
				id: prefer === 'this' ? mine.id : theirs.id,
				userId: kept,
				name: prefer === 'this' ? 'Mine' : 'Theirs',
				brand: 'Every',
				rating: 4,
				barcode: '7610000000017'
			});
			const entries = await db().select().from(t.foodEntries);
			const calories = entries.map((entry) => entry.servings * foods[0].calories);
			expect(calories.sort((a, b) => a - b)).toEqual([185, 370]);
		}
	);

	it('makes one of two foods that are the same in every field, and keeps similar ones', async () => {
		const kept = await newUser();
		const gone = await newUser();
		const mine = await addFood(kept);
		const [theirs, again, rated] = [
			await addFood(gone),
			await addFood(gone),
			await addFood(gone, { rating: 5 })
		];
		const [recipe] = await db()
			.insert(t.recipes)
			.values({ userId: gone, name: 'Porridge', totalServings: 1 })
			.returning();
		await db().insert(t.recipeIngredients).values({
			recipeId: recipe.id,
			foodId: theirs.id,
			quantity: 50,
			servingUnit: 'g',
			sortOrder: 0
		});
		const [supplement] = await db()
			.insert(t.supplements)
			.values({ userId: gone, name: 'Mix', scheduleType: 'daily' })
			.returning();
		const twice = [theirs, again].map(({ id }) => id);
		await db()
			.insert(t.supplementIngredients)
			.values(twice.map((foodId) => ({ supplementId: supplement.id, foodId })));
		await db()
			.insert(t.foodEntries)
			.values(
				twice.map((foodId) => ({
					userId: gone,
					foodId,
					supplementId: supplement.id,
					date: DAY,
					mealType: 'Snacks',
					servings: 2
				}))
			);
		await db()
			.insert(t.foodLabels)
			.values([
				{ userId: kept, foodId: mine.id, label: 'oats', source: 'user' },
				{ userId: gone, foodId: theirs.id, label: 'oats', source: 'llm' },
				{ userId: gone, foodId: theirs.id, label: 'cereal', source: 'llm' }
			]);

		await merge(kept, gone);

		const foods = await db().select().from(t.foods);
		const left = [theirs, again].filter(({ id }) => foods.some((row) => row.id === id));
		expect(foods).toHaveLength(3);
		expect(left).toHaveLength(1);
		expect(foods.map(({ id }) => id).sort()).toEqual([mine.id, left[0].id, rated.id].sort());
		const entries = await db().select().from(t.foodEntries);
		expect(entries.map(({ foodId, servings }) => [foodId, servings]).sort()).toEqual(
			[
				[mine.id, 2],
				[left[0].id, 2]
			].sort()
		);
		expect(await db().select().from(t.supplementIngredients)).toHaveLength(2);
		const folded = left[0].id !== theirs.id;
		expect(await db().select().from(t.recipeIngredients)).toMatchObject([
			{ foodId: folded ? mine.id : theirs.id, quantity: 50 }
		]);
		const labels = await db()
			.select()
			.from(t.foodLabels)
			.where(eq(t.foodLabels.foodId, mine.id))
			.orderBy(asc(t.foodLabels.label));
		expect(labels.map(({ label, source, userId }) => [label, source, userId])).toEqual(
			folded
				? [
						['cereal', 'llm', kept],
						['oats', 'user', kept]
					]
				: [['oats', 'user', kept]]
		);
	});

	it('keeps a food and a supplement’s food apart that share a barcode', async () => {
		const kept = await newUser();
		const gone = await newUser();
		await addFood(kept, { barcode: '1', name: 'Bar' });
		await addFood(gone, { barcode: '1', name: 'Pill', kind: 'supplement' });
		await merge(kept, gone);
		const foods = await db().select().from(t.foods).orderBy(asc(t.foods.name));
		expect(foods.map(({ name, barcode, userId }) => [name, barcode, userId])).toEqual([
			['Bar', '1', kept],
			['Pill', null, kept]
		]);
	});

	it('keeps one meal type per name and one set of meal windows', async () => {
		const kept = await newUser();
		const gone = await newUser();
		const [brunch, theirBrunch] = await db()
			.insert(t.customMealTypes)
			.values([
				{ userId: kept, name: 'Brunch', sortOrder: 0 },
				{ userId: gone, name: 'Brunch', sortOrder: 0 },
				{ userId: gone, name: 'Znüni', sortOrder: 1 }
			])
			.returning();
		await db().insert(t.favoriteMealTimeframes).values({
			userId: gone,
			mealType: 'Brunch',
			customMealTypeId: theirBrunch.id,
			startMinute: 600,
			endMinute: 700
		});
		await merge(kept, gone);
		const types = await db().select().from(t.customMealTypes).orderBy(asc(t.customMealTypes.name));
		expect(types.map(({ id, name, userId }) => [id === brunch.id, name, userId])).toEqual([
			[true, 'Brunch', kept],
			[false, 'Znüni', kept]
		]);
		expect(await db().select().from(t.favoriteMealTimeframes)).toMatchObject([
			{ userId: kept, customMealTypeId: brunch.id }
		]);
	});

	it('replaces overlapping meal windows as a whole', async () => {
		const kept = await newUser();
		const gone = await newUser();
		const window = (userId: string, mealType: string, startMinute: number) => ({
			userId,
			mealType,
			startMinute,
			endMinute: startMinute + 120
		});
		await db()
			.insert(t.favoriteMealTimeframes)
			.values([window(kept, 'Breakfast', 400), window(gone, 'Breakfast', 450)]);
		await merge(kept, gone, 'other');
		expect(await db().select().from(t.favoriteMealTimeframes)).toMatchObject([
			{ userId: kept, startMinute: 450 }
		]);
	});

	it('rings a reminder both accounts have once', async () => {
		const kept = await newUser();
		const gone = await newUser();
		const reminder = (userId: string, time: string, weekdays: number[]) => ({
			userId,
			kind: 'weight' as const,
			time,
			weekdays
		});
		await db()
			.insert(t.reminders)
			.values([
				reminder(kept, '07:00', [1, 2]),
				reminder(gone, '07:00', [2, 1]),
				reminder(gone, '08:00', [1])
			]);
		await merge(kept, gone);
		const rows = await db().select().from(t.reminders).orderBy(asc(t.reminders.time));
		expect(rows.map(({ userId, time }) => [userId, time])).toEqual([
			[kept, '07:00'],
			[kept, '08:00']
		]);
	});

	it('calculates a finished year in review again only when both accounts logged in it', async () => {
		const kept = await newUser();
		const gone = await newUser();
		const finalizedAt = new Date('2026-01-08T00:00:00Z');
		const recap = (userId: string, year: number) => ({
			userId,
			year,
			version: 1,
			data: {} as never,
			finalizedAt
		});
		await db()
			.insert(t.yearRecaps)
			.values([recap(kept, 2025), recap(gone, 2025), recap(gone, 2024)]);
		const log = (userId: string, date: string) => ({
			userId,
			date,
			mealType: 'Lunch',
			servings: 1,
			quickName: 'Soup',
			quickCalories: 100
		});
		await db()
			.insert(t.foodEntries)
			.values([log(kept, '2025-01-01'), log(gone, '2025-12-31'), log(gone, '2024-06-01')]);
		await merge(kept, gone);
		const rows = await db().select().from(t.yearRecaps).orderBy(asc(t.yearRecaps.year));
		expect(rows.map(({ userId, year, finalizedAt }) => [userId, year, finalizedAt])).toEqual([
			[kept, 2024, finalizedAt],
			[kept, 2025, null]
		]);
	});

	it('keeps assistant access when either account has it', async () => {
		const kept = await newUser();
		const gone = await newUser();
		await db()
			.insert(t.claudeAccess)
			.values([
				{ userId: kept, enabled: false },
				{ userId: gone, enabled: true, monthlyBudgetUsd: 7 }
			]);
		await merge(kept, gone);
		expect(await db().select().from(t.claudeAccess)).toMatchObject([
			{ userId: kept, enabled: true, monthlyBudgetUsd: 7 }
		]);
	});
});

describe('how the account signs in afterwards', () => {
	const signIns = async (userId: string) =>
		(
			await db()
				.select()
				.from(t.identities)
				.where(eq(t.identities.userId, userId))
				.orderBy(asc(t.identities.subject))
		).map(({ provider: name, subject }) => `${name}:${subject}`);

	const withPassword = async (userId: string, subject: string) => {
		await db().insert(t.identities).values({ userId, provider: 'local', subject });
		await db().insert(t.localCredentials).values({ userId, passwordHash: subject });
	};
	const withCodes = (userId: string, confirmed: boolean) =>
		Promise.all([
			db()
				.insert(t.totpCredentials)
				.values({ userId, secret: userId, confirmedAt: confirmed ? new Date() : null }),
			db().insert(t.recoveryCodes).values({ userId, codeHash: userId })
		]);

	it('gains the other account’s providers, two of one kind included', async () => {
		const { findOrCreateUserByIdentity } = await import('$lib/server/auth-account');
		const kept = await findOrCreateUserByIdentity('google', { sub: 'g-1' }, 'en');
		const gone = await findOrCreateUserByIdentity('google', { sub: 'g-2' }, 'de');
		await merge(kept.id, gone.id);
		expect(await signIns(kept.id)).toEqual(['google:g-1', 'google:g-2']);
		const again = await findOrCreateUserByIdentity('google', { sub: 'g-2' }, 'de');
		expect(again.id).toBe(kept.id);
	});

	it('takes over a username only when it has none', async () => {
		const kept = await newUser();
		const gone = await newUser();
		await withPassword(kept, 'anna');
		await withPassword(gone, 'berta');
		await merge(kept, gone, 'other');
		expect(await signIns(kept)).toEqual(['local:anna']);
		expect(await db().select().from(t.localCredentials)).toMatchObject([
			{ userId: kept, passwordHash: 'anna' }
		]);

		const third = await newUser();
		await merge(third, kept);
		expect(await signIns(third)).toEqual(['local:anna']);
		expect(await db().select().from(t.localCredentials)).toMatchObject([{ userId: third }]);
	});

	it.each([
		['its own stays', true, true, 'kept'],
		['the other’s is taken over', false, true, 'gone'],
		['one that was never finished does not count', true, false, 'kept']
	] as const)('two-factor sign-in: %s', async (_name, keptOn, goneOn, whose) => {
		const kept = await newUser();
		const gone = await newUser();
		await withCodes(kept, keptOn);
		await withCodes(gone, goneOn);
		await merge(kept, gone, 'other');
		const secret = whose === 'kept' ? kept : gone;
		const [factor, ...rest] = await db().select().from(t.totpCredentials);
		expect(rest).toEqual([]);
		expect(factor).toMatchObject({ userId: kept, secret });
		expect(factor.confirmedAt).not.toBeNull();
		expect(await db().select().from(t.recoveryCodes)).toMatchObject([
			{ userId: kept, codeHash: secret }
		]);
	});
});

describe('when it cannot be done now', () => {
	const untouched = async (kept: string, gone: string, code: string) => {
		const [before, beforeOther] = [await everythingOf(kept), await everythingOf(gone)];
		await expect(merge(kept, gone)).rejects.toMatchObject({ code });
		expect(await everythingOf(kept)).toEqual(before);
		expect(await everythingOf(gone)).toEqual(beforeOther);
	};

	it.each(['task', 'correction', 'chat'])(
		'refuses while the assistant works on a %s of the other account',
		async (kind) => {
			await seedSyncWorld(db());
			await seedRest(ids.user);
			const lease = { leaseOwner: 'worker', leaseExpiresAt: later(60_000) };
			if (kind === 'task') {
				await db()
					.update(t.claudeTaskRuns)
					.set({ state: 'running', ...lease });
			} else if (kind === 'correction') {
				await db()
					.update(t.claudeTaskCorrections)
					.set({ state: 'running', ...lease });
			} else {
				await db().update(t.chatRuns).set({ status: 'running', heartbeatAt: new Date() });
			}
			const kept = await newUser();
			await untouched(kept, ids.user, 'merge_busy');

			await db()
				.update(t.claudeTaskRuns)
				.set({ leaseExpiresAt: later(-1000) });
			await db()
				.update(t.claudeTaskCorrections)
				.set({ leaseExpiresAt: later(-1000) });
			await db()
				.update(t.chatRuns)
				.set({ heartbeatAt: later(-61_000) });
			await merge(kept, ids.user);
		}
	);

	it('never deletes an administrator’s account', async () => {
		const kept = await newUser();
		const admin = await newUser({ isAdmin: true });
		await addFood(admin);
		await untouched(kept, admin, 'merge_admin');
		await merge(admin, kept);
		const [left, ...rest] = await db().select().from(t.users);
		expect(rest).toEqual([]);
		expect(left).toMatchObject({ id: admin, isAdmin: true });
	});

	it('changes nothing when a step fails', async () => {
		const kept = await newUser();
		await seedSyncWorld(db());
		await seedRest(ids.user);
		await db().execute(sql`
			create function refuse_delete() returns trigger language plpgsql as
			$$ begin raise exception 'refused'; end $$`);
		await db().execute(sql`
			create trigger refuse_delete before delete on users for each row execute function refuse_delete()`);
		try {
			const before = await everythingOf(ids.user);
			await expect(merge(kept, ids.user)).rejects.toThrow();
			expect(await everythingOf(ids.user)).toEqual(before);
		} finally {
			await db().execute(sql`drop trigger refuse_delete on users`);
			await db().execute(sql`drop function refuse_delete()`);
		}
	});

	it('runs once when it is asked for twice', async () => {
		const kept = await newUser();
		const gone = await newUser();
		await addFood(gone);
		const results = await Promise.allSettled([merge(kept, gone), merge(kept, gone)]);
		expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(results.find((result) => result.status === 'rejected')).toMatchObject({
			reason: { code: 'expired' }
		});
		expect(await db().select().from(t.foods)).toHaveLength(1);
	});
});

// ── The way there: signing in to the other account from the settings ───────────
const routes = {
	login: () => import('../../src/routes/api/auth/login/+server'),
	merge: () => import('../../src/routes/api/auth/merge/+server'),
	code: () => import('../../src/routes/api/auth/merge/code/+server'),
	totp: () => import('../../src/routes/api/auth/security/totp/+server'),
	totpEnable: () => import('../../src/routes/api/auth/security/totp/enable/+server')
};

function browser() {
	const jar = new Map<string, string>();
	const cookies = {
		get: (name: string) => jar.get(name),
		set: (name: string, value: string) => void jar.set(name, value),
		delete: (name: string) => void jar.delete(name)
	};
	const send = async (
		route: keyof typeof routes,
		method: 'GET' | 'POST' | 'DELETE',
		body?: unknown,
		search = ''
	): Promise<{ status: number; body: any }> => {
		const { getSessionWithUser } = await import('$lib/server/session');
		const token = jar.get('session');
		const signedIn = token ? await getSessionWithUser(token) : null;
		const url = new URL(`${ORIGIN}/${search}`);
		const event = {
			url,
			cookies,
			locals: signedIn ? { user: signedIn.user, session: signedIn.session } : {},
			request: new Request(url, {
				method,
				body: body === undefined ? undefined : JSON.stringify(body)
			})
		};
		const handlers = (await routes[route]()) as Record<
			string,
			(event: unknown) => Promise<Response>
		>;
		const response = await handlers[method](event);
		return { status: response.status, body: await response.json() };
	};
	return { jar, cookies, send };
}

type Tab = ReturnType<typeof browser>;

const signedIn = async (userId: string, tab: Tab = browser()) => {
	const { createSession } = await import('$lib/server/session');
	tab.jar.set('session', (await createSession(userId)).token);
	return tab;
};

/** Starts the connect flow and returns where the provider sends the person back to. */
const connect = async (tab: Tab, sub: string) => {
	provider.sub = sub;
	const start = (await tab
		.send('login', 'GET', undefined, '?provider=google&link=1')
		.catch((redirect) => redirect)) as { location: string };
	const authorize = new URL(start.location);
	const { handleWebCallback } = await import('$lib/server/auth-callback');
	const back = await handleWebCallback({
		providerId: 'google',
		code: 'code',
		state: authorize.searchParams.get('state'),
		cookies: tab.cookies as never,
		request: new Request(ORIGIN),
		clientAddress: '203.0.113.9'
	}).catch((redirect) => redirect as { location: string });
	return { authorize, location: back.location };
};

describe('merging from the settings', () => {
	const twoAccounts = async () => {
		const { findOrCreateUserByIdentity } = await import('$lib/server/auth-account');
		const apple = await findOrCreateUserByIdentity(
			'apple',
			{ sub: 'a-1', email: 'anna@icloud.com', name: 'Anna' },
			'de'
		);
		const google = await findOrCreateUserByIdentity(
			'google',
			{ sub: 'g-1', email: 'anna@gmail.com' },
			'de'
		);
		await addFood(google.id);
		await db()
			.insert(t.foodEntries)
			.values(
				['2026-05-01', '2026-05-01', '2026-05-02'].map((date) => ({
					userId: google.id,
					date,
					mealType: 'Lunch',
					servings: 1,
					quickName: 'Soup',
					quickCalories: 100
				}))
			);
		return { apple: apple.id, google: google.id };
	};

	const turnOnSecondFactor = async (userId: string) => {
		const tab = await signedIn(userId);
		const { body } = await tab.send('totp', 'POST', {});
		const now = totpStep(Date.now());
		await tab.send('totpEnable', 'POST', { code: totpCode(body.secret, now - 1) });
		return totpCode(body.secret, now);
	};

	it('shows both accounts and folds the other one in', async () => {
		const accounts = await twoAccounts();
		const tab = await signedIn(accounts.apple);
		expect((await tab.send('merge', 'GET')).body).toEqual({ merge: null });

		const { authorize, location } = await connect(tab, 'g-1');
		expect(authorize.searchParams.get('prompt')).toBe('select_account');
		expect(location).toBe('/de/settings/security?merge=1');

		expect((await tab.send('merge', 'GET')).body.merge).toEqual({
			provider: 'google',
			needsCode: false,
			account: {
				email: 'anna@icloud.com',
				name: 'Anna',
				username: null,
				providers: ['apple'],
				loggedDays: 0,
				lastDay: null,
				foods: 0,
				recipes: 0
			},
			other: {
				email: 'anna@gmail.com',
				name: null,
				username: null,
				providers: ['google'],
				loggedDays: 2,
				lastDay: '2026-05-02',
				foods: 1,
				recipes: 0
			},
			suggested: 'other',
			takesSecondFactor: false,
			dropsUsername: false
		});

		expect(await tab.send('merge', 'POST', { prefer: 'nobody' })).toMatchObject({ status: 400 });
		expect(await tab.send('merge', 'POST', { prefer: 'other' })).toEqual({
			status: 200,
			body: { ok: true }
		});
		expect(tab.jar.has('account_merge')).toBe(false);
		expect(notifyWidgetChange).toHaveBeenCalledExactlyOnceWith(accounts.apple, null);
		expect(await db().select({ id: t.users.id }).from(t.users)).toEqual([{ id: accounts.apple }]);
		expect(await db().select().from(t.foodEntries)).toHaveLength(3);
		expect(await tab.send('merge', 'POST', { prefer: 'this' })).toMatchObject({ status: 410 });
	});

	it('only counts in the browser it started in, with the same account signed in', async () => {
		const accounts = await twoAccounts();
		const attacker = await signedIn(accounts.apple);
		// The other person finishes a sign-in someone else started and sent them.
		const victim = await signedIn(accounts.google);
		const { startMerge } = await import('$lib/server/local-auth/pending-merge');
		await startMerge(victim.cookies as never, {
			userId: accounts.apple,
			other: { id: accounts.google, isAdmin: false },
			provider: 'google'
		});

		expect((await attacker.send('merge', 'GET')).body).toEqual({ merge: null });
		expect((await victim.send('merge', 'GET')).body).toEqual({ merge: null });
		for (const tab of [attacker, victim]) {
			expect(await tab.send('merge', 'POST', { prefer: 'this' })).toMatchObject({ status: 410 });
		}
		expect(await browser().send('merge', 'GET')).toMatchObject({ status: 401 });
		expect(await db().select().from(t.users)).toHaveLength(2);
	});

	it('asks for the other account’s two-factor code before it shows anything of it', async () => {
		const accounts = await twoAccounts();
		const code = await turnOnSecondFactor(accounts.google);
		const tab = await signedIn(accounts.apple);
		await connect(tab, 'g-1');

		expect((await tab.send('merge', 'GET')).body).toEqual({
			merge: { provider: 'google', needsCode: true }
		});
		expect(await tab.send('merge', 'POST', { prefer: 'this' })).toMatchObject({ status: 410 });
		expect(await tab.send('code', 'POST', { code: '000000' })).toMatchObject({
			status: 401,
			body: { code: 'invalid_code' }
		});
		expect((await tab.send('code', 'POST', { code })).body.merge).toMatchObject({
			needsCode: false,
			takesSecondFactor: true,
			other: { email: 'anna@gmail.com' }
		});
		expect(await tab.send('merge', 'POST', { prefer: 'this' })).toMatchObject({ status: 200 });
		expect(await db().select().from(t.totpCredentials)).toMatchObject([{ userId: accounts.apple }]);
	});

	it('gives up after five wrong codes', async () => {
		const accounts = await twoAccounts();
		const code = await turnOnSecondFactor(accounts.google);
		const tab = await signedIn(accounts.apple);
		await connect(tab, 'g-1');
		for (let attempt = 1; attempt < 5; attempt += 1) {
			expect(await tab.send('code', 'POST', { code: '000000' })).toMatchObject({ status: 401 });
		}
		expect(await tab.send('code', 'POST', { code: '000000' })).toMatchObject({ status: 410 });
		expect(await tab.send('code', 'POST', { code })).toMatchObject({ status: 410 });
	});

	it('can be called off', async () => {
		const accounts = await twoAccounts();
		const tab = await signedIn(accounts.apple);
		await connect(tab, 'g-1');
		expect(await tab.send('merge', 'DELETE')).toMatchObject({ status: 200 });
		expect((await tab.send('merge', 'GET')).body).toEqual({ merge: null });
		expect(await db().select().from(t.users)).toHaveLength(2);
	});

	it('says that an administrator’s account has to be the one that stays', async () => {
		const accounts = await twoAccounts();
		await db().update(t.users).set({ isAdmin: true }).where(eq(t.users.id, accounts.google));
		const tab = await signedIn(accounts.apple);
		await connect(tab, 'g-1');
		expect(await tab.send('merge', 'GET')).toMatchObject({
			status: 409,
			body: { code: 'merge_admin' }
		});
	});

	it('wants a recent proof when the account that stays has one to give', async () => {
		const accounts = await twoAccounts();
		await turnOnSecondFactor(accounts.apple);
		const tab = await signedIn(accounts.apple);
		await connect(tab, 'g-1');
		await db()
			.update(t.sessions)
			.set({ confirmedAt: later(-16 * 60_000) })
			.where(eq(t.sessions.userId, accounts.apple));
		expect(await tab.send('merge', 'POST', { prefer: 'this' })).toMatchObject({
			status: 403,
			body: { code: 'confirmation_required' }
		});
		expect((await tab.send('merge', 'GET')).body.merge).toMatchObject({ needsCode: false });
	});

	it('connects a provider that has no account yet, and says when it is this one’s own', async () => {
		const accounts = await twoAccounts();
		const tab = await signedIn(accounts.apple);
		expect((await connect(tab, 'g-new')).location).toBe('/de/settings/security?linked=google');
		expect((await connect(tab, 'g-new')).location).toBe(
			'/de/settings/security?link_error=already_linked'
		);
		await db().update(t.users).set({ locale: 'en' }).where(eq(t.users.id, accounts.apple));
		expect((await connect(tab, 'g-new')).location).toBe(
			'/settings/security?link_error=already_linked'
		);
		const mine = await db()
			.select()
			.from(t.identities)
			.where(and(eq(t.identities.userId, accounts.apple), eq(t.identities.provider, 'google')));
		expect(mine).toHaveLength(1);
	});
});
