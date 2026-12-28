import {
	createDecipheriv,
	createECDH,
	createPublicKey,
	hkdfSync,
	verify as verifySignature
} from 'node:crypto';
import { SIDES, type Side } from '../lib/config';
import { sha256 } from '../lib/ids';
import { scenario, type Scenario, type User } from '../lib/scenario';
import type { UpstreamCall } from '../lib/upstream';

const keyPair = (name: string) => {
	const ecdh = createECDH('prime256v1');
	ecdh.setPrivateKey(Buffer.from(sha256(name), 'hex'));
	return ecdh;
};

const vapid = keyPair('vapid');
const VAPID = {
	VAPID_PUBLIC_KEY: vapid.getPublicKey().toString('base64url'),
	VAPID_PRIVATE_KEY: vapid.getPrivateKey().toString('base64url'),
	VAPID_SUBJECT: 'mailto:push@parity.test'
};
const profile = { name: 'push', env: VAPID };
// The scheduler does not start under NODE_ENV=test.
const ticking = {
	name: 'push-tick',
	env: { ...VAPID, NODE_ENV: 'development' },
	now: '2026-04-15T07:59:47Z'
};

const browser = keyPair('browser');
const AUTH = Buffer.from(sha256('auth'), 'hex').subarray(0, 16);
const KEYS = {
	p256dh: browser.getPublicKey().toString('base64url'),
	auth: AUTH.toString('base64url')
};

