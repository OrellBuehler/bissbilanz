import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { isNull } from 'drizzle-orm';
import { buildRecap } from '$lib/recap/build';
import { yearRecaps } from '$lib/server/schema';
import { createMockDB } from '../helpers/mock-db';
import { at, fullDiary, isoDay } from '../helpers/recap-diary';

const { db, queueResults, reset, getCalls } = createMockDB();
const captureException = vi.fn();

vi.mock('$lib/server/db', () => ({ getDB: () => db }));
vi.mock('$lib/server/preferences', () => ({ getUserTimeZone: async () => 'UTC' }));
vi.mock('@sentry/sveltekit', () => ({ captureException }));

const { gatherRecapInput, getRecap, listRecaps, updateRecapShare } =
	await import('$lib/server/recaps');

const user = { id: 'user-1' };
const admin = { id: 'user-1', isAdmin: true };
const recap = buildRecap(fullDiary())!;
const stored = (overrides = {}) => ({
	userId: user.id,
	year: 2026,
	version: recap.version,
	data: recap,
	shareItems: ['days'],
	finalizedAt: null,
	...overrides
});

const row = (overrides = {}) => ({
	date: '2026-03-01',
	meal: 'Lunch',
	foodId: 'rice',
	recipeId: null,
	supplementId: null,
	supplementName: null,
	servings: 2,
	eatenAt: null,
	foodName: 'Rice',
	calories: 300,
	protein: 10,
	carbs: 20,
	fat: 5,
	fiber: 1,
	...overrides
});
const diary = (days: number) =>
	Array.from({ length: days }, (_, day) =>
		row({ date: isoDay(2026, day), eatenAt: new Date(at(2026, day, 720)) })
	);
const gathered = (entries: unknown) => [entries, [], [{ days: 0 }], [], [], [], [], []];
const broken = { then: (_: unknown, reject: (error: Error) => void) => reject(new Error('down')) };

const now = (day: string) => vi.setSystemTime(new Date(`${day}T12:00:00Z`));
const written = () => getCalls().find((call) => call.method === 'values')?.args[0];
const wrote = () => getCalls().some((call) => ['insert', 'update'].includes(call.method));

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	captureException.mockClear();
	reset();
	now('2026-12-31');
});
afterEach(() => vi.useRealTimers());

describe('gathering the diary', () => {
	test('multiplies servings and names every kind of food', async () => {
		queueResults([
			[
				row({ eatenAt: new Date('2026-03-01T11:00:00Z') }),
				row({ foodId: null, recipeId: 'curry', foodName: 'Curry' }),
				row({ foodId: null, foodName: ' Snack Bar ' }),
				row({ foodId: null, foodName: null }),
				row({ supplementId: 's1', supplementName: 'Zinc' }),
				row({ supplementId: 's1', supplementName: 'Zinc' })
			],
			[
				{ foodId: 'rice', recipeId: null },
				{ foodId: null, recipeId: null }
			],
			[{ days: 12 }],
			[
				{ date: '2026-03-01', kg: 80 },
				{ date: '2026-03-01', kg: 79 }
			],
			[
				{ date: '2026-03-01', minutes: 440, bedtime: new Date('2026-02-28T22:00:00Z') },
				{ date: '2026-03-02', minutes: 450, bedtime: null, wakeTime: null }
			],
			[
				{ date: '2026-03-01', ml: 1500 },
				{ date: '2026-03-02', ml: null }
			],
			[
				{
					startedAt: new Date('2026-03-01T20:00:00Z'),
					endedAt: new Date('2026-03-02T12:00:00Z')
				}
			],
			[{ waterGoalMl: 2500 }]
		]);
		const input = await gatherRecapInput(user.id, 2026, 'UTC');
		expect(input.entries[0]).toEqual({
			date: '2026-03-01',
			meal: 'Lunch',
			food: 'food:rice',
			name: 'Rice',
			calories: 600,
			protein: 20,
			carbs: 40,
			fat: 10,
			fiber: 2,
			eatenAt: '2026-03-01T11:00:00.000Z',
			supplement: false
		});
		expect(input.entries.slice(1, 4).map((entry) => entry.food)).toEqual([
			'recipe:curry',
			'quick:snack bar',
			null
		]);
		expect(input).toMatchObject({
			waterGoalMl: 2500,
			earlier: { days: 12, foods: ['food:rice'] },
			weights: [{ date: '2026-03-01', kg: 79 }],
			supplements: [{ date: '2026-03-01', name: 'Zinc' }],
			water: [{ date: '2026-03-01', ml: 1500 }],
			fasts: [{ startedAt: '2026-03-01T20:00:00.000Z', endedAt: '2026-03-02T12:00:00.000Z' }]
		});
		expect(input.sleep.map((night) => night.bedtime)).toEqual(['2026-02-28T22:00:00.000Z', null]);
	});

	test('keeps the entries of a deleted supplement apart from the food', async () => {
		queueResults([
			[row({ foodKind: 'supplement' }), row({ foodKind: 'food' })],
			[],
			[],
			[],
			[],
			[],
			[],
			[]
		]);
		const input = await gatherRecapInput(user.id, 2026, 'UTC');
		expect(input.entries.map((entry) => entry.supplement)).toEqual([true, false]);
	});

	test('falls back to the default water goal', async () => {
		queueResults([[], [], [], [], [], [], [], []]);
		expect(await gatherRecapInput(user.id, 2026, 'UTC')).toMatchObject({
			waterGoalMl: 2000,
			earlier: { days: 0, foods: [] }
		});
	});
});

