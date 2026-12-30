// Run from the repository root:
//   backend/tools/bun.sh --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/chatactions.ts
import { mock } from 'bun:test';
import { randomizer } from './lib';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

mock.module('../../../src/lib/server/db.ts', () => ({ getDB: () => null }));
const root = '../../../src/lib/server/claude/chat';
const changes = await import(`${root}/changes`);
const labels = await import(`${root}/labels`);
const policy = await import(`${root}/policy`);
const approvals = await import(`${root}/approvals`);
const { describeValue } = await import(`${root}/previews`);
const { ALL_NUTRIENT_KEYS } = await import('../../../src/lib/nutrients');

const r = randomizer(7);

type Vector = { args: unknown[]; result?: unknown; error?: string };
const vectors: Record<string, Vector[]> = {};
const add = async (group: string, fn: (...args: any[]) => unknown, calls: unknown[][]) => {
	vectors[group] = [];
	for (const args of calls) {
		const input = JSON.parse(JSON.stringify(args));
		try {
			vectors[group].push({ args: input, result: (await fn(...structuredClone(input))) ?? null });
		} catch (error) {
			vectors[group].push({ args: input, error: (error as Error).message });
		}
	}
};
const times = <T>(n: number, make: (i: number) => T) =>
	Array.from({ length: n }, (_, i) => make(i));
const locale = () => r.pick(['en', 'de'] as const);

const numbers = [
	0,
	-0.0001,
	0.05,
	0.15,
	0.25,
	0.35,
	1.005,
	1.0000005,
	2.5,
	-2.5,
	9.995,
	99.95,
	999.95,
	999.9999999,
	1000,
	1234.5,
	9999.5,
	1e6,
	1234567.891,
	-1234567.891,
	1e15,
	1e21,
	1.7976931348623157e308,
	5e-7,
	5e-8,
	4.9999999e-7,
	5e-324,
	123456789012345680000,
	0.1 + 0.2
];
await add(
	'formatNumber',
	(value: number, l, digits: number) => labels.formatNumber(value, l, digits),
	[
		...numbers.flatMap((n) => [0, 1, 2, 6].map((d) => [n, locale(), d])),
		...times(600, () => [
			(r.chance(0.5) ? 1 : -1) * Number((r.next() * 10 ** r.int(9)).toFixed(r.int(9))),
			locale(),
			r.pick([0, 1, 2, 6])
		])
	]
);

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
await add('formatDate', (date: string, l) => labels.formatDate(date, l), [
	...[
		'2026-12-28',
		'0000-01-01',
		'0000-03-01',
		'0001-01-01',
		'0099-09-09',
		'1582-10-10',
		'9999-12-31',
		'2026-02-29',
		'2026-02-30',
		'2026-02-31',
		'2026-04-31',
		'2026-13-01',
		'2026-00-10',
		'2026-01-00',
		'2026-01-32',
		'abc',
		'',
		'2026-1-1',
		'2026-09-05 '
	].flatMap((d) => [
		[d, 'en'],
		[d, 'de']
	]),
	...times(200, () => [`${pad(r.int(2200), 4)}-${pad(r.int(14))}-${pad(r.int(33))}`, locale()])
]);

const zones = [
	'UTC',
	'Europe/Zurich',
	'europe/zurich',
	'America/New_York',
	'Asia/Kolkata',
	'Asia/Kathmandu',
	'Australia/Lord_Howe',
	'Pacific/Chatham',
	'America/Sao_Paulo',
	'Africa/Cairo',
	'+05:30',
	'-0930',
	'US/Pacific',
	'Etc/GMT-14',
	'Nowhere/City',
	''
];
await add(
	'formatDateTime',
	(ms: number, l, zone: string) => labels.formatDateTime(new Date(ms), l, zone),
	[
		...zones.flatMap((z) => [
			[Date.UTC(2026, 11, 31, 23, 59, 59, 999), 'en', z],
			[Date.UTC(2026, 2, 29, 1), 'de', z]
		]),
		...times(400, () => [r.int(2 ** 31) * 1000 + r.int(1000), locale(), r.pick(zones.slice(0, -2))])
	]
);