/** What the browser does with a message (RFC 8291). */
const decrypt = (body: Buffer) => {
	const salt = body.subarray(0, 16);
	const size = body.readUInt32BE(16);
	const idLength = body[20];
	const sender = body.subarray(21, 21 + idLength);
	const derive = (ikm: Buffer, with_: Buffer, info: Buffer, length: number) =>
		Buffer.from(hkdfSync('sha256', ikm, with_, info, length));
	const secret = derive(
		browser.computeSecret(sender),
		AUTH,
		Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), sender]),
		32
	);
	const key = derive(secret, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
	const nonce = derive(secret, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
	const records: Buffer[] = [];
	const delimiters: number[] = [];
	for (let at = 21 + idLength, n = 0; at < body.length; at += size, n++) {
		const block = body.subarray(at, at + size);
		const iv = Buffer.from(nonce);
		iv[11] ^= n;
		const gcm = createDecipheriv('aes-128-gcm', key, iv, { authTagLength: 16 });
		gcm.setAuthTag(block.subarray(block.length - 16));
		const plain = Buffer.concat([gcm.update(block.subarray(0, block.length - 16)), gcm.final()]);
		delimiters.push(plain[plain.length - 1]);
		records.push(plain.subarray(0, plain.length - 1));
	}
	return { size, idLength, delimiters, text: Buffer.concat(records).toString() };
};

const token = (authorization: string | undefined, now: number) => {
	if (!authorization) return null;
	const [, jwt, k] = /^vapid t=([^,]+), k=(.*)$/.exec(authorization)!;
	const [header, claims, signature] = jwt.split('.');
	const point = vapid.getPublicKey();
	const key = createPublicKey({
		key: {
			kty: 'EC',
			crv: 'P-256',
			x: point.subarray(1, 33).toString('base64url'),
			y: point.subarray(33).toString('base64url')
		},
		format: 'jwk'
	});
	const { exp, ...rest } = JSON.parse(Buffer.from(claims, 'base64url').toString());
	return {
		header: Buffer.from(header, 'base64url').toString(),
		claims: rest,
		claimOrder: Object.keys(JSON.parse(Buffer.from(claims, 'base64url').toString())),
		lifetimeHours: Math.round((exp - now / 1000) / 360) / 10,
		verified: verifySignature(
			'sha256',
			Buffer.from(`${header}.${claims}`),
			{ key, dsaEncoding: 'ieee-p1363' },
			Buffer.from(signature, 'base64url')
		),
		k
	};
};

/**
 * A grouped reminder names the supplements in the order the claim returned them, which is where
 * their rows happen to lie in the table. So the pairs are compared, sorted by name.
 */
const ordered = (t: Scenario, message: ReturnType<typeof decrypt>) => {
	const payload = JSON.parse(message.text);
	if (!payload.supplementIds) return message;
	const prefix = payload.body.slice(0, payload.body.indexOf(': ') + 2);
	const names: string[] = payload.body.slice(prefix.length).split(', ');
	const pairs = names
		.map((name, i) => [name, payload.supplementIds[i]] as const)
		.sort((a, b) => a[0].localeCompare(b[0]));
	return {
		...message,
		order: Object.keys(payload),
		text: JSON.stringify({
			...payload,
			body: prefix + pairs.map(([name]) => name).join(', '),
			supplementIds: pairs.map(([, id]) => id)
		})
	};
};

/** Stands in for the push services: the last part of the path names the answer. */
const pushService = (t: Scenario) => {
	const calls: Record<Side, string[]> = { ts: [], go: [] };
	const read = (call: UpstreamCall) => {
		const { authorization, ...headers } = call.headers;
		const body = Buffer.from(call.body, 'latin1');
		return JSON.stringify({
			host: call.host,
			method: call.method,
			path: call.path,
			headers: Object.entries(headers).sort(),
			token: token(authorization, t.now()),
			length: body.length,
			message: ordered(t, decrypt(body))
		});
	};
	t.mock(/(googleapis|apple|mozilla|windows)\.com$/, (call) => {
		calls[call.side].push(read(call));
		const answer = /\/(\d{3}|drop)(?:[-?][^/]*)?$/.exec(call.path)?.[1] ?? '201';
		if (answer === 'drop') return { drop: true };
		return {
			status: Number(answer),
			headers: { location: 'https://fcm.googleapis.com/x' },
			body: 'x'
		};
	});
	return {
		calls,
		/** Compares what both sides sent, in any order: they go out at once. */
		compare() {
			t.upstreamCalls(() => false);
			const [ts, go] = SIDES.map((side) => [...calls[side]].sort());
			t.same('number of pushes', ts.length, go.length);
			for (let i = 0; i < Math.max(ts.length, go.length); i++) {
				t.same(`push ${i + 1}`, JSON.parse(ts[i] ?? 'null'), JSON.parse(go[i] ?? 'null'));
			}
			return ts.map((line) => JSON.parse(line));
		}
	};
};

const subscribe = (
	t: Scenario,
	user: User,
	endpoint: string,
	more: { p256dh?: string; auth?: string; failures?: number } = {}
) =>
	t.sql(
		`INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, failure_count, created_at)
		 VALUES ($1, $2, $3, $4, $5, $6, '2026-03-01T00:00:00Z')`,
		[
			t.id(`sub-${user.id}-${endpoint}`),
			user.id,
			`${endpoint}#${user.id}`,
			more.p256dh ?? KEYS.p256dh,
			more.auth ?? KEYS.auth,
			more.failures ?? 0
		]
	);

scenario('not configured', async (t) => {
	const user = await t.user({ empty: true });
	await t.req(user, 'GET', '/api/push/vapid-public-key');
	await t.req(user, 'GET', '/api/push/vapid-public-key', { as: 'session' });
	await t.req(user, 'POST', '/api/push/subscriptions', {
		body: { endpoint: 'https://fcm.googleapis.com/a', keys: KEYS },
		status: 404
	});
	await t.req(user, 'POST', '/api/push/test', { status: 404 });
	await t.req(user, 'DELETE', '/api/push/subscriptions', {
		body: { endpoint: 'https://fcm.googleapis.com/a' }
	});
	await t.req(null, 'GET', '/api/push/vapid-public-key', { status: 401 });
	await t.req(null, 'POST', '/api/push/test', { status: 401 });
	await t.req(null, 'POST', '/api/push/subscriptions', { body: {}, status: 401 });
	await t.req(null, 'DELETE', '/api/push/subscriptions', { body: {}, status: 401 });
});

scenario(
	'subscribe and unsubscribe',
	async (t) => {
		const user = await t.user({ empty: true });
		const other = await t.user({ empty: true });
		const endpoint = `https://updates.push.services.mozilla.com/wpush/${t.salt}`;
		await t.req(user, 'GET', '/api/push/vapid-public-key');
		const post = (who: User, body: unknown, extra: object = {}) =>
			t.req(who, 'POST', '/api/push/subscriptions', { body, ...extra });
		await post(
			user,
			{ endpoint, keys: KEYS, expirationTime: null },
			{ headers: { 'user-agent': 'Zürich/1' } }
		);
		await post(user, { endpoint: `${endpoint}-2`, keys: KEYS }, { headers: { 'user-agent': '' } });
		await t.sql(`UPDATE push_subscriptions SET failure_count = 3 WHERE user_id = $1`, [user.id]);
		await t.compareRows();
		await post(other, { endpoint, keys: { p256dh: 'neu', auth: 'auch' } });
		await t.compareRows();
		for (const body of [
			{},
			null,
			{ endpoint: 'https://example.com/x', keys: KEYS },
			{ endpoint: 'http://fcm.googleapis.com/x', keys: KEYS },
			{ endpoint: 'nonsense', keys: KEYS },
			{ endpoint, keys: { p256dh: '', auth: 'x'.repeat(256) } },
			{ endpoint }
		]) {
			await post(user, body, { status: 400 });
		}
		await t.req(user, 'POST', '/api/push/subscriptions', { raw: '{', status: 400 });
		const remove = (who: User, body: unknown, extra: object = {}) =>
			t.req(who, 'DELETE', '/api/push/subscriptions', { body, ...extra });
		await remove(user, { endpoint });
		await remove(other, { endpoint });
		await remove(other, { endpoint });
		await remove(user, { endpoint: 'https://example.com/never' });
		await remove(user, { endpoint: 'x' }, { status: 400 });
		await remove(user, {}, { status: 400 });
		await t.req(user, 'DELETE', '/api/push/subscriptions', { status: 400 });
		await t.req(user, 'POST', '/api/push/test', { status: 404, note: 'the service refuses' });
	},
	{ profile }
);

scenario(
	'test notification: encryption, token and what each answer does',
	async (t) => {
		const push = pushService(t);
		const user = await t.user({ empty: true });
		const german = await t.user({ empty: true });
		await t.sql(`UPDATE users SET locale = 'de' WHERE id = $1`, [german.id]);
		await t.req(user, 'POST', '/api/push/test', { status: 404, note: 'no subscriptions' });
		const fcm = 'https://fcm.googleapis.com/fcm/send';
		await subscribe(t, german, `${fcm}/201`);
		await subscribe(t, german, 'https://web.push.apple.com/a%20b/ü/../200?x=1&y=%2F');
		await subscribe(t, german, 'https://android.googleapis.com/gcm/send/201');
		await subscribe(t, german, 'https://fcm.googleapis.com//two//slashes/201?a=//b');
		await subscribe(t, german, 'https://fcm.googleapis.com/a|b^{c}"d/201?');
		await subscribe(t, german, 'https://a.notify.windows.com/201-standard', {
			p256dh: browser.getPublicKey().toString('base64'),
			auth: `${AUTH.toString('base64')}`
		});
		await t.req(german, 'POST', '/api/push/test');
		await t.req(german, 'POST', '/api/push/test', { as: 'session' });
		for (const status of ['404', '410', '500', '429', '302', '400', 'drop']) {
			await subscribe(t, user, `${fcm}/${status}`);
		}
		await subscribe(t, user, `${fcm}/503`, { failures: 4 });
		await subscribe(t, user, `${fcm}/201-short-key`, { p256dh: 'AAAA' });
		await subscribe(t, user, `${fcm}/201-short-auth`, { auth: 'AAAA' });
		await subscribe(t, user, `${fcm}/201-no-point`, {
			p256dh: Buffer.alloc(65, 4).toString('base64url')
		});
		await t.req(user, 'POST', '/api/push/test', { status: 404, note: 'nothing delivered' });
		await t.compareRows();
		await t.req(user, 'POST', '/api/push/test', { status: 404 });
		await t.compareRows();
		await subscribe(t, user, `${fcm}/201`, { failures: 2 });
		await t.req(user, 'POST', '/api/push/test');
		push.compare();
	},
	{ profile, serial: true }
);

const local = (instant: number, zone: string) => {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat('en-CA', {
			timeZone: zone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		})
			.formatToParts(new Date(instant))
			.map((p) => [p.type, p.value])
	);
	const date = `${parts.year}-${parts.month}-${parts.day}`;
	return {
		date,
		time: `${parts.hour}:${parts.minute}`,
		weekday: new Date(`${date}T00:00:00Z`).getUTCDay()
	};
};

