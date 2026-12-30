import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { createTableDB } from '../helpers/table-db';
import * as t from '../../src/lib/server/schema';
import type { AdminUserMerge } from '../../src/lib/server/validation/admin';

const KEPT = '00000000-0000-4000-8000-00000000000a';
const GONE = '00000000-0000-4000-8000-00000000000b';

const store = createTableDB();
const mergeFoodsIn = vi.hoisted(() => vi.fn());
const unlinkUploads = vi.hoisted(() => vi.fn());
const notifyWidgetChange = vi.hoisted(() => vi.fn());

vi.mock('$lib/server/db', async () => ({
	...(await vi.importActual<typeof import('$lib/server/schema')>('$lib/server/schema')),
	getDB: () => store.db
}));
vi.mock('$lib/server/food-merge', () => ({ mergeFoodsIn }));
vi.mock('$lib/server/images', () => ({ unlinkUploads }));
vi.mock('$lib/server/widgets/notify', () => ({ notifyWidgetChange }));

const { mergeAccounts, MOVED_TABLES, KEYED_TABLES, RUN_TABLES } =
	await import('../../src/lib/server/account-merge');

const dialect = new PgDialect();
const statement = (query: SQL) => dialect.sqlToQuery(query);
const about = (table: unknown) => store.writes.filter((write) => write.table === table);
const deletedFrom = (table: unknown) =>
	about(table)
		.filter(({ op }) => op === 'delete')
		.map(({ where }) => statement(where).params);
const newOwners = (table: unknown) =>
	about(table)
		.filter(({ op, values }) => op === 'update' && values.userId)
		.map(({ values, where }) => [...statement(where).params, values.userId]);
const executed = () =>
	store.writes.filter(({ op }) => op === 'execute').map(({ values }) => statement(values));

const account = (id: string, values: Partial<typeof t.users.$inferSelect> = {}) => ({
	id,
	email: null,
	name: null,
	avatarUrl: null,
	infomaniakSub: null,
	isAdmin: false,
	createdAt: null,
	...values
});
const ACTOR = { userId: '00000000-0000-4000-8000-00000000000c', label: 'admin@example.com' };
const merge = (prefer: AdminUserMerge['prefer'] = 'this') =>
	mergeAccounts(ACTOR, KEPT, { otherId: GONE, prefer });

beforeEach(() => {
	store.reset();
	vi.clearAllMocks();
	mergeFoodsIn.mockResolvedValue({ orphaned: [] });
	store.rows.set(t.users, [account(KEPT), account(GONE)]);
});

