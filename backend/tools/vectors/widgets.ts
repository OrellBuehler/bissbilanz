import { generateKeyPairSync } from 'node:crypto';
import { CLIENT_PLATFORMS } from '$lib/client-version';
import type { ClientInfo } from '$lib/server/client-version';
import { randomizer, record, write } from './lib';

const captured: string[] = [];
let log: unknown[] | null = null;

Bun.plugin({
	name: 'sentry',
	setup(build) {
		build.module('@sentry/sveltekit', () => ({
			loader: 'object',
			exports: {
				captureMessage: (message: string) => (log ? log.push(['message', message]) : null),
				captureException: () => (log ? log.push(['capture']) : null),
				addBreadcrumb: () => {}
			}
		}));
	}
});
console.error = (...args: unknown[]) => void captured.push(String(args[0]));

const { createWidgetNotifier } = await import('$lib/server/widgets/notify');
const { buildWidgetPush, classifyApnsResponse } = await import('$lib/server/widgets/apns');
const { affectsWidgets, changesWidgetGoals } = await import('$lib/server/widgets/triggers');
const { formatDailyStatus } = await import('$lib/server/mcp/format');
const { requiredMinimum, updateRequiredResponse } = await import('$lib/server/client-version');

const r = randomizer(7);

const uuid = '0f8fad5b-d9cb-469f-a165-70867728950e';
const roots = [
	'entries',
	'goals',
	'day-properties',
	'weight',
	'foods',
	'recipes',
	'supplements',
	'ai-tasks',
	'account',
	'meal-types',
	'sleep',
	'preferences',
	'fasting',
	'widgets',
	'meal-plan'
];
const tails = [
	'',
	'/',
	`/${uuid}`,
	`/${uuid.toUpperCase()}`,
	`/${uuid}/`,
	`/${uuid}/log`,
	`/${uuid}/log/2026-01-01`,
	`/${uuid}/log/2026-01-01/x`,
	'/x/log',
	'/merge',
	'/batch',
	'/import',
	'/x',
	'/x/y',
	'/copy',
	'/latest',
	'/x/proposal/accept',
	'/x/proposal/reject',
	'/2026-01-01'
];
const paths = [
	...roots.flatMap((root) => tails.map((tail) => `/api/${root}${tail}`)),
	'/api',
	'/api/Foods/' + uuid,
	'/api/GOALS',
	'/de/api/goals',
	`/api/foods/${uuid.slice(1)}`
];
const affects = paths.flatMap((path) => [
	['POST', path, 200] as [string, string, number],
	[
		r.pick(['GET', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'post']),
		path,
		r.pick([200, 201, 204, 302, 399, 400, 404, 409, 500])
	] as [string, string, number]
]);
for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) affects.push([method, '/api/goals', 200]);
for (const status of [399, 400]) affects.push(['POST', '/api/goals', status]);

const changes = [
	{},
	{ activityGoalAdjustment: false },
	{ activityGoalAdjustment: null },
	{ activityCreditPercent: 0 },
	{ showChartWidget: true },
	[],
	['activityGoalAdjustment'],
	null,
	'activityGoalAdjustment',
	3,
	true
].map((v) => [v] as [unknown]);

const reasons = [
	undefined,
	'',
	'BadDeviceToken',
	'ExpiredProviderToken',
	'BadTopic',
	'DeviceTokenNotForTopic',
	'InvalidPushType',
	'MissingTopic',
	'TopicDisallowed',
	'BadCertificate',
	'BadCertificateEnvironment',
	'Forbidden',
	'InvalidProviderToken',
	'MissingProviderToken',
	'UnrelatedKeyIdInToken',
	'Unregistered',
	'TooManyRequests'
];
const responses = [200, 201, 400, 403, 404, 405, 410, 413, 429, 500, 503].flatMap((status) =>
	reasons.map((reason) => [status, reason ?? ''] as [number, string])
);

const apns = {
	keyId: 'KEY1234567',
	teamId: 'TEAM123456',
	privateKey: '',
	bundleId: 'com.example.app'
};
const builds = [0, 999, 1_800_000_000_000, 1_800_000_000_999].flatMap((now) =>
	(['sandbox', 'production'] as const).map(
		(environment) => [environment, 'a1b2', 'jwt', now] as const
	)
);

const meal = () =>
	r.pick([
		'Breakfast',
		'Lunch',
		'Snacks',
		'Frühstück 🥐',
		'10',
		'2',
		'constructor',
		'__proto__',
		'toString',
		''
	]);
