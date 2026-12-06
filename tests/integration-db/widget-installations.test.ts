import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
	createTestDatabase,
	dropTestDatabase,
	runTestMigrations,
	getTestDB,
	closeTestDB
} from './helpers';
import { users, oauthClients, oauthTokens, widgetInstallations } from '$lib/server/schema';

const DB_NAME = 'test_widget_installations';
const TOKEN = 'ab'.repeat(32);
let dbUrl: string;
let userA: string;
let userB: string;

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);

	const db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', async () => {
		const schema = await vi.importActual<typeof import('$lib/server/schema')>('$lib/server/schema');
		return { getDB: () => db, ...schema };
	});
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

beforeEach(async () => {
	const db = getTestDB(dbUrl);
	await db.delete(widgetInstallations);
	await db.delete(oauthTokens);
	await db.delete(oauthClients);
	await db.delete(users);
	const [a, b] = await db
		.insert(users)
		.values([
			{ email: 'a@example.com', name: 'A', locale: 'en' },
			{ email: 'b@example.com', name: 'B', locale: 'en' }
		])
		.returning();
	userA = a.id;
	userB = b.id;
	await db.insert(oauthClients).values({
		clientId: 'bissbilanz-mobile',
		clientName: 'Mobile',
		tokenEndpointAuthMethod: 'none',
		allowedRedirectUris: []
	});
});

const load = async () => ({
	...(await import('$lib/server/widgets/installations')),
	...(await import('$lib/server/oauth'))
});