scenario(
	'the scheduler sends what is due at the full minute',
	async (t) => {
		const push = pushService(t);
		const minute = Math.ceil((t.now() + 4000) / 60_000) * 60_000;
		const fcm = 'https://fcm.googleapis.com/fcm/send';
		const subscriptions: [User, string, { failures?: number }?][] = [];

		const person = async (zone: string | null, locale: string | null) => {
			const user = await t.user({ empty: true });
			if (zone !== null) {
				await t.sql(`INSERT INTO user_preferences (user_id, time_zone) VALUES ($1, $2)`, [
					user.id,
					zone
				]);
			}
			await t.sql(`UPDATE users SET locale = $2 WHERE id = $1`, [user.id, locale]);
			const known = zone !== null && zone !== 'Nirgendwo/Stadt';
			return { user, ...local(minute, known ? zone : 'UTC') };
		};
		type Person = Awaited<ReturnType<typeof person>>;

		const supplement = async (
			p: Person,
			name: string,
			more: {
				times?: string[] | null;
				rule?: string | null;
				type?: string;
				days?: number[];
				active?: boolean;
				reminded?: number;
				logged?: boolean;
			} = {}
		) => {
			const id = t.id(`supplement-${p.user.id}-${name}`);
			await t.sql(
				`INSERT INTO supplements (id, user_id, name, schedule_type, schedule_days, schedule_start_date,
				   schedule_rule, is_active, reminder_times, last_reminded_at, created_at, updated_at)
				 VALUES ($1, $2, $3, $4, $5::int[], $6, $7, $8, $9::text[], $10, '2026-03-01T00:00:00Z', '2026-03-01T00:00:00Z')`,
				[
					id,
					p.user.id,
					name,
					more.type ?? 'daily',
					more.days ? `{${more.days.join(',')}}` : null,
					p.date,
					more.rule ?? null,
					more.active ?? true,
					more.times === null ? null : `{${(more.times ?? [p.time]).join(',')}}`,
					more.reminded === undefined ? null : new Date(minute + more.reminded).toISOString()
				]
			);
			if (!more.logged) return;
			await t.sql(
				`INSERT INTO food_entries (id, user_id, supplement_id, date, meal_type, servings, quick_name, quick_calories)
				 VALUES ($1, $2, $3, $4, 'Snacks', 1, 'x', 0)`,
				[t.id(`log-${id}`), p.user.id, id, p.date]
			);
		};

		const reminder = async (
			p: Person,
			name: string,
			kind: string,
			more: {
				meal?: string;
				time?: string;
				days?: number[];
				enabled?: boolean;
				reminded?: number;
			} = {}
		) =>
			t.sql(
				`INSERT INTO reminders (id, user_id, kind, meal_type, time, weekdays, enabled, last_reminded_at, created_at, updated_at)
				 VALUES ($1, $2, $3, $4, $5, $6::int[], $7, $8, '2026-03-01T00:00:00Z', '2026-03-01T00:00:00Z')`,
				[
					t.id(`reminder-${p.user.id}-${name}`),
					p.user.id,
					kind,
					more.meal ?? null,
					more.time ?? p.time,
					`{${(more.days ?? [p.weekday]).join(',')}}`,
					more.enabled ?? true,
					more.reminded === undefined ? null : new Date(minute + more.reminded).toISOString()
				]
			);

		const logs = async (p: Person) => {
			await t.sql(
				`INSERT INTO weight_entries (id, user_id, weight_kg, entry_date, logged_at) VALUES ($1, $2, 70, $3, now())`,
				[t.id(`weight-${p.user.id}`), p.user.id, p.date]
			);
			await t.sql(
				`INSERT INTO sleep_entries (id, user_id, entry_date, duration_minutes, quality, logged_at) VALUES ($1, $2, $3, 400, 5, now())`,
				[t.id(`sleep-${p.user.id}`), p.user.id, p.date]
			);
			await t.sql(
				`INSERT INTO food_entries (id, user_id, date, meal_type, servings, quick_name, quick_calories)
				 VALUES ($1, $2, $3, 'Lunch', 1, 'x', 0)`,
				[t.id(`meal-${p.user.id}`), p.user.id, p.date]
			);
		};

		// German, several due at once, with everything that keeps one from being due.
		const anna = await person('Europe/Zurich', 'de');
		await supplement(anna, 'Vitamin D3 ☀️');
		await supplement(anna, 'Zink', { reminded: -86_400_000, times: ['00:00', anna.time] });
		await supplement(anna, 'Eingetragen', { logged: true });
		await supplement(anna, 'Schon erinnert', { reminded: 59_000 });
		await supplement(anna, 'Pausiert', { active: false });
		await supplement(anna, 'Ohne Zeit', { times: null });
		await supplement(anna, 'Andere Zeit', { times: ['00:00'] });
		await supplement(anna, 'Anderer Tag', {
			type: 'specific_days',
			days: [(anna.weekday + 1) % 7]
		});
		await supplement(anna, 'Heute', {
			rule: `FREQ=WEEKLY;BYDAY=${['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][anna.weekday]}`
		});
		await logs(anna);
		await reminder(anna, 'weight-logged', 'weight');
		await reminder(anna, 'sleep-logged', 'sleep');
		await reminder(anna, 'lunch-logged', 'meal', { meal: 'Lunch' });
		await reminder(anna, 'dinner', 'meal', { meal: 'Dinner' });
		subscriptions.push([anna.user, `${fcm}/201-anna`], [anna.user, `${fcm}/410-anna`]);

		// Nothing logged, another zone, another language.
		const bob = await person('Asia/Kathmandu', 'en');
		await supplement(bob, 'Magnesium {names}', { reminded: -60_000 });
		await reminder(bob, 'weight', 'weight');
		await reminder(bob, 'sleep', 'sleep');
		await reminder(bob, 'brunch', 'meal', { meal: 'Brunch 🥐' });
		await reminder(bob, 'other-day', 'weight', { days: [(bob.weekday + 1) % 7] });
		await reminder(bob, 'disabled', 'weight', { enabled: false });
		await reminder(bob, 'later', 'weight', { time: '00:00' });
		await reminder(bob, 'sent', 'sleep', { reminded: 59_000 });
		subscriptions.push([bob.user, `${fcm}/201-bob`], [bob.user, `${fcm}/500-bob`, { failures: 4 }]);

		// Without preferences the clock is UTC, without a language it is English.
		const cleo = await person(null, null);
		await reminder(cleo, 'weight', 'weight');
		subscriptions.push([cleo.user, `${fcm}/201-cleo`]);

		// More than one record of 4096 bytes.
		const dora = await person('America/New_York', 'de');
		for (let i = 0; i < 24; i++)
			await supplement(dora, `${String(i).padStart(2, '0')} ${'ä'.repeat(100)}`);
		subscriptions.push([dora.user, `${fcm}/201-dora`]);

		// Only logged ones are left.
		const emil = await person('UTC', 'en');
		await supplement(emil, 'Eingetragen', { logged: true });
		await logs(emil);
		await reminder(emil, 'weight', 'weight');
		subscriptions.push([emil.user, `${fcm}/201-emil`]);

		const lost = await person('Nirgendwo/Stadt', 'en');
		await supplement(lost, 'Nie');
		subscriptions.push([lost.user, `${fcm}/201-lost`]);
		const idle = await person('UTC', 'en');
		subscriptions.push([idle.user, `${fcm}/201-idle`]);
		const silent = await person('UTC', 'en');
		await supplement(silent, 'Ohne Abo');

		// Last, so that no tick before the minute finds anybody.
		for (const [user, endpoint, more] of subscriptions) await subscribe(t, user, endpoint, more);

		// anna: one grouped and one dinner, to two; bob: one and three, to two; cleo and dora: one.
		const expected = 4 + 8 + 1 + 1;
		const deadline = Date.now() + 75_000;
		while (Date.now() < deadline && SIDES.some((side) => push.calls[side].length < expected)) {
			await Bun.sleep(100);
		}
		await t.until(
			'the answers are stored',
			`SELECT 1 WHERE (SELECT count(*) FROM push_subscriptions WHERE user_id = ANY($1::uuid[]) AND last_used_at IS NOT NULL) = 4
			 AND NOT EXISTS (SELECT 1 FROM push_subscriptions WHERE endpoint LIKE '%/410-anna#%' AND user_id = $2)
			 AND NOT EXISTS (SELECT 1 FROM push_subscriptions WHERE endpoint LIKE '%/500-bob#%' AND user_id = $3)`,
			[`{${subscriptions.map(([user]) => user.id).join(',')}}`, anna.user.id, bob.user.id]
		);
		const sent = push.compare();
		t.same('pushes of the TypeScript server', sent.length, expected);
	},
	{ profile: ticking, serial: true }
);

// Keys web-push refuses, which only shows when something is to be sent.
scenario(
	'keys that are none',
	async (t) => {
		const push = pushService(t);
		const user = await t.user({ empty: true });
		await t.req(user, 'GET', '/api/push/vapid-public-key');
		await t.req(user, 'POST', '/api/push/test', { status: 404 });
		await subscribe(t, user, 'https://fcm.googleapis.com/fcm/send/201');
		await t.req(user, 'POST', '/api/push/test', { status: 500 });
		push.compare();
	},
	{
		profile: { name: 'push-bad-keys', env: { ...VAPID, VAPID_PRIVATE_KEY: 'zu-kurz' } },
		serial: true
	}
);
