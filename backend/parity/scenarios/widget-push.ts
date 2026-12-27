import { generateKeyPairSync, verify } from 'node:crypto';
import type { Side } from '../lib/config';
import { scenario, type RequestOptions, type Scenario, type User } from '../lib/scenario';
import { mcp } from '../lib/mcp';
import type { UpstreamCall } from '../lib/upstream';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });

const profile = {
	name: 'widget-push',
	env: {
		APNS_KEY_ID: 'KEY1234567',
		APNS_TEAM_ID: 'TEAM123456',
		APNS_PRIVATE_KEY: privateKey
			.export({ type: 'pkcs8', format: 'pem' })
			.toString()
			.replace(/\n/g, '\\n'),
		APNS_BUNDLE_ID: 'com.example.app'
	}
};

const SIDES: Side[] = ['ts', 'go'];
const DAY = '2026-03-02';
const MINUTE = 60_000;

/** The provider token and the expiry, which are of the moment, as what they say. */
const read = (t: Scenario, call: UpstreamCall) => {
	const { authorization, 'apns-expiration': expiration, ...headers } = call.headers;
	const [header, claims, signature] = authorization.slice('bearer '.length).split('.');
	const decode = (part: string) => Buffer.from(part, 'base64url').toString();
	const { iat, ...rest } = JSON.parse(decode(claims));
	return {
		host: call.host,
		method: call.method,
		path: call.path,
		body: call.body,
		headers: Object.entries(headers).sort(),
		scheme: authorization.split(' ')[0],
		token: {
			header: decode(header),
			claims: decode(claims).replace(String(iat), '<iat>'),
			...rest,
			age: Math.abs(t.now() / 1000 - iat) < 60,
			signed: verify(
				'sha256',
				Buffer.from(`${header}.${claims}`),
				{ key: publicKey, dsaEncoding: 'ieee-p1363' },
				Buffer.from(signature, 'base64url')
			)
		},
		expiresInAnHour: Math.abs(Number(expiration) - t.now() / 1000 - 3600) < 60
	};
};

/** What APNs answers is named by the start of the device token. */
const answers: Record<string, [number, string?]> = {
	ok: [200],
	gone: [410, 'Unregistered'],
	bad: [400, 'BadDeviceToken'],
	later: [429, 'TooManyRequests'],
	error: [500],
	other: [404, 'BadPath'],
	expired: [403, 'ExpiredProviderToken'],
	topic: [400, 'BadTopic']
};