const amount = () =>
	r.pick([0, 0.05, 0.15, 1.005, 2.5, 33.333, 100.5, 1234.5, null, r.next() * 700]);
const entry = () => ({
	calories: amount() ?? 0,
	protein: amount() ?? 0,
	carbs: amount() ?? 0,
	fat: amount() ?? 0,
	fiber: amount() ?? 0,
	servings: r.pick([0, 0.5, 1, 1.5, 3, 0.333]),
	mealType: meal()
});
const goal = () => r.pick([0, -5, 1, 33.5, 150, 2000, 2000.4, r.next() * 3000]);
const statuses = Array.from({ length: 500 }, () => [
	{
		entries: r.list(7, entry),
		goals: r.chance(0.8)
			? {
					userId: 'u',
					calorieGoal: goal(),
					proteinGoal: goal(),
					carbGoal: goal(),
					fatGoal: goal(),
					fiberGoal: goal(),
					sodiumGoal: r.chance(0.5) ? null : 2000
				}
			: null,
		dayProperties: r.chance(0.7)
			? {
					isFastingDay: r.chance(0.3),
					waterMl: r.pick([null, 0, 1500]),
					activityCalories: r.pick([null, 0, -3, 1, 250, 999]),
					activityNote: r.pick([null, '', 'Lauf'])
				}
			: null,
		preferences: r.chance(0.7)
			? {
					activityGoalAdjustment: r.chance(0.7),
					activityCreditPercent: r.pick([0, 1, 50, 100])
				}
			: null
	}
]);

// The notifier, driven on a virtual clock. Keys are made anew for each run, here and in the test. Timers fire in the order of their time and creation.
const START = 1_800_000_000_000;
let clock = START;
let sequence = 0;
const timers = new Map<number, { at: number; fire: () => void }>();
const realSetTimeout = globalThis.setTimeout;
const settle = () => new Promise((done) => realSetTimeout(done, 15));
globalThis.setTimeout = ((fire: () => void, delay = 0) => {
	const id = ++sequence;
	timers.set(id, { at: clock + Math.max(delay, 0), fire });
	return { id, unref: () => {} };
}) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((timer?: { id: number }) => {
	if (timer) timers.delete(timer.id);
}) as unknown as typeof clearTimeout;

type Installation = {
	id: string;
	user: string;
	pushToken: string | null;
	environment: 'sandbox' | 'production';
	originFamilyId: string | null;
	lastPushedAt: number | null;
};
type Reply = { status?: number; reason?: string; error?: boolean; during?: Op[] };
type Op =
	| { notify: [string, string | null] }
	| { advance: number }
	| { reply: Reply }
	| { install: Installation }
	| { remove: string }
	| { failStore: number }
	| { failTargets: number }
	| { configured: boolean };
type Script = { key: string; ops: Op[] };

const pem = generateKeyPairSync('ec', { namedCurve: 'P-256' })
	.privateKey.export({ type: 'pkcs8', format: 'pem' })
	.toString();
const keys: Record<string, string> = {
	good: pem.replace(/\n/g, '\\n'),
	junk: '-----BEGIN PRIVATE KEY-----\\nAAAA\\n-----END PRIVATE KEY-----',
	prefixed: 'x' + pem
};