describe('opening a review', () => {
	test('is refused before 31 December', async () => {
		now('2026-12-30');
		queueResults([[]]);
		expect(await getRecap(user, 2026)).toBeNull();
		expect(wrote()).toBe(false);
	});

	test('stores the first look, open for edits, with the share choice of the year before', async () => {
		queueResults([[], ...gathered(diary(100)), [{ shareItems: ['meals'] }], [stored()]]);
		expect(await getRecap(user, 2026)).toMatchObject({ preview: false, finalized: false });
		expect(written()).toMatchObject({ year: 2026, shareItems: ['meals'], finalizedAt: null });
		expect(written().data.days.logged).toBe(100);
	});

	test('freezes it after 7 January', async () => {
		now('2027-01-08');
		const done = stored({ finalizedAt: new Date() });
		queueResults([[stored()], ...gathered(diary(100)), [], [done]]);
		expect(await getRecap(user, 2026)).toMatchObject({ finalized: true });
		expect(written()).toMatchObject({ finalizedAt: new Date(), shareItems: null });
	});

	test('never calculates a frozen one again', async () => {
		now('2029-06-01');
		queueResults([[stored({ finalizedAt: new Date() })], ...gathered(diary(100)), [], [stored()]]);
		expect(await getRecap(user, 2026)).toEqual({
			year: 2026,
			preview: false,
			finalized: true,
			recap,
			shareItems: ['days']
		});
		expect(wrote()).toBe(false);
	});

	test('returns the row another request has just frozen', async () => {
		now('2027-01-08');
		const done = stored({ finalizedAt: new Date() });
		queueResults([[], ...gathered(diary(100)), [], [], [done]]);
		expect(await getRecap(user, 2026)).toMatchObject({ finalized: true });
		const upsert = getCalls().find((call) => call.method === 'onConflictDoUpdate');
		expect(upsert?.args[0].setWhere).toEqual(isNull(yearRecaps.finalizedAt));
	});

	test('needs 60 logged days but keeps what is stored', async () => {
		queueResults([[], ...gathered(diary(59))]);
		expect(await getRecap(user, 2026)).toBeNull();
		queueResults([[stored()], ...gathered(diary(59))]);
		expect((await getRecap(user, 2026))?.recap).toEqual(recap);
		expect(wrote()).toBe(false);
	});

	test('shows the stored one when the calculation fails', async () => {
		queueResults([[stored()], ...gathered(broken)]);
		expect((await getRecap(user, 2026))?.recap).toEqual(recap);
		expect(captureException).toHaveBeenCalledOnce();
		queueResults([[], ...gathered(broken)]);
		await expect(getRecap(user, 2026)).rejects.toThrow('down');
	});

	test('previews the running year for an admin without storing it', async () => {
		now('2026-11-01');
		queueResults([...gathered(diary(100)), []]);
		expect(await getRecap(admin, 2026)).toMatchObject({
			preview: true,
			finalized: false,
			shareItems: null
		});
		expect(wrote()).toBe(false);
	});
});

describe('the list', () => {
	const logged = [
		{ year: 2026, days: 60 },
		{ year: 2027, days: 59 },
		{ year: 2028, days: 300 }
	];

	test('has the stored and the unlocked years with enough days, newest first', async () => {
		now('2028-06-01');
		queueResults([[{ year: 2027 }], logged]);
		expect(await listRecaps(user)).toEqual([
			{ year: 2027, preview: false },
			{ year: 2026, preview: false }
		]);
	});

	test('adds the running year for an admin', async () => {
		now('2028-06-01');
		queueResults([[], logged]);
		expect(await listRecaps(admin)).toEqual([
			{ year: 2028, preview: true },
			{ year: 2026, preview: false }
		]);
	});
});

test('the share choice needs a stored review', async () => {
	queueResults([[{ shareItems: ['days'] }], []]);
	expect(await updateRecapShare(user.id, 2026, ['days'])).toEqual(['days']);
	expect(await updateRecapShare(user.id, 2030, ['days'])).toBeNull();
});
