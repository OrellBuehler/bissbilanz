import { beforeEach, describe, expect, test, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { createMockDB } from '../helpers/mock-db';

const { db, setResult, queueResults, reset, getCalls } = createMockDB();
const schema = await import('$lib/server/schema');

vi.mock('$lib/server/db', () => ({ getDB: () => db }));

const oauth = vi.hoisted(() => ({
	createAccessToken: vi.fn(),
	revokeTokenFamilyById: vi.fn()
}));
vi.mock('$lib/server/oauth', () => ({
	...oauth,
	REFRESH_FAMILY_LIFETIME_MS: 90 * 24 * 60 * 60 * 1000,
	SCOPE_WIDGETS_READ: 'widgets:read'
}));

const {
	saveWidgetInstallation,
	deleteWidgetInstallation,
	mintWidgetAccess,
	listWidgetPushTargets,
	markWidgetPushed,
	dropWidgetPushToken,
	cleanupStaleWidgetInstallations,
	MAX_WIDGET_INSTALLATIONS,
	WIDGET_INSTALLATION_RETENTION_MS
} = await import('../../src/lib/server/widgets/installations');

const methods = () => getCalls().map((call) => call.method);
const callsTo = (method: string) => getCalls().filter((call) => call.method === method);

describe('widget installations', () => {
	beforeEach(() => {
		reset();
		vi.clearAllMocks();
		oauth.createAccessToken.mockResolvedValue({ accessToken: 'a', refreshToken: 'r' });
	});

	test('saving with a token first removes other holders of that token and their access', async () => {
		queueResults([
			[{ accessFamilyId: 'old-family' }, { accessFamilyId: null }],
			[{ installationId: 'inst-1', pushToken: 'abcd' }],
			[]
		]);

		const row = await saveWidgetInstallation(
			'user-1',
			'inst-1',
			{ pushToken: 'ABCD', environment: 'production', bundleId: 'com.example.app' },
			'family-app'
		);

		expect(row).toEqual({ installationId: 'inst-1', pushToken: 'abcd' });
		expect(methods()).toEqual(
			expect.arrayContaining(['transaction', 'delete', 'insert', 'onConflictDoUpdate'])
		);
		expect(oauth.revokeTokenFamilyById).toHaveBeenCalledTimes(1);
		expect(oauth.revokeTokenFamilyById).toHaveBeenCalledWith('old-family', expect.anything());
		const [values] = callsTo('values')[0].args;
		expect(values).toMatchObject({
			userId: 'user-1',
			installationId: 'inst-1',
			pushToken: 'abcd',
			environment: 'production',
			bundleId: 'com.example.app',
			originFamilyId: 'family-app'
		});
	});

	test('saving without a token touches no other installation', async () => {
		queueResults([[{ installationId: 'inst-1', pushToken: null }], []]);
		await saveWidgetInstallation('user-1', 'inst-1', { environment: 'sandbox' }, null);
		expect(methods()).not.toContain('delete');
		expect(callsTo('values')[0].args[0]).toMatchObject({ pushToken: null, bundleId: null });
	});

	test(`an account keeps its ${MAX_WIDGET_INSTALLATIONS} most recently refreshed installations`, async () => {
		queueResults([
			[{ installationId: 'inst-11', pushToken: null }],
			[{ id: 'oldest' }],
			[{ accessFamilyId: 'oldest-family' }]
		]);
		await saveWidgetInstallation('user-1', 'inst-11', { environment: 'production' }, null);
		expect(callsTo('offset')[0].args).toEqual([MAX_WIDGET_INSTALLATIONS]);
		expect(callsTo('orderBy')).toHaveLength(1);
		expect(methods()).toContain('delete');
		expect(oauth.revokeTokenFamilyById).toHaveBeenCalledWith('oldest-family', expect.anything());
	});

	test('deleting revokes the extension tokens', async () => {
		setResult([{ accessFamilyId: 'widget-family' }]);
		await expect(deleteWidgetInstallation('user-1', 'inst-1')).resolves.toBe(true);
		expect(oauth.revokeTokenFamilyById).toHaveBeenCalledWith('widget-family', expect.anything());

		reset();
		setResult([]);
		await expect(deleteWidgetInstallation('user-1', 'inst-1')).resolves.toBe(false);
	});

	test('a widget token deletes only the installation that minted its family', async () => {
		setResult([]);
		const dialect = new PgDialect();
		await deleteWidgetInstallation('user-1', 'inst-1', 'widget-family');
		const where = dialect.sqlToQuery(callsTo('where')[0].args[0]);
		expect(where.sql).toContain('"access_family_id" = $');
		expect(where.params).toContain('widget-family');

		reset();
		setResult([]);
		await deleteWidgetInstallation('user-1', 'inst-1');
		expect(dialect.sqlToQuery(callsTo('where')[0].args[0]).sql).not.toContain('access_family_id');
	});

	test('minting replaces the previous widget family with a narrow one of its own', async () => {
		queueResults([[], [{ id: 'row-1', accessFamilyId: 'previous' }]]);
		setResult([]);

		await expect(mintWidgetAccess('user-1', 'inst-1', 'family-app')).resolves.toEqual({
			accessToken: 'a',
			refreshToken: 'r'
		});

		expect(oauth.revokeTokenFamilyById).toHaveBeenCalledWith('previous', expect.anything());
		const [userId, clientId, conn, options] = oauth.createAccessToken.mock.calls[0];
		expect([userId, clientId]).toEqual(['user-1', 'bissbilanz-mobile']);
		expect(conn).toBeDefined();
		expect(options.scopes).toEqual(['widgets:read']);
		expect(options.family.familyExpiresAt.getTime() - Date.now()).toBeGreaterThan(
			89 * 24 * 60 * 60 * 1000
		);
		const setCall = callsTo('set').at(-1);
		expect(setCall?.args[0]).toMatchObject({ accessFamilyId: options.family.familyId });
		expect(methods()).toContain('onConflictDoNothing');
		expect(methods()).toContain('for');
	});

	test('a first mint has no previous family to revoke', async () => {
		queueResults([[], [{ id: 'row-1', accessFamilyId: null }]]);
		await mintWidgetAccess('user-1', 'inst-1', null);
		expect(oauth.revokeTokenFamilyById).not.toHaveBeenCalled();
	});

	test('push targets are only rows with a token and a known environment', async () => {
		const at = new Date();
		setResult([
			{
				id: 'a',
				pushToken: 'aa',
				environment: 'production',
				originFamilyId: 'f',
				lastPushedAt: at
			},
			{
				id: 'b',
				pushToken: 'bb',
				environment: 'sandbox',
				originFamilyId: null,
				lastPushedAt: null
			},
			{ id: 'c', pushToken: 'cc', environment: null, originFamilyId: null, lastPushedAt: null },
			{ id: 'd', pushToken: null, environment: 'sandbox', originFamilyId: null, lastPushedAt: null }
		]);
		await expect(listWidgetPushTargets('user-1', 'com.example.app')).resolves.toEqual([
			{
				id: 'a',
				pushToken: 'aa',
				environment: 'production',
				originFamilyId: 'f',
				lastPushedAt: at
			},
			{ id: 'b', pushToken: 'bb', environment: 'sandbox', originFamilyId: null, lastPushedAt: null }
		]);
	});

	test('records a push and drops a dead token', async () => {
		const at = new Date();
		await markWidgetPushed('a', at);
		expect(callsTo('set')[0].args[0]).toEqual({ lastPushedAt: at });
		await dropWidgetPushToken('a', 'aa');
		expect(callsTo('set')[1].args[0]).toEqual({ pushToken: null });
	});

	test('cleans up installations the app stopped refreshing', async () => {
		setResult([{ accessFamilyId: 'stale-family' }, { accessFamilyId: null }]);
		await cleanupStaleWidgetInstallations(new Date(WIDGET_INSTALLATION_RETENTION_MS + 1000));
		expect(methods()).toContain('delete');
		expect(oauth.revokeTokenFamilyById).toHaveBeenCalledTimes(1);
		expect(oauth.revokeTokenFamilyById).toHaveBeenCalledWith('stale-family', expect.anything());
	});

	test('uses the widget installations table', async () => {
		setResult([]);
		await listWidgetPushTargets('user-1', 'com.example.app');
		expect(callsTo('from')[0].args[0]).toBe(schema.widgetInstallations);
	});
});