await add(
	'formatWeekday',
	(day: number, l) => labels.formatWeekday(day, l),
	times(24, (i) => i - 9).flatMap((d) => [
		[d, 'en'],
		[d, 'de']
	])
);
await add(
	'toLocale',
	(value: string) => labels.toChatLocale(value),
	[
		null,
		'',
		'de',
		'DE',
		'de-CH',
		'de_CH',
		'en',
		'en-US',
		'fr',
		'fr-CH',
		'-de',
		'deu',
		' de',
		'De-'
	].map((v) => [v])
);

const tools = Object.keys(policy.CHAT_TOOL_POLICY);
await add(
	'toolLabel',
	(name: string, l) => labels.toolLabel(name, l),
	[...tools, 'web_search', 'web_fetch', 'stopped', 'nope', '', 'constructor'].flatMap((name) => [
		[name, 'en'],
		[name, 'de']
	])
);
await add(
	'kinds',
	(name: string) => {
		const p = policy.chatToolPolicy(name);
		return (
			p && {
				kind: p.kind,
				reason: (p as any).reason ?? '',
				before: (p as any).readsEntryBefore ?? false,
				approval: (p as any).approval ?? ''
			}
		);
	},
	[...tools, 'nope', 'toString', ''].map((name) => [name])
);

const ids = ['a', 'b', 'Z', 'ä', '10', '9', '', null, 5, '🥨'];
const days = [
	'2026-12-28',
	'2026-01-01',
	'2025-12-31',
	'2026-13-99',
	'today',
	'2026-1-1',
	'',
	null,
	3
];
const domain = () => r.pick(changes.chatChangeDomainValues);
const oneChange = () =>
	changes.change(domain(), {
		...(r.chance(0.5) ? { dates: r.list(4, () => r.pick(days)) as string[] } : {}),
		...(r.chance(0.5) ? { ids: r.list(4, () => r.pick(ids)) as string[] } : {})
	});
await add(
	'merge',
	(list) => ({ merged: changes.mergeChanges(list), domains: changes.changedDomains(list) }),
	times(200, () => [r.list(6, oneChange)])
);
await add(
	'parse',
	(value) => changes.parseChanges(value),
	[
		null,
		{},
		'entries',
		[],
		[null, 1, 'entries', [], {}, { domain: 'nope' }, { domain: 5 }, { domain: 'goals', extra: 1 }],
		[
			{ ids: ['1'], domain: 'foods' },
			{ dates: ['2026-01-01'], domain: 'entries' }
		]
	].map((v) => [v])
);

// A value of a tool input, picked so that every branch of the policy is taken.
const scalar = () =>
	r.pick<unknown>([
		undefined,
		undefined,
		null,
		'',
		'x',
		'2026-12-28',
		0,
		1500,
		true,
		false,
		[],
		['x'],
		{}
	]);
const ingredient = () =>
	r.pick<unknown>([{ foodId: 'f' }, { food: { name: 'Zinc' } }, {}, null, 'x', 5]);