describe('merging two accounts', () => {
	test('every table changes owner before the other account is deleted', async () => {
		await merge();
		for (const table of [
			...RUN_TABLES,
			...MOVED_TABLES,
			...KEYED_TABLES.map((keyed) => keyed.table)
		]) {
			expect(newOwners(table)).toEqual([[GONE, KEPT]]);
		}
		const deleted = store.writes.findIndex(({ op, table }) => op === 'delete' && table === t.users);
		expect(deletedFrom(t.users)).toEqual([[GONE]]);
		expect(store.writes.slice(deleted + 1).map(({ table }) => table)).toEqual([
			t.users,
			t.adminAuditLog
		]);
		expect(store.writes[0].table).toBe(RUN_TABLES[0]);
	});

	test('the account that stays keeps its details and fills the gaps', async () => {
		const [early, late] = [new Date('2025-01-01'), new Date('2026-01-01')];
		store.rows.set(t.users, [
			account(GONE, { email: 'b@example.com', name: 'B', avatarUrl: 'b.png', createdAt: early }),
			account(KEPT, { email: 'a@example.com', createdAt: late })
		]);
		await merge('other');
		expect(about(t.users).at(-1)!.values).toMatchObject({
			email: 'a@example.com',
			name: 'B',
			avatarUrl: 'b.png',
			infomaniakSub: null,
			createdAt: early
		});
	});

	test.each([
		['this', 'en', 'de', 'en'],
		['this', null, 'de', 'de'],
		['other', 'en', 'de', 'de'],
		['other', 'en', null, 'en']
	] as const)('preferring %s with %s and %s keeps %s', async (prefer, mine, theirs, locale) => {
		store.rows.set(t.users, [account(KEPT, { locale: mine }), account(GONE, { locale: theirs })]);
		await merge(prefer);
		expect(about(t.users).at(-1)!.values).toMatchObject({ locale });
	});

	test('it is written down who did it, and the widgets are told', async () => {
		store.rows.set(t.identities, [{ provider: 'google' }, { provider: 'local' }]);
		await merge('other');
		expect(store.writes.at(-1)).toMatchObject({
			op: 'insert',
			table: t.adminAuditLog,
			values: {
				actorUserId: ACTOR.userId,
				actorLabel: ACTOR.label,
				action: 'account.merge',
				targetUserId: KEPT,
				before: { mergedId: GONE, providers: ['google', 'local'] },
				after: { prefer: 'other' }
			}
		});
		expect(notifyWidgetChange).toHaveBeenCalledExactlyOnceWith(KEPT, null);
	});

	test.each([
		['this', GONE],
		['other', KEPT]
	] as const)('goals and settings: preferring %s drops the others', async (prefer, dropped) => {
		store.rows.set(t.userGoals, [{ userId: KEPT }]);
		store.rows.set(t.favoriteMealTimeframes, [{ userId: KEPT }]);
		await merge(prefer);
		expect(deletedFrom(t.userGoals)).toEqual([[dropped]]);
		expect(deletedFrom(t.favoriteMealTimeframes)).toEqual([[dropped]]);
	});

	test('a meal type both have becomes one, with its window', async () => {
		store.rows.set(t.customMealTypes, [
			{ id: 'kept', userId: KEPT, name: 'Znüni' },
			{ id: 'doubled', userId: GONE, name: 'Znüni' },
			{ id: 'own', userId: GONE, name: 'Zvieri' }
		]);
		await merge();
		expect(about(t.favoriteMealTimeframes)[0].values).toEqual({ customMealTypeId: 'kept' });
		expect(deletedFrom(t.customMealTypes)).toEqual([['doubled']]);
	});

	test('a reminder both have rings once', async () => {
		const reminder = { kind: 'meal', mealType: 'Lunch', time: '12:00' };
		store.rows.set(t.reminders, [
			{ ...reminder, id: 'kept', userId: KEPT, weekdays: [1, 2] },
			{ ...reminder, id: 'doubled', userId: GONE, weekdays: [2, 1] },
			{ ...reminder, id: 'own', userId: GONE, weekdays: [3] }
		]);
		await merge();
		expect(deletedFrom(t.reminders)).toEqual([['doubled']]);
	});

	test.each([
		[false, true, KEPT],
		[true, false, GONE],
		[true, true, GONE]
	])('assistant access on: kept %s, other %s', async (kept, gone, dropped) => {
		store.rows.set(t.claudeAccess, [
			{ userId: KEPT, enabled: kept },
			{ userId: GONE, enabled: gone }
		]);
		await merge();
		expect(deletedFrom(t.claudeAccess)).toEqual([[dropped]]);
	});

	test('the username and password come along only where there were none', async () => {
		await merge();
		expect(newOwners(t.localCredentials)).toEqual([[GONE, KEPT]]);
		expect(deletedFrom(t.identities)).toEqual([]);

		store.writes.length = 0;
		store.rows.set(t.identities, [{ id: 'username' }]);
		await merge();
		expect(newOwners(t.localCredentials)).toEqual([]);
		expect(deletedFrom(t.identities)).toEqual([[GONE, 'local']]);
	});

	test.each([
		[[GONE], [[GONE, KEPT]]],
		[[KEPT], []],
		[[KEPT, GONE], []]
	])('two-factor sign-in on for %s', async (on, moved) => {
		store.rows.set(
			t.totpCredentials,
			on.map((userId) => ({ userId }))
		);
		await merge();
		expect(newOwners(t.totpCredentials)).toEqual(moved);
		expect(newOwners(t.recoveryCodes)).toEqual(moved);
	});
});

