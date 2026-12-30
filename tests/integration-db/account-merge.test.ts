import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq, getTableName, is, sql } from 'drizzle-orm';
import { getTableConfig, PgTable, type PgColumn } from 'drizzle-orm/pg-core';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations
} from './helpers';
import { ids, seedSyncWorld } from './sync-fixtures-seed';
import { goalDoc, planDoc, sessionDoc, trainingId } from '../helpers/training';
import * as t from '$lib/server/schema';
import type { AdminUserMerge } from '$lib/server/validation/admin';

const DB_NAME = 'test_account_merge';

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
	vi.doMock('$lib/server/widgets/notify', () => ({ notifyWidgetChange }));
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

const merge = async (
	keptId: string,
	otherId: string,
	prefer: AdminUserMerge['prefer'] = 'this'
) => {
	const { mergeAccounts } = await import('$lib/server/account-merge');
	await mergeAccounts({ userId: null, label: 'admin' }, keptId, { otherId, prefer });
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
	await db()
		.insert(t.trainingPlans)
		.values({ ...own, id: trainingId(50), name: 'Full body', doc: planDoc() });
	await db()
		.insert(t.trainingGoals)
		.values({
			...own,
			id: trainingId(51),
			startDate: '2026-03-02',
			mainGoal: 'muscle',
			doc: goalDoc()
		});
	await db()
		.insert(t.trainingMeasurements)
		.values({
			...own,
			id: trainingId(52),
			kind: 'knee_to_wall',
			date: '2026-03-02',
			value: 9,
			doc: { schemaVersion: 1, note: null }
		});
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

/** All rows of an account by table, without the owner, the stamp a trigger sets and the note of the merge. */
async function everythingOf(userId: string) {
	const found: Record<string, unknown[]> = {};
	for (const { table, column } of userColumns) {
		const rows = (await db().select().from(table).where(eq(column, userId))) as object[];
		found[nameOf(column)] = rows
			.filter((row) => !('action' in row) || row.action !== 'account.merge')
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

	it('keeps a workout both accounts have once, and the module on when either had it on', async () => {
		const [kept, gone] = [await newUser(), await newUser()];
		const workout = (userId: string, id: string, notes: string) => ({
			userId,
			id,
			date: '2026-03-02',
			startedAt: new Date('2026-03-02T17:00:00Z'),
			doc: sessionDoc({ notes })
		});
		await db()
			.insert(t.trainingSessions)
			.values([
				workout(kept, trainingId(1), 'kept'),
				workout(gone, trainingId(1), 'gone'),
				workout(gone, trainingId(2), 'gone')
			]);
		await db()
			.insert(t.userPreferences)
			.values([
				{ userId: kept, trainingEnabled: false, effortScale: 'rpe' },
				{ userId: gone, trainingEnabled: true }
			]);
		await merge(kept, gone);
		const rows = await db().select().from(t.trainingSessions).orderBy(asc(t.trainingSessions.id));
		expect(rows.map(({ userId, id, doc }) => [userId, id, doc.notes])).toEqual([
			[kept, trainingId(1), 'kept'],
			[kept, trainingId(2), 'gone']
		]);
		expect(await db().select().from(t.userPreferences)).toMatchObject([
			{ userId: kept, trainingEnabled: true, effortScale: 'rpe' }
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
	const untouched = async (kept: string, gone: string) => {
		const [before, beforeOther] = [await everythingOf(kept), await everythingOf(gone)];
		await expect(merge(kept, gone)).rejects.toMatchObject({ status: 409 });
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
			await untouched(kept, ids.user);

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
		await untouched(kept, admin);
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
			reason: { status: 404 }
		});
		expect(await db().select().from(t.foods)).toHaveLength(1);
	});
});

describe('the admin route', () => {
	const request = async (
		as: { userId: string; confirmedAt?: Date } | null,
		keptId: string,
		body: unknown
	) => {
		const { POST } = await import('../../src/routes/api/admin/users/[id]/merge/+server');
		let locals = {};
		if (as) {
			const { createSession } = await import('$lib/server/session');
			await createSession(as.userId);
			const [session] = await db()
				.update(t.sessions)
				.set({ confirmedAt: as.confirmedAt ?? null })
				.where(eq(t.sessions.userId, as.userId))
				.returning();
			const [user] = await db().select().from(t.users).where(eq(t.users.id, as.userId));
			locals = { user, session };
		}
		const response = await POST({
			params: { id: keptId },
			locals,
			request: new Request('https://food.example.com', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		} as never);
		return { status: response.status, body: await response.json() };
	};

	const accounts = async () => {
		const { findOrCreateUserByIdentity } = await import('$lib/server/auth-account');
		const apple = await findOrCreateUserByIdentity('apple', { sub: 'a-1', name: 'Anna' }, 'de');
		const google = await findOrCreateUserByIdentity('google', { sub: 'g-1' }, 'de');
		await addFood(google.id);
		const admin = await newUser({ isAdmin: true, email: 'admin@example.com' });
		return { apple: apple.id, google: google.id, admin };
	};

	it('merges two accounts and writes down who did it', async () => {
		const { apple, google, admin } = await accounts();
		expect(await request({ userId: admin }, apple, { otherId: google, prefer: 'other' })).toEqual({
			status: 200,
			body: { ok: true }
		});
		expect(notifyWidgetChange).toHaveBeenCalledExactlyOnceWith(apple, null);
		expect(await db().select().from(t.foods)).toMatchObject([{ userId: apple }]);

		expect(await db().select().from(t.adminAuditLog)).toMatchObject([
			{
				action: 'account.merge',
				actorUserId: admin,
				actorLabel: 'admin@example.com',
				targetUserId: apple,
				before: { mergedId: google, providers: ['google'] },
				after: { prefer: 'other' }
			}
		]);
		expect(await request({ userId: admin }, apple, { otherId: google, prefer: 'this' })).toEqual({
			status: 404,
			body: { error: 'Not found' }
		});
	});

	it('is there for administrators only, the owner of both accounts included', async () => {
		const { apple, google } = await accounts();
		for (const as of [null, { userId: apple }, { userId: google }]) {
			expect(await request(as, apple, { otherId: google, prefer: 'this' })).toEqual({
				status: 404,
				body: { error: 'Not found' }
			});
		}
		expect(await db().select().from(t.users)).toHaveLength(3);
	});

	it('refuses a body it does not understand', async () => {
		const { apple, google, admin } = await accounts();
		for (const body of [
			{ otherId: google },
			{ otherId: google, prefer: 'nobody' },
			{ otherId: 'g-1', prefer: 'this' },
			{ otherId: apple, prefer: 'this' }
		]) {
			expect(await request({ userId: admin }, apple, body)).toMatchObject({ status: 400 });
		}
	});

	it('wants a recent proof when the administrator has one to give', async () => {
		const { apple, google, admin } = await accounts();
		await db()
			.insert(t.passkeys)
			.values({ userId: admin, credentialId: 'key', publicKey: 'pk', name: 'Phone' });
		const body = { otherId: google, prefer: 'this' };
		expect(
			await request({ userId: admin, confirmedAt: later(-16 * 60_000) }, apple, body)
		).toMatchObject({ status: 403, body: { code: 'confirmation_required' } });
		expect(
			await request({ userId: admin, confirmedAt: later(-60_000) }, apple, body)
		).toMatchObject({ status: 200 });
	});
});