scenario(
	'writes push to the widgets',
	async (t) => {
		const calls: Record<Side, { call: UpstreamCall; read: ReturnType<typeof read> }[]> = {
			ts: [],
			go: []
		};
		const arrived: Record<Side, Record<string, number>> = { ts: {}, go: {} };
		t.mock(/push\.apple\.com$/, (call) => {
			calls[call.side].push({ call, read: read(t, call) });
			const name = call.path.split('/').pop()!.split('.');
			arrived[call.side][name.slice(0, -1).join('.')] = Date.now();
			const [status, reason] = answers[name[0]];
			return { status, body: reason ? JSON.stringify({ reason }) : '' };
		});

		type Install = {
			token?: string | null;
			environment?: string | null;
			bundleId?: string | null;
			family?: string;
			pushedAgo?: number;
		};
		const install = (user: User, label: string, more: Install = {}) =>
			t.sql(
				`INSERT INTO widget_installations
				   (id, user_id, installation_id, push_token, environment, bundle_id, origin_family_id, last_pushed_at)
				 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
				[
					t.id(`row-${label}`),
					user.id,
					t.id(`installation-${label}`),
					more.token === undefined ? `ok.${label}.${t.salt}` : more.token,
					more.environment === undefined ? 'production' : more.environment,
					more.bundleId ?? null,
					more.family ?? null,
					more.pushedAgo === undefined ? null : new Date(t.now() - more.pushedAgo).toISOString()
				]
			);
		let pushes = 0;
		/** A user with one installation, which is expected to be pushed to or left alone. */
		const user = async (label: string, pushed: boolean, more: Install = {}) => {
			const it = await t.user();
			await install(it, label, more);
			if (pushed) pushes++;
			return it;
		};
		const write = async (
			label: string,
			pushed: boolean,
			method: string,
			path: (u: User) => string,
			options: (u: User) => RequestOptions = () => ({})
		) => {
			const it = await user(label, pushed);
			await t.req(it, method, path(it), options(it));
			return it;
		};
		const body =
			(value: unknown, extra: RequestOptions = {}) =>
			() => ({ body: value, ...extra });

		const goals = { calorieGoal: 2000, proteinGoal: 90, carbGoal: 210, fatGoal: 60, fiberGoal: 25 };
		// Pushed to not long ago: held back until the interval is over, which is after its
		// burst and before the refusal at the end that stops every push.
		const held = await user('held', true, { pushedAgo: 15 * MINUTE - 16_500 });
		const heldSince = Date.now();
		await t.req(held, 'POST', '/api/goals', { body: goals });

		// Every kind of write the hook knows.
		await write(
			'entry-new',
			true,
			'POST',
			() => '/api/entries',
			(u) => ({
				body: { foodId: u.ids.foodFull, mealType: 'Lunch', servings: 1, date: DAY }
			})
		);
		await write(
			'entry-edit',
			true,
			'PATCH',
			(u) => `/api/entries/${u.ids.entryFood}`,
			body({ servings: 3 })
		);
		await write('entry-delete', true, 'DELETE', (u) => `/api/entries/${u.ids.entryFood}`);
		await write(
			'entry-copy',
			true,
			'POST',
			() => '/api/entries/copy',
			() => ({
				query: { fromDate: DAY, toDate: '2026-03-09' }
			})
		);
		await write(
			'goals',
			true,
			'POST',
			() => '/api/goals',
			body({ calorieGoal: 2100, proteinGoal: 100, carbGoal: 200, fatGoal: 70, fiberGoal: 30 })
		);
		await write(
			'day',
			true,
			'PUT',
			() => '/api/day-properties',
			body({ date: DAY, isFastingDay: true })
		);
		await write(
			'day-delete',
			true,
			'DELETE',
			() => '/api/day-properties',
			() => ({
				query: { date: DAY }
			})
		);
		await write(
			'day-path',
			true,
			'PUT',
			() => `/api/day-properties/${DAY}`,
			body({ isFastingDay: true })
		);
		await write(
			'weight',
			true,
			'POST',
			() => '/api/weight',
			body({ weightKg: 80, entryDate: DAY })
		);
		await write('weight-delete', true, 'DELETE', (u) => `/api/weight/${u.ids.weightPrev}`);
		await write(
			'food',
			true,
			'PATCH',
			(u) => `/api/foods/${u.ids.foodFull}`,
			body({ name: 'Neu' })
		);
		await write(
			'food-upper',
			true,
			'PATCH',
			(u) => `/api/foods/${u.ids.foodMin.toUpperCase()}`,
			body({ name: 'Neu' })
		);
		await write(
			'food-batch',
			true,
			'POST',
			() => '/api/foods/batch',
			(u) => ({
				body: { action: 'delete', ids: [u.ids.foodUnicode], force: true }
			})
		);
		await write(
			'recipe',
			true,
			'PATCH',
			(u) => `/api/recipes/${u.ids.recipeFull}`,
			body({ name: 'Neu' })
		);
		await write(
			'supplement-log',
			true,
			'POST',
			(u) => `/api/supplements/${u.ids.supplementDaily}/log`,
			body({ date: '2026-03-10' })
		);
		await write(
			'supplement-unlog',
			true,
			'DELETE',
			(u) => `/api/supplements/${u.ids.supplementDaily}/log/${DAY}`
		);
		await write(
			'meal-type',
			true,
			'POST',
			() => '/api/meal-types',
			body({ name: 'Znüni', sortOrder: 9 })
		);
		const znueni = await user('meal-type-delete', true);
		await t.sql(
			`INSERT INTO custom_meal_types (id, user_id, name, sort_order) VALUES ($1, $2, 'Spät', 20)`,
			[t.id('late-meal'), znueni.id]
		);
		await t.req(znueni, 'DELETE', `/api/meal-types/${t.id('late-meal')}`);
		await write(
			'activity-preference',
			true,
			'PATCH',
			() => '/api/preferences',
			body({ activityGoalAdjustment: true })
		);

		// Writes and reads that leave the widgets alone.
		await write(
			'other-preference',
			false,
			'PATCH',
			() => '/api/preferences',
			body({ showChartWidget: false })
		);
		await write(
			'sleep',
			false,
			'POST',
			() => '/api/sleep',
			body({ durationMinutes: 400, quality: 7, entryDate: '2026-03-09' })
		);
		await write('read', false, 'GET', () => '/api/goals');
		await write('refused', false, 'POST', () => '/api/entries', body({}, { status: 400 }));
		await write(
			'missing',
			false,
			'PATCH',
			() => `/api/entries/${t.id('nothing')}`,
			() => ({
				body: { servings: 1 },
				status: 404
			})
		);

		// The tools of MCP.
		const tool = async (
			label: string,
			pushed: boolean,
			name: string,
			args: (u: User) => object
		) => {
			const it = await user(label, pushed);
			const client = mcp(t, it);
			await client.initialize();
			await client.call(name, args(it));
		};
		await tool('tool-weight', true, 'log_weight', () => ({ weightKg: 79, date: DAY }));
		await tool('tool-delete', true, 'delete_weight', (u) => ({ weightId: u.ids.weightPrev }));
		await tool('tool-read', false, 'get_weight', () => ({}));
		await tool('tool-failing', false, 'update_weight', () => ({
			weightId: t.id('nothing'),
			weightKg: 80
		}));

		// Who is pushed to: not the device that wrote, not a stranger's app, not without a token.
		const many = await t.user({ empty: true });
		const own = t.id(`family-${many.token}`);
		await install(many, 'own', { family: own });
		await install(many, 'second', { family: t.id('family-second'), environment: 'sandbox' });
		await install(many, 'unknown', { bundleId: 'com.example.app' });
		await install(many, 'stranger', { bundleId: 'com.example.other' });
		await install(many, 'no-token', { token: null });
		await install(many, 'no-environment', { environment: null });
		await install(many, 'odd-environment', { environment: 'staging' });
		pushes += 2;
		await t.req(many, 'POST', '/api/goals', { body: goals });
		await t.req(many, 'POST', '/api/goals', { body: goals });
		// The same device and then the web: every installation.
		const both = await t.user({ empty: true });
		await install(both, 'both', { family: t.id(`family-${both.token}`) });
		pushes += 1;
		await t.req(both, 'POST', '/api/goals', { body: goals });
		await t.req(both, 'POST', '/api/goals', { body: goals, as: 'session' });
		const alone = await t.user({ empty: true });
		await install(alone, 'alone', { family: t.id(`family-${alone.token}`) });
		await t.req(alone, 'POST', '/api/goals', { body: goals });

		// What APNs says.
		for (const answer of ['gone', 'bad', 'later', 'error', 'other', 'expired']) {
			const it = await user(answer, true, { token: `${answer}.${t.salt}` });
			await t.req(it, 'POST', '/api/goals', { body: goals });
		}
		await write('long-ago', true, 'POST', () => '/api/goals', body(goals));

		// A refusal every push would get stops all of them, so it comes last.
		// Its burst has to end after the held push is due.
		await Bun.sleep(Math.max(0, heldSince + 2500 - Date.now()));
		const wrong = await user('topic', true, { token: `topic.${t.salt}` });
		await t.req(wrong, 'POST', '/api/goals', { body: goals });
		await Bun.sleep(600);
		const after = await user('after', false);
		await t.req(after, 'POST', '/api/goals', { body: goals });

		const deadline = Date.now() + 24_000;
		while (SIDES.some((side) => calls[side].length < pushes) && Date.now() < deadline) {
			await Bun.sleep(100);
		}
		// What should not be sent would have been by now; the rows are written after the answers.
		await Bun.sleep(700);
		t.upstreamCalls(() => false);
		const sorted = (side: Side) => calls[side].map((c) => JSON.stringify(c.read)).sort();
		t.same('number of pushes', calls.ts.length, calls.go.length);
		t.same('pushes expected', calls.ts.length, pushes);
		for (const side of SIDES) {
			t.same(`${side} held its push back`, arrived[side]['ok.held'] - heldSince > 16_000, true);
		}
		const [ts, go] = SIDES.map(sorted);
		for (let i = 0; i < Math.max(ts.length, go.length); i++) {
			t.same(`push ${i + 1}`, JSON.parse(ts[i] ?? 'null'), JSON.parse(go[i] ?? 'null'));
		}
		for (const side of SIDES) {
			const tokens = new Set(calls[side].map((c) => c.call.headers.authorization));
			t.same(`${side} signs one provider token`, tokens.size, 1);
		}
	},
	{ serial: true, profile }
);