describe('foods both accounts have', () => {
	const pairs = (count: number) =>
		Array.from({ length: count }, (_, i) => ({ keeperId: `k${i}`, sourceId: `s${i}` }));

	test('identical ones are folded in bulk, each taking in one other', async () => {
		store.rows.set(t.foods, [...pairs(1001), { keeperId: 'k0', sourceId: 'extra' }]);
		await merge();
		const folded = deletedFrom(t.foods);
		expect(folded.map((ids) => ids.length)).toEqual([1000, 1]);
		expect(folded.flat()).not.toContain('extra');
		const statements = executed().filter(({ sql }) => sql.includes('as pair'));
		expect(statements).toHaveLength(10);
		expect(statements[0].sql).toMatch(/^update "food_entries" set "food_id" = pair\.keeper_id/);
		expect(statements[5].params).toEqual(['k1000', 's1000']);
		expect(statements[9].params).toEqual([KEPT, 'k1000', 's1000']);
	});

	test('those with the same barcode become one, unless they are different kinds', async () => {
		store.rows.set(t.foods, [
			{ keeperId: 'k1', sourceId: 's1', keeperKind: 'food', sourceKind: 'food' },
			{ keeperId: 'k2', sourceId: 's2', keeperKind: 'food', sourceKind: 'supplement' }
		]);
		mergeFoodsIn.mockResolvedValue({ orphaned: ['/uploads/old.webp'] });
		await merge();
		expect(mergeFoodsIn.mock.calls).toEqual([
			[store.db, KEPT, { keeperId: 'k1', sourceIds: ['s1'] }]
		]);
		expect(unlinkUploads).toHaveBeenCalledWith(['/uploads/old.webp'], KEPT);
	});
});

describe('a merge that is refused', () => {
	const BUSY = { status: 409, message: 'The other account is busy, try again in a minute' };
	const soon = () => new Date(Date.now() + 60_000);
	const ago = () => new Date(Date.now() - 24 * 60 * 60_000);

	test('of an account with itself', async () => {
		await expect(
			mergeAccounts(ACTOR, KEPT, { otherId: KEPT, prefer: 'this' })
		).rejects.toMatchObject({ status: 400 });
		expect(store.writes).toEqual([]);
	});

	test('when one of the accounts is gone', async () => {
		store.rows.set(t.users, [account(KEPT)]);
		await expect(merge()).rejects.toMatchObject({ status: 404 });
		expect(store.writes).toEqual([]);
	});

	test("when the other one is an administrator's", async () => {
		store.rows.set(t.users, [account(KEPT), account(GONE, { isAdmin: true })]);
		await expect(merge()).rejects.toMatchObject({
			status: 409,
			message: "An administrator's account cannot be deleted"
		});
		expect(store.writes).toEqual([]);
	});

	test.each([
		['a task', t.claudeTaskRuns, () => ({ state: 'running', until: soon() })],
		['an answer', t.chatRuns, () => ({ state: 'running', heartbeatAt: new Date() })]
	])('while an assistant works on %s', async (_, table, run) => {
		store.rows.set(table, [run()]);
		await expect(merge()).rejects.toMatchObject(BUSY);
		expect(about(t.users)).toEqual([]);
	});

	test('but not by work that ended or was abandoned', async () => {
		store.rows.set(t.claudeTaskRuns, [
			{ state: 'done', until: soon() },
			{ state: 'running', until: ago() }
		]);
		store.rows.set(t.chatRuns, [
			{ state: 'running', heartbeatAt: ago() },
			{ state: 'running', heartbeatAt: null }
		]);
		await expect(merge()).resolves.toBeUndefined();
	});

	test('by a save at the same moment, and any other failure stays one', async () => {
		const failure = (code: string) => Object.assign(new Error('failed query'), { cause: { code } });
		store.failures.set(t.foods, failure('40P01'));
		await expect(merge()).rejects.toMatchObject(BUSY);
		store.failures.set(t.foods, failure('23505'));
		await expect(merge()).rejects.toThrow('failed query');
		expect(unlinkUploads).not.toHaveBeenCalled();
		expect(notifyWidgetChange).not.toHaveBeenCalled();
	});
});