describe('widget installations', () => {
	it('mints a widgets:read family that refreshes on its own and is replaced by the next mint', async () => {
		const { mintWidgetAccess, validateAccessToken, refreshAccessToken } = await load();
		const installation = randomUUID();

		const first = await mintWidgetAccess(userA, installation, null);
		const validated = await validateAccessToken(first.accessToken);
		expect(validated?.scopes).toEqual(['widgets:read']);
		expect(validated?.clientId).toBe('bissbilanz-mobile');

		const [row] = await getTestDB(dbUrl).select().from(widgetInstallations);
		expect(row.accessFamilyId).toBe(validated?.familyId);

		const refreshed = await refreshAccessToken(first.refreshToken, 'bissbilanz-mobile');
		expect(refreshed).toBeTruthy();
		expect((await validateAccessToken(refreshed!.accessToken))?.familyId).toBe(row.accessFamilyId);

		const second = await mintWidgetAccess(userA, installation, null);
		expect(await validateAccessToken(refreshed!.accessToken)).toBeUndefined();
		expect(await validateAccessToken(second.accessToken)).toBeTruthy();
		expect(await getTestDB(dbUrl).select().from(widgetInstallations)).toHaveLength(1);
	});

	it('leaves the app tokens alone when widget access is revoked', async () => {
		const { createAccessToken, mintWidgetAccess, deleteWidgetInstallation, validateAccessToken } =
			await load();
		const app = await createAccessToken(userA, 'bissbilanz-mobile', undefined, {
			scopes: ['mcp:access', 'account:manage']
		});
		const installation = randomUUID();
		const widget = await mintWidgetAccess(userA, installation, null);

		expect(await deleteWidgetInstallation(userA, installation)).toBe(true);
		expect(await validateAccessToken(widget.accessToken)).toBeUndefined();
		expect(await validateAccessToken(app.accessToken)).toBeTruthy();
		expect(await deleteWidgetInstallation(userA, installation)).toBe(false);
	});

	it('moves a push token to the account that registers it last', async () => {
		const { saveWidgetInstallation, mintWidgetAccess, validateAccessToken, listWidgetPushTargets } =
			await load();
		const installation = randomUUID();
		const familyB = randomUUID();
		await saveWidgetInstallation(
			userA,
			installation,
			{ pushToken: TOKEN, environment: 'production' },
			null
		);
		const widgetA = await mintWidgetAccess(userA, installation, null);

		await saveWidgetInstallation(
			userB,
			installation,
			{ pushToken: TOKEN.toUpperCase(), environment: 'production', bundleId: 'com.example.app' },
			familyB
		);

		expect(await listWidgetPushTargets(userA, 'com.example.app')).toEqual([]);
		expect(await validateAccessToken(widgetA.accessToken)).toBeUndefined();
		const [target] = await listWidgetPushTargets(userB, 'com.example.app');
		expect(target).toMatchObject({ pushToken: TOKEN, originFamilyId: familyB });
		expect(await listWidgetPushTargets(userB, 'com.other.app')).toEqual([]);
	});

	it('updates in place, records pushes and forgets dead tokens', async () => {
		const { saveWidgetInstallation, markWidgetPushed, dropWidgetPushToken, listWidgetPushTargets } =
			await load();
		const installation = randomUUID();
		const row = await saveWidgetInstallation(
			userA,
			installation,
			{ pushToken: TOKEN, environment: 'sandbox' },
			null
		);
		await saveWidgetInstallation(
			userA,
			installation,
			{ pushToken: TOKEN, environment: 'production' },
			null
		);
		const pushedAt = new Date('2026-12-06T12:00:00Z');
		await markWidgetPushed(row.id, pushedAt);
		expect(await listWidgetPushTargets(userA, 'com.example.app')).toEqual([
			{
				id: row.id,
				pushToken: TOKEN,
				environment: 'production',
				originFamilyId: null,
				lastPushedAt: pushedAt
			}
		]);

		await dropWidgetPushToken(row.id, 'cd'.repeat(32));
		expect(await listWidgetPushTargets(userA, 'com.example.app')).toHaveLength(1);
		await dropWidgetPushToken(row.id, TOKEN);
		expect(await listWidgetPushTargets(userA, 'com.example.app')).toEqual([]);
	});

	it('removes installations the app stopped refreshing, with their tokens', async () => {
		const {
			mintWidgetAccess,
			validateAccessToken,
			cleanupStaleWidgetInstallations,
			WIDGET_INSTALLATION_RETENTION_MS
		} = await load();
		const stale = randomUUID();
		const fresh = randomUUID();
		const staleWidget = await mintWidgetAccess(userA, stale, null);
		const freshWidget = await mintWidgetAccess(userA, fresh, null);
		await getTestDB(dbUrl)
			.update(widgetInstallations)
			.set({ updatedAt: new Date(Date.now() - WIDGET_INSTALLATION_RETENTION_MS - 60_000) })
			.where(eq(widgetInstallations.installationId, stale));

		await cleanupStaleWidgetInstallations();

		const rows = await getTestDB(dbUrl).select().from(widgetInstallations);
		expect(rows.map((r) => r.installationId)).toEqual([fresh]);
		expect(await validateAccessToken(staleWidget.accessToken)).toBeUndefined();
		expect(await validateAccessToken(freshWidget.accessToken)).toBeTruthy();
	});

	it('a widget token removes only the installation it was minted for', async () => {
		const { mintWidgetAccess, deleteWidgetInstallation, validateAccessToken } = await load();
		const installation = randomUUID();
		const other = randomUUID();
		const widget = await mintWidgetAccess(userA, installation, null);
		const otherWidget = await mintWidgetAccess(userA, other, null);
		const familyId = (await validateAccessToken(widget.accessToken))!.familyId;

		expect(await deleteWidgetInstallation(userA, other, familyId)).toBe(false);
		expect(await deleteWidgetInstallation(userB, installation, familyId)).toBe(false);
		expect(await validateAccessToken(otherWidget.accessToken)).toBeTruthy();

		expect(await deleteWidgetInstallation(userA, installation, familyId)).toBe(true);
		expect(await validateAccessToken(widget.accessToken)).toBeUndefined();
		const rows = await getTestDB(dbUrl).select().from(widgetInstallations);
		expect(rows.map((row) => row.installationId)).toEqual([other]);
	});

	it('keeps the most recently refreshed installations of an account', async () => {
		const {
			saveWidgetInstallation,
			mintWidgetAccess,
			validateAccessToken,
			MAX_WIDGET_INSTALLATIONS
		} = await load();
		const db = getTestDB(dbUrl);
		const oldest = randomUUID();
		const oldestWidget = await mintWidgetAccess(userA, oldest, null);
		await db
			.update(widgetInstallations)
			.set({ updatedAt: new Date(Date.now() - 60_000) })
			.where(eq(widgetInstallations.installationId, oldest));
		for (let i = 1; i < MAX_WIDGET_INSTALLATIONS; i++) {
			await saveWidgetInstallation(userA, randomUUID(), { environment: 'production' }, null);
		}
		await saveWidgetInstallation(userB, randomUUID(), { environment: 'production' }, null);
		expect(await db.select().from(widgetInstallations)).toHaveLength(MAX_WIDGET_INSTALLATIONS + 1);

		const newest = randomUUID();
		await saveWidgetInstallation(userA, newest, { environment: 'production' }, null);

		const mine = await db
			.select()
			.from(widgetInstallations)
			.where(eq(widgetInstallations.userId, userA));
		expect(mine).toHaveLength(MAX_WIDGET_INSTALLATIONS);
		expect(mine.map((row) => row.installationId)).toContain(newest);
		expect(mine.map((row) => row.installationId)).not.toContain(oldest);
		expect(await validateAccessToken(oldestWidget.accessToken)).toBeUndefined();
		expect(
			await db.select().from(widgetInstallations).where(eq(widgetInstallations.userId, userB))
		).toHaveLength(1);
	});

	it('goes with the account', async () => {
		const { saveWidgetInstallation } = await load();
		await saveWidgetInstallation(userA, randomUUID(), { environment: 'production' }, null);
		await getTestDB(dbUrl).delete(users).where(eq(users.id, userA));
		expect(await getTestDB(dbUrl).select().from(widgetInstallations)).toEqual([]);
	});
});