const simulate = async ({ key, ops }: Script) => {
	const out: unknown[] = [];
	log = out;
	clock = START;
	timers.clear();
	const installations: Installation[] = [];
	const replies: Reply[] = [];
	let configured = true;
	let failStore = 0;
	let failTargets = 0;
	const fail = () => {
		if (failStore > 0) {
			failStore--;
			throw new Error('store');
		}
	};
	const at = () => clock - START;
	let run: (list: Op[]) => Promise<void>;
	const notifier = createWidgetNotifier({
		config: () => (configured ? { ...apns, privateKey: keys[key] } : null),
		now: () => clock,
		transport: () => async (request) => {
			const [, claims] = request.headers.authorization.split(' ')[1].split('.');
			out.push([
				'send',
				at(),
				request.path,
				request.headers['apns-expiration'],
				JSON.parse(Buffer.from(claims, 'base64url').toString()).iat
			]);
			const reply = replies.shift() ?? { status: 200 };
			if (reply.during) await run(reply.during);
			if (reply.error) throw new Error('down');
			return { status: reply.status!, reason: reply.reason };
		},
		store: {
			targets: async (userId) => {
				if (failTargets > 0) {
					failTargets--;
					throw new Error('targets');
				}
				return installations
					.filter((i) => i.user === userId && i.pushToken !== null)
					.map((i) => ({
						id: i.id,
						pushToken: i.pushToken!,
						environment: i.environment,
						originFamilyId: i.originFamilyId,
						lastPushedAt: i.lastPushedAt === null ? null : new Date(START + i.lastPushedAt)
					}));
			},
			markPushed: async (id, when) => {
				fail();
				out.push(['mark', id, when.getTime() - START]);
				for (const i of installations) if (i.id === id) i.lastPushedAt = when.getTime() - START;
			},
			dropToken: async (id, token) => {
				fail();
				out.push(['drop', id, token]);
				for (const i of installations) if (i.id === id && i.pushToken === token) i.pushToken = null;
			}
		}
	});
	const advance = async (ms: number) => {
		const until = clock + ms;
		for (;;) {
			const due = [...timers.entries()]
				.filter(([, t]) => t.at <= until)
				.sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
			if (!due) break;
			timers.delete(due[0]);
			clock = Math.max(clock, due[1].at);
			due[1].fire();
			await settle();
		}
		clock = Math.max(clock, until);
	};
	run = async (list) => {
		for (const op of list) {
			if ('notify' in op) notifier.notify(op.notify[0], op.notify[1]);
			else if ('advance' in op) await advance(op.advance);
			else if ('reply' in op) replies.push(op.reply);
			else if ('install' in op) installations.push({ ...op.install });
			else if ('remove' in op) {
				const i = installations.findIndex((x) => x.id === op.remove);
				if (i >= 0) installations.splice(i, 1);
			} else if ('failStore' in op) failStore = op.failStore;
			else if ('failTargets' in op) failTargets = op.failTargets;
			else configured = op.configured;
		}
	};
	await run(ops);
	out.push(['pending', notifier.pendingUsers(), timers.size]);
	log = null;
	return out;
};

const MIN = 60_000;
const install = (id: string, more: Partial<Installation> = {}): Op => ({
	install: {
		id,
		user: 'u',
		pushToken: `token-${id}`,
		environment: 'production',
		originFamilyId: null,
		lastPushedAt: null,
		...more
	}
});
const write_ = (origin: string | null = null, user = 'u'): Op => ({ notify: [user, origin] });
const wait = (advance: number): Op => ({ advance });
const reply = (status?: number, reason?: string, during?: Op[]): Op => ({
	reply: status === undefined ? { error: true, during } : { status, reason, during }
});
const times = <T>(n: number, v: T) => Array.from({ length: n }, () => v);

const fixed: Script[] = [
	{ key: 'good', ops: [install('a'), write_(), wait(14_999), write_(), wait(1), wait(30 * MIN)] },
	{
		key: 'good',
		ops: [
			install('a', { originFamilyId: 'fa' }),
			install('b', { originFamilyId: 'fb' }),
			install('c', { lastPushedAt: -14 * MIN }),
			write_('fa'),
			wait(15_000),
			wait(20 * MIN),
			write_('fa'),
			write_('fb'),
			wait(20 * MIN)
		]
	},
	...[
		[410],
		[400, 'BadDeviceToken'],
		[400, 'BadTopic'],
		[403, 'ExpiredProviderToken'],
		[403, 'InvalidProviderToken'],
		[429, 'TooManyRequests'],
		[503],
		[404, 'BadPath'],
		[405],
		[undefined]
	].map(([status, reason]): Script => ({
		key: 'good',
		ops: [
			install('a'),
			install('b'),
			reply(status as number, reason as string),
			reply(status as number, reason as string),
			write_(),
			wait(15_000),
			write_(),
			wait(15_000),
			wait(30 * MIN),
			wait(40 * MIN),
			write_(),
			wait(3 * 60 * MIN)
		]
	})),
	// Retries until they are spent, then a new write, then long after.
	{
		key: 'good',
		ops: [
			install('a'),
			...times(12, reply(500)),
			write_(),
			...times(40, wait(30 * MIN)),
			write_(),
			wait(15_000),
			write_(),
			wait(9 * 60 * MIN),
			write_(),
			wait(15_000),
			wait(5 * 60 * MIN)
		]
	},
	// An expired token is signed anew only once it is old enough, and on its own after 40 minutes.
	{
		key: 'good',
		ops: [
			install('a'),
			reply(403, 'ExpiredProviderToken'),
			write_(),
			wait(15_000),
			wait(15 * MIN),
			write_(),
			wait(16 * MIN),
			write_(),
			wait(15_000),
			reply(403, 'ExpiredProviderToken'),
			write_(),
			wait(25 * MIN),
			wait(20 * MIN),
			write_(),
			wait(15_000),
			wait(50 * MIN),
			write_(),
			wait(15_000)
		]
	},
	// Writes while a push is under way, one of them long enough for the timer to fire.
	{
		key: 'good',
		ops: [
			install('a'),
			install('b'),
			reply(200, undefined, [write_(), wait(5000)]),
			write_(),
			wait(15_000),
			wait(16 * MIN),
			reply(200, undefined, [write_(), wait(40_000)]),
			write_(),
			wait(15_000),
			wait(16 * MIN)
		]
	},
	{
		key: 'good',
		ops: [
			install('a'),
			{ failStore: 3 },
			reply(200),
			write_(),
			wait(15_000),
			reply(410),
			write_(),
			wait(16 * MIN),
			reply(400, 'BadDeviceToken'),
			write_(),
			wait(16 * MIN),
			{ failTargets: 1 },
			write_(),
			wait(16 * MIN),
			{ configured: false },
			write_(),
			wait(MIN),
			{ configured: true },
			write_(),
			{ configured: false },
			wait(MIN),
			{ configured: true },
			write_(),
			{ remove: 'a' },
			wait(20 * MIN)
		]
	},
	{
		key: 'good',
		ops: [
			install('a'),
			install('b', { user: 'v', environment: 'sandbox' }),
			reply(403, 'Forbidden'),
			write_(null, 'u'),
			wait(1000),
			write_(null, 'v'),
			wait(20_000),
			wait(61 * MIN)
		]
	},
	...['junk', 'prefixed'].map((key): Script => ({
		key,
		ops: [install('a'), write_(), wait(15_000), write_(), wait(61 * MIN), write_(), wait(MIN)]
	}))
];

