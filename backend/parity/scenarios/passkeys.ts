import { Authenticator, totp, type Ceremony } from '../lib/authenticator';
import type { Side } from '../lib/config';
import { scenario, type RequestOptions, type Scenario, type User } from '../lib/scenario';
import { cookies, JSON_TYPE, page, perSide, SECRETS, username } from '../lib/signin';

const ORIGIN = 'https://parity.test';
const PASSWORD = 'correct horse battery staple';

const secureProfile = {
	name: 'passkeys',
	env: { PUBLIC_APP_URL: ORIGIN, ORIGIN }
};
const closedProfile = {
	name: 'passkeys-without-local-accounts',
	env: {
		PUBLIC_APP_URL: ORIGIN,
		ORIGIN,
		LOCAL_ACCOUNTS_ENABLED: 'false',
		GOOGLE_CLIENT_ID: 'parity-google',
		GOOGLE_CLIENT_SECRET: 'parity-google-secret'
	}
};

const CHALLENGE: [RegExp, string][] = [
	...SECRETS,
	[/"challenge":"[\w-]{43}"/g, '"challenge":"<random>"'],
	// Accounts made by registering get an id of each server's own.
	[/"user":\{"id":"[\w-]{48}"/g, '"user":{"id":"<user>"']
];

const authenticator = (idLength?: number) =>
	new Authenticator({ origin: ORIGIN, rpId: 'parity.test' }, idLength);

const request = (
	t: Scenario,
	user: User,
	method: string,
	path: string,
	options: RequestOptions = {}
) =>
	t.req(user, method, `/api/auth/security${path}`, {
		as: 'session',
		replace: CHALLENGE,
		...options,
		headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', ...options.headers }
	});

const post = (t: Scenario, path: string, options: RequestOptions & { cookie?: string } = {}) =>
	page(t, 'POST', path, { replace: CHALLENGE, origin: ORIGIN, ...options });

const sent = (make: (side: Side) => unknown, options: RequestOptions = {}): RequestOptions => ({
	raw: perSide(make),
	headers: JSON_TYPE,
	...options
});

const add = async (
	t: Scenario,
	user: User,
	device: Authenticator,
	change: Ceremony = {},
	options: RequestOptions = {},
	format?: 'none' | 'packed'
) => {
	const offered = await request(t, user, 'POST', '/passkeys/options');
	const added = await request(
		t,
		user,
		'POST',
		'/passkeys',
		sent((s) => ({ passkey: device.register(offered[s].json, change, format) }), {
			status: 201,
			...options
		})
	);
	return { offered, added };
};

const signIn = async (
	t: Scenario,
	device: Authenticator,
	change: Ceremony = {},
	options: RequestOptions & { cookie?: string; redirect?: string } = {}
) => {
	const { redirect, ...rest } = options;
	const offered = await post(t, '/api/auth/passkey/options');
	const body = perSide((s) => ({ passkey: device.assert(offered[s].json, change), redirect }));
	const signed = await post(t, '/api/auth/passkey/login', {
		raw: body,
		headers: JSON_TYPE,
		...rest
	});
	return { offered, signed, body };
};

scenario(
	'registering passkeys',
	async (t) => {
		const user = await t.user({ empty: true });
		const device = authenticator();
		await request(t, user, 'GET', '');
		await t.req(null, 'GET', '/api/auth/providers');

		const refused: [Ceremony, string][] = [
			[{ origin: 'https://evil.test' }, 'origin'],
			[{ origin: `${ORIGIN}/` }, 'origin with a slash'],
			[{ rpId: 'evil.test' }, 'rp id'],
			[{ challenge: 'x'.repeat(43) }, 'challenge'],
			[{ type: 'webauthn.get' }, 'type'],
			[{ flags: 0x44 }, 'not present'],
			[{ flags: 0x41 }, 'not verified'],
			[{ flags: 0x55 }, 'backed up but not eligible'],
			[{ flags: 0x05 }, 'no credential'],
			[{ attStmt: undefined }, 'no attestation statement'],
			[{ flags: 0xc5 }, 'extensions announced and missing'],
			[{ crossOrigin: true, topOrigin: ORIGIN }, 'cross origin from a named page'],
			[{ topOrigin: ORIGIN }, 'a top page without crossing origins']
		];
		for (const [change, note] of refused) {
			await add(t, user, device, change, { status: undefined, note });
		}
		const { offered } = await add(t, user, device, {}, { status: 201 });
		await add(t, user, authenticator(), { crossOrigin: true }, { note: 'cross origin, no page' });
		// The same answer again: the challenge is spent.
		await request(
			t,
			user,
			'POST',
			'/passkeys',
			sent((s) => ({ passkey: device.register(offered[s].json) }), { status: 401, note: 'replay' })
		);
		await add(t, user, device, {}, { status: 409, note: 'the same credential again' });
		const second = authenticator(64);
		await add(
			t,
			user,
			second,
			{ counter: 7, flags: 0x45 },
			{ headers: { 'user-agent': 'Mozilla/5.0 (iPhone)' } },
			'packed'
		);
		await add(
			t,
			user,
			authenticator(),
			{},
			{ headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux)' } }
		);

		// A broken frame, and a broken answer inside a good frame.
		const fresh = await request(t, user, 'POST', '/passkeys/options');
		const spare = authenticator();
		const good = (s: Side) => spare.register(fresh[s].json);
		const broken: ((r: ReturnType<typeof good>) => unknown)[] = [
			(r) => ({ ...r, rawId: 'other' }),
			(r) => ({ ...r, id: 'a=', rawId: 'a=' }),
			(r) => ({ ...r, type: 'password' }),
			(r) => ({ ...r, response: { ...r.response, clientDataJSON: 'e30' } }),
			(r) => ({ ...r, response: { ...r.response, clientDataJSON: 'bnVsbA' } }),
			(r) => ({ ...r, response: { ...r.response, clientDataJSON: '!!!' } }),
			(r) => ({ ...r, response: { ...r.response, attestationObject: 'oA' } }),
			(r) => ({ ...r, response: { ...r.response, attestationObject: 'AAAA' } }),
			(r) => ({ ...r, response: { ...r.response, transports: 'usb' } }),
			(r) => ({ ...r, response: undefined }),
			() => 'text'
		];
		for (const change of broken) {
			await request(
				t,
				user,
				'POST',
				'/passkeys',
				sent((s) => ({ passkey: change(good(s)) }), { status: undefined })
			);
		}
		await request(t, user, 'GET', '');
	},
	{ profile: secureProfile, refusals: true }
);

scenario(
	'renaming, removing and the limit',
	async (t) => {
		const user = await t.user({ empty: true });
		const other = await t.user({ empty: true });
		const { added } = await add(t, user, authenticator());
		const id = added.ref('passkey.id');
		await request(t, user, 'PATCH', `/passkeys/${id}`, { body: { name: '  Phone  ' } });
		await request(t, user, 'PATCH', `/passkeys/${id}`, { body: { name: ' ' }, status: 400 });
		await request(t, user, 'PATCH', `/passkeys/${id}`, {
			body: { name: 'x'.repeat(61) },
			status: 400
		});
		await request(t, user, 'PATCH', '/passkeys/nothing', { body: { name: 'x' }, status: 400 });
		await request(t, other, 'PATCH', `/passkeys/${id}`, { body: { name: 'x' }, status: 404 });
		await request(t, other, 'DELETE', `/passkeys/${id}`);
		await request(t, user, 'DELETE', '/passkeys/nothing', { status: 400 });
		await request(t, user, 'GET', '');
		await request(t, user, 'DELETE', `/passkeys/${id}`);
		await request(t, user, 'GET', '');

		for (let i = 0; i < 20; i++) {
			await t.sql(
				`INSERT INTO passkeys (id, user_id, credential_id, public_key, counter, transports, backed_up, name, created_at)
				 VALUES ($1, $2, $3, 'AAAA', 0, $4, false, $5, '2026-02-01T08:00:00Z')`,
				[t.id(`passkey-${i}`), user.id, `${t.salt}${i}`, i % 2 ? null : ['usb', 'nfc'], `Key ${i}`]
			);
		}
		await request(t, user, 'POST', '/passkeys/options', { status: 409 });
		await t.sql(`DELETE FROM passkeys WHERE id = $1`, [t.id('passkey-0')]);
		await request(t, user, 'POST', '/passkeys/options');
		await request(t, user, 'POST', '/confirm/options');
		await request(t, user, 'GET', '');
		await t.sql(`UPDATE passkeys SET credential_id = 'not base64 ' || id WHERE user_id = $1`, [
			user.id
		]);
		await request(t, user, 'POST', '/confirm/options', { status: 500 });
	},
	{ profile: secureProfile, refusals: true }
);

scenario(
	'signing in and confirming with a passkey',
	async (t) => {
		const name = username(t);
		const created = await post(t, '/api/auth/local/register', {
			body: { username: name, password: PASSWORD },
			status: 201
		});
		const cookie = cookies(t, created, 'session');
		const owner = (method: string, path: string, options: RequestOptions = {}) =>
			page(t, method, `/api/auth/security${path}`, {
				replace: CHALLENGE,
				origin: ORIGIN,
				cookie,
				...options
			});
		const device = authenticator();
		const offered = await owner('POST', '/passkeys/options');
		await owner(
			'POST',
			'/passkeys',
			sent((s) => ({ passkey: device.register(offered[s].json) }))
		);

		const stranger = authenticator();
		await signIn(t, stranger, {}, { status: 401, note: 'unknown credential' });
		const { signed, body } = await signIn(t, device);
		await post(t, '/api/auth/passkey/login', {
			raw: body,
			headers: JSON_TYPE,
			status: 401,
			note: 'replay'
		});
		await t.req(null, 'GET', '/api/auth/me', {
			headers: { cookie: cookies(t, signed, 'session') }
		});

		await signIn(
			t,
			device,
			{ counter: 5 },
			{ redirect: '/api/oauth/authorize?client_id=c&state=a%20b' }
		);
		await signIn(t, device, { counter: 5 }, { status: 401, note: 'counter standing still' });
		await signIn(t, device, { counter: 4 }, { status: 401, note: 'counter going back' });
		await signIn(t, device, {}, { status: 401, note: 'counter back to none' });
		await signIn(t, device, { counter: 6, flags: 0x05 });
		for (const [change, note] of [
			[{ counter: 9, origin: 'https://evil.test' }, 'origin'],
			[{ counter: 9, rpId: 'evil.test' }, 'rp id'],
			[{ counter: 9, challenge: 'y'.repeat(43) }, 'challenge'],
			[{ counter: 9, type: 'webauthn.create' }, 'type'],
			[{ counter: 9, flags: 0x04 }, 'not present'],
			[{ counter: 9, flags: 0x01 }, 'not verified'],
			[{ counter: 9, flags: 0x15 }, 'backed up but not eligible'],
			[{ counter: 9, flags: 0x45 }, 'announces a credential']
		] as const) {
			await signIn(t, device, change, { status: 401, note });
		}

		// A challenge made to confirm does not sign in, and the other way round.
		const confirming = await owner('POST', '/confirm/options');
		await post(
			t,
			'/api/auth/passkey/login',
			sent((s) => ({ passkey: device.assert(confirming[s].json, { counter: 10 }) }), {
				status: 401
			})
		);
		const signing = await post(t, '/api/auth/passkey/options');
		await owner(
			'POST',
			'/confirm',
			sent((s) => ({ passkey: device.assert(signing[s].json, { counter: 11 }) }), { status: 401 })
		);

		// A signature of another key under the right credential id.
		const forger = authenticator();
		Object.defineProperty(forger, 'credentialId', { value: device.credentialId });
		await signIn(t, forger, { counter: 20 }, { status: 401, note: 'forged' });

		await t.sql(
			`UPDATE sessions SET confirmed_at = NULL WHERE user_id IN (SELECT user_id FROM identities WHERE subject = $1)`,
			[name]
		);
		await owner('GET', '');
		await owner('POST', '/passkeys/options', { status: 403 });
		const again = await owner('POST', '/confirm/options');
		await owner(
			'POST',
			'/confirm',
			sent((s) => ({ passkey: stranger.assert(again[s].json) }), { status: 401 })
		);
		await owner(
			'POST',
			'/confirm',
			sent((s) => ({ passkey: device.assert(again[s].json, { counter: 30 }) }))
		);
		await owner('GET', '');

		// With two factors on, the password alone still owes a code; the passkey does not.
		const setup = await owner('POST', '/totp');
		await owner(
			'POST',
			'/totp/enable',
			sent((s) => ({ code: totp(setup[s].json.secret) }))
		);
		await signIn(t, device, { counter: 31 });
		await post(t, '/api/auth/local/login', { body: { username: name, password: PASSWORD } });
		await t
			.sql(
				`SELECT p.counter, p.backed_up, p.last_used_at IS NOT NULL AS used FROM passkeys p JOIN identities i ON i.user_id = p.user_id WHERE i.subject = $1`,
				[name]
			)
			.then(({ ts, go }) => t.same('the passkey', ts, go));
		await t.req(null, 'POST', '/api/auth/passkey/login', {
			body: {},
			status: 403,
			headers: { origin: 'https://evil.test' }
		});
		await post(t, '/api/auth/passkey/login', { body: {}, status: 400 });
		await post(t, '/api/auth/passkey/login', {
			body: { app: 'nothing', passkey: device.assert({ challenge: 'z' }) },
			status: 410
		});
	},
	{ profile: secureProfile, refusals: true }
);

scenario(
	'the app signs in with a passkey',
	async (t) => {
		const user = await t.user({ empty: true });
		const device = authenticator();
		await add(t, user, device);
		const verifier = 'v'.repeat(43);
		const challenge = new Bun.CryptoHasher('sha256').update(verifier).digest('base64url');
		const opened = await t.req(null, 'GET', '/api/auth/mobile/login', {
			query: { state: 'st &=1', provider: 'local', code_challenge: challenge },
			replace: SECRETS,
			headers: { 'accept-language': 'de' }
		});
		const app = (side: Side) =>
			new URL(opened[side].headers.get('location')!, ORIGIN).searchParams.get('app')!;
		const offered = await post(t, '/api/auth/passkey/options');
		const signed = await post(
			t,
			'/api/auth/passkey/login',
			sent((s) => ({ app: app(s), passkey: device.assert(offered[s].json) }))
		);
		const code = (side: Side) => new URL(signed[side].json.location).searchParams.get('code')!;
		const exchange = (body: unknown, options: RequestOptions = {}) =>
			t.req(null, 'POST', '/api/auth/mobile/token', {
				mask: ['access_token', 'refresh_token'],
				...sent(() => body),
				...options
			});
		await t.req(null, 'POST', '/api/auth/mobile/token', {
			mask: ['access_token', 'refresh_token'],
			...sent((s) => ({ code: code(s), code_verifier: verifier }))
		});
		await exchange({ code: 'spent' }, { status: 400 });
	},
	{ profile: secureProfile }
);

scenario(
	'passkeys with local accounts switched off',
	async (t) => {
		const local = await t.user({ empty: true });
		const provided = await t.user({ empty: true });
		for (const [user, provider] of [
			[local, 'local'],
			[provided, 'google']
		] as const) {
			await t.sql(
				`INSERT INTO identities (id, user_id, provider, subject, created_at) VALUES ($1, $2, $3, $4, '2026-02-01T08:00:00Z')`,
				[t.id(`identity-${provider}`), user.id, provider, username(t, provider)]
			);
		}
		await t.req(null, 'GET', '/api/auth/providers');
		const [mine, theirs, nobodys] = [authenticator(), authenticator(), authenticator()];
		await add(t, local, mine);
		await add(t, provided, theirs);
		const bare = await t.user({ empty: true });
		await add(t, bare, nobodys);
		await signIn(t, mine, {}, { status: 404 });
		await signIn(t, theirs);
		await signIn(t, nobodys, {}, { status: 404 });
		await post(t, '/api/auth/local/login', { body: { username: 'a', password: 'b' }, status: 404 });
		await post(t, '/api/auth/local/register', {
			body: { username: 'a', password: 'b' },
			status: 404
		});
		await t.req(null, 'GET', '/api/auth/mobile/login', {
			query: { state: 's', provider: 'local', code_challenge: 'c'.repeat(43) },
			replace: SECRETS,
			status: 302
		});
		await t.req(null, 'GET', '/api/auth/mobile/login', {
			query: { state: 's', provider: 'local' },
			status: 400
		});
	},
	{ profile: closedProfile, refusals: true }
);