const input = () => {
	const out: Record<string, unknown> = {};
	const set = (key: string, make: () => unknown, chance = 0.35) => {
		if (!r.chance(chance)) return;
		const value = make();
		if (value !== undefined) out[key] = value;
	};
	for (const key of [
		'foodId',
		'recipeId',
		'keeperId',
		'supplementId',
		'entryId',
		'weightId',
		'id',
		'fastId',
		'reminderId',
		'mealTypeId',
		'plannedMealId',
		'date',
		'toDate',
		'name',
		'totalServings',
		'cookedWeight',
		'calories',
		'servingSize',
		'servingUnit',
		'fiber',
		'waterMl',
		'notes',
		'activityCalories',
		'activityNote',
		'steps',
		'includeRecipes'
	])
		set(key, scalar, 0.2);
	set(r.pick(ALL_NUTRIENT_KEYS), scalar, 0.2);
	set('imageUrl', () => r.pick([null, '', '/uploads/a.webp', '/uploads/b.webp']));
	set('force', () => r.pick([true, false, 'true']), 0.2);
	set('labels', () => r.pick([[], ['soup'], null, '']), 0.5);
	set('sourceIds', () => r.pick<unknown>([['a', 'b', 'a', 5], [], 'x']));
	set('ingredients', () => r.pick([r.list(3, ingredient), 'x', null]), 0.3);
	set(
		'meals',
		() =>
			r.pick<unknown>([
				[{ date: '2026-12-30' }, { date: 5 }, null, 'x', { date: '2026-12-29' }],
				[],
				'x'
			]),
		0.6
	);
	set('favoriteMealTimeframes', () => r.pick([[], [{}], null]), 0.1);
	set(
		'visibleNutrients',
		() => r.pick<unknown>([['sugar', 'sodium'], ['sodium'], [], ['sugar', 'sodium', 'iron'], null]),
		0.3
	);
	set('pinnedInsights', () => r.pick<unknown>([['tef'], [], ['tef', 'x'], 'tef']), 0.3);
	set(
		'customNutrientReferences',
		() => r.pick<unknown>([{ iron: 1, zinc: 2 }, { iron: 1 }, {}, null, 'x', 5]),
		0.3
	);
	return out;
};
const result = () =>
	r.pick<unknown>([
		null,
		{},
		{ blocked: true },
		{ blocked: 'true' },
		{
			foodId: 'f1',
			recipeId: 'r1',
			supplementId: 's1',
			reminderId: 'm1',
			fastId: 'a1',
			mealTypeId: 't1',
			date: '2026-12-20',
			entryId: 'entry-1'
		},
		{
			entryId: 'gone',
			logged: { date: '2026-12-15' },
			items: [{ id: 'b' }, { id: 'a' }, {}, { id: 5 }]
		},
		{ entryId: 5, logged: 'x', items: 'x', date: 'soon' }
	]);

const writers = tools.filter((name) =>
	['write', 'confirm'].includes(policy.CHAT_TOOL_POLICY[name]!.kind)
);
const calls: unknown[] = [];
const changeLookup = {
	today: async () => (calls.push(['today']), '2026-12-28'),
	entryDate: async (id: unknown) => (
		calls.push(['entryDate', id ?? null]),
		id === 'entry-1' || id === 'x' ? '2026-12-27' : null
	)
};
await add(
	'changes',
	async (name: string, given: any, out: any, before: string | null) => {
		calls.length = 0;
		const p = policy.chatToolPolicy(name) as any;
		const list = await p.changes({
			input: given,
			result: out,
			entryDateBefore: before,
			lookup: changeLookup
		});
		return { list, calls: [...calls] };
	},
	writers.flatMap((name) =>
		times(25, () => [name, input(), result(), r.pick([null, '2026-12-01'])])
	)
);
await add(
	'possibleChanges',
	(name: string, given: any) => policy.possibleChanges(name, given),
	[...tools, 'nope'].flatMap((name) => times(4, () => [name, input()]))
);

type State = {
	inUse: boolean;
	entries: boolean;
	photo: string | null;
	day: Record<string, unknown> | null;
	labels: string[];
};
const state = (): State => ({
	inUse: r.chance(0.5),
	entries: r.chance(0.5),
	photo: r.pick([null, '/uploads/a.webp']),
	day: r.pick([
		null,
		{},
		{ notes: 'n', waterMl: 0, activityCalories: 3, activityNote: '' },
		{ notes: null, waterMl: 100 }
	]),
	labels: r.pick([[], ['soup']])
});
const lists = {
	visibleNutrients: ['sodium', 'sugar'],
	pinnedInsights: ['tef'],
	customNutrientReferences: ['iron', 'zinc']
};
const askers = tools.filter((name) => (policy.CHAT_TOOL_POLICY[name] as any).confirmWhen);
const asks = async (name: string, given: any, s: State) => {
	calls.length = 0;
	const see = (...call: unknown[]) => void calls.push(call.map((v) => v ?? null));
	const asks = await policy.needsConfirmation(policy.chatToolPolicy(name)!, given, {
		foodInUse: async (id) => (see('inUse', id), s.inUse),
		recipeHasEntries: async (id) => (see('entries', id), s.entries),
		photoOf: async (table, id) => (see('photo', table, id), s.photo),
		dayProperties: async (date) => (see('day', date), s.day),
		assistantLabels: async (table, id) => (see('labels', table, id), s.labels),
		preferenceLists: async () => (see('preferences'), lists)
	});
	return { asks, calls: [...calls] };
};
await add('needsConfirmation', asks, [
	...askers.flatMap((name) => times(250, () => [name, input(), state()])),
	...tools
		.filter((n) => policy.CHAT_TOOL_POLICY[n]!.kind !== 'excluded')
		.flatMap((name) => times(3, () => [name, input(), state()]))
]);