const random = (): Script => {
	const origin = () => r.pick([null, 'fa', 'fb']);
	const user = () => r.pick(['u', 'v']);
	const ops: Op[] = Array.from({ length: 1 + r.int(3) }, (_, i) =>
		install(`i${i}`, {
			user: user(),
			originFamilyId: origin(),
			lastPushedAt: r.pick([null, null, -20 * MIN, -10 * MIN])
		})
	);
	for (let n = 8 + r.int(20); n > 0; n--) {
		const kind = r.int(10);
		if (kind < 4) ops.push(write_(origin(), user()));
		else if (kind < 7)
			ops.push(wait(r.pick([1000, 15_000, 16 * MIN, 31 * MIN, 61 * MIN, 250 * MIN])));
		else if (kind < 9) {
			const answer = r.pick([
				[200],
				[410],
				[429],
				[500],
				[undefined],
				[400, 'BadDeviceToken'],
				[403, 'ExpiredProviderToken'],
				[400, 'MissingTopic']
			]);
			ops.push(reply(answer[0] as number, answer[1] as string));
		} else ops.push(install(`n${n}`, { user: user(), originFamilyId: origin() }));
	}
	ops.push(wait(61 * MIN));
	return { key: 'good', ops };
};

const notifications = [];
for (const script of [...fixed, ...Array.from({ length: 60 }, random)]) {
	notifications.push({ args: [script], result: await simulate(script) });
}

write('widgets', {
	classify: record(
		(status: number, reason: string) =>
			classifyApnsResponse({ status, reason: reason || undefined }),
		responses
	),
	build: record(
		(environment: 'sandbox' | 'production', device: string, token: string, now: number) =>
			buildWidgetPush(apns, environment, device, token, now),
		builds.map((b) => [...b])
	),
	notify: notifications
});
write('widgets/routes', { status: record(formatDailyStatus, statuses as never) });
const oldApps: [ClientInfo, string | null][] = CLIENT_PLATFORMS.flatMap((platform) =>
	['0.0.1', '1.52.9', '1.53.0', '1.53.0-beta', 'v1.53.1', '1.100.0', '2.0.0'].flatMap((version) =>
		['1.53.0', 'v1.53.0', '2.0.0-rc.1', '1.53', '', null].map(
			(minimum): [ClientInfo, string | null] => [{ platform, version }, minimum]
		)
	)
);
const outdated = await Promise.all(
	oldApps.map(async ([client, minimum]) => {
		const required = requiredMinimum(
			client,
			minimum === null ? {} : { [client.platform]: minimum }
		);
		if (required === null) return { args: [client, minimum], result: null };
		const response = updateRequiredResponse(client.platform, required);
		const { status, headers } = response;
		const sent = [headers.get('content-type'), headers.get('x-client-min-version')];
		return { args: [client, minimum], result: [status, ...sent, await response.text()] };
	})
);

write('hooks', {
	affects: record(affectsWidgets, affects),
	changes: record(changesWidgetGoals, changes),
	outdated
});
process.exit(0);