await add(
	'approvalsFor',
	(name: string, given: any) => policy.approvalsFor(policy.chatToolPolicy(name)!, given),
	tools.flatMap((name) => [{}, { force: true }, { force: 'true' }].map((given) => [name, given]))
);
// Every combination of the six switches.
const switches = times(64, (i) =>
	Object.fromEntries(
		['all', ...approvals.CHAT_APPROVAL_KINDS].map((kind, bit) => [kind, ((i >> bit) & 1) === 1])
	)
);
await add(
	'approvalsContext',
	(given: any) => approvals.approvalsContext(given),
	switches.map((given) => [given])
);
await add(
	'preApproved',
	(given: any, needed: any) => approvals.isPreApproved(given, needed),
	switches.flatMap((given) => [
		[given, []],
		...approvals.CHAT_APPROVAL_KINDS.map((kind: string) => [given, [kind]]),
		[given, ['libraryDeletes', 'diaryDeletes']],
		[given, ['libraryChanges', 'bulkChanges']]
	])
);

const value = (depth = 0): unknown =>
	r.pick<() => unknown>([
		() => null,
		() => 'plain',
		() => r.pick(['id-1', 'id-2', 'ID-1', '']),
		() => r.pick(numbers),
		() => r.chance(0.5),
		() => (depth > 2 ? [] : r.list(3, () => value(depth + 1))),
		() =>
			depth > 2
				? {}
				: Object.fromEntries(
						r.list(4, () => [
							r.pick(['id', 'foodId', 'name', 'Id', 'kid', '2', '1', 'ident']),
							value(depth + 1)
						])
					)
	])();
await add(
	'describeValue',
	(v: unknown, l) =>
		describeValue(
			v,
			new Map([
				['id-1', 'Apfel'],
				['id-2', '']
			]),
			l
		),
	times(400, () => [value(), locale()])
);

// Every field every write takes, alone, where each lookup would give a reason to ask: the random
// inputs above cannot name a field that is added to a condition later.
const surface = JSON.parse(
	readFileSync(join(import.meta.dir, '../../../docs/mcp-tools.json'), 'utf8')
);
const fieldsOf = (name: string): string[] =>
	Object.keys(
		surface.paths[`/tools/${name}`].post.requestBody?.content['application/json'].schema
			.properties ?? {}
	);
const loaded: State = {
	inUse: true,
	entries: true,
	photo: '/uploads/a.webp',
	day: { notes: 'n', waterMl: 1, activityCalories: 1, activityNote: 'a' },
	labels: ['soup']
};
const before = vectors.needsConfirmation!;
await add(
	'needsConfirmation',
	asks,
	tools
		.filter((name) => policy.CHAT_TOOL_POLICY[name]!.kind === 'write')
		.flatMap((name) =>
			[...fieldsOf(name), 'force'].flatMap((field) =>
				[null, [], 'x', true].map((v) => [name, { [field]: v }, loaded])
			)
		)
);
vectors.needsConfirmation = [...before, ...vectors.needsConfirmation!];

// A change to what was ported fails the Go test until the answers are recorded again.
await add(
	'source',
	(path: string) =>
		createHash('sha256')
			.update(readFileSync(join(import.meta.dir, '../../..', path)))
			.digest('hex'),
	['policy', 'changes', 'labels', 'previews'].map((file) => [
		`src/lib/server/claude/chat/${file}.ts`
	])
);

const dir = join(import.meta.dir, '../../internal/chat/actions/testdata');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'vectors.json'), JSON.stringify(vectors));
console.log(
	Object.entries(vectors)
		.map(([k, v]) => `${k} ${v.length}`)
		.join(', ')
);
