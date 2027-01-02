import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { SIDES, type Side } from '../lib/config';
import { scenario, type RequestOptions, type Scenario, type Step } from '../lib/scenario';
import { totp } from '../lib/authenticator';
import { cookies, page, SECRETS, username } from '../lib/signin';
import type { UpstreamReply } from '../lib/upstream';

const signing = generateKeyPairSync('rsa', { modulusLength: 2048 });
const unknown = generateKeyPairSync('rsa', { modulusLength: 2048 });
const appleKey = generateKeyPairSync('ec', { namedCurve: 'P-256' })
	.privateKey.export({ type: 'pkcs8', format: 'pem' })
	.toString();

const env = {
	INFOMANIAK_CLIENT_ID: 'parity-infomaniak',
	INFOMANIAK_CLIENT_SECRET: 'infomaniak secret&=',
	INFOMANIAK_REDIRECT_URI: 'http://parity.test/api/auth/callback',
	GOOGLE_CLIENT_ID: 'parity-google',
	GOOGLE_CLIENT_SECRET: 'google-secret',
	APPLE_SERVICES_ID: 'parity.apple.web',
	APPLE_TEAM_ID: 'TEAM123456',
	APPLE_KEY_ID: 'KEY1234567',
	APPLE_PRIVATE_KEY: appleKey.replace(/\n/g, '\\n'),
	APPLE_BUNDLE_ID: 'parity.apple.app'
};
const all = { serial: true, profile: { name: 'providers', env } };
const closed = {
	serial: true,
	refusals: true,
	profile: {
		name: 'providers-closed',
		env: { ...env, SIGNUP_ALLOWED_EMAILS: ' Allowed@Example.com , @open.example' }
	}
};

const ISSUERS = {
	google: 'https://accounts.google.com',
	infomaniak: 'https://login.infomaniak.com',
	apple: 'https://appleid.apple.com'
};
const AUDIENCE = {
	google: env.GOOGLE_CLIENT_ID,
	infomaniak: env.INFOMANIAK_CLIENT_ID,
	apple: env.APPLE_SERVICES_ID
};
type Provider = keyof typeof ISSUERS;

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

const jwt = (
	claims: Record<string, unknown>,
	header: Record<string, unknown> = {},
	key: KeyObject = signing.privateKey
) => {
	const input = `${b64({ alg: 'RS256', kid: 'parity', ...header })}.${b64(claims)}`;
	return `${input}.${sign('sha256', Buffer.from(input), key).toString('base64url')}`;
};

const idToken = (
	provider: Provider,
	claims: Record<string, unknown> = {},
	header?: Record<string, unknown>,
	key?: KeyObject
) => {
	const now = Math.floor(Date.now() / 1000);
	return jwt(
		{ iss: ISSUERS[provider], aud: AUDIENCE[provider], iat: now, exp: now + 300, ...claims },
		header,
		key
	);
};

type Answers = {
	token: Record<string, UpstreamReply>;
	userinfo: Record<string, UpstreamReply>;
	tokenCalls: Record<Side, string[]>;
	jwks?: UpstreamReply;
};

/** Stands in for the three providers. What the token endpoint answers depends on the code. */
const providers = (t: Scenario) => {
	const answers: Answers = { token: {}, userinfo: {}, tokenCalls: { ts: [], go: [] } };
	const jwks = {
		keys: [
			{ ...signing.publicKey.export({ format: 'jwk' }), kid: 'parity', use: 'sig', alg: 'RS256' }
		]
	};
	t.mock(/(google|googleapis|infomaniak|appleid)/, (call) => {
		if (call.path.includes('openid-configuration')) {
			return { json: { jwks_uri: `https://${call.host}/keys` } };
		}
		if (call.path === '/keys') return answers.jwks ?? { json: jwks };
		if (call.path.includes('userinfo')) {
			const token = call.headers.authorization?.slice('Bearer '.length) ?? '';
			return answers.userinfo[token] ?? { status: 500 };
		}
		const body = new URLSearchParams(call.body);
		for (const key of ['code_verifier', 'client_secret']) {
			const value = body.get(key);
			if (value === null) continue;
			if (key === 'code_verifier' && value.length === 43) body.set(key, '<verifier>');
			if (key === 'client_secret' && value.split('.').length === 3) {
				const [header, claims] = value
					.split('.')
					.slice(0, 2)
					.map((part) => JSON.parse(Buffer.from(part, 'base64url').toString()));
				claims.exp -= claims.iat;
				claims.iat = typeof claims.iat;
				body.set(key, JSON.stringify([header, claims]));
			}
		}
		const headers = Object.entries(call.headers).sort();
		answers.tokenCalls[call.side].push(
			JSON.stringify([call.host, call.method, call.path, headers, [...body]])
		);
		return answers.token[`${call.side}:${body.get('code')}`] ?? { status: 400, body: 'bad code' };
	});
	return answers;
};

/** Compares what reached the providers, random parts aside. */
const compareCalls = (t: Scenario, answers: Answers) => {
	const last = (side: Side) => answers.tokenCalls[side];
	t.same('token calls', last('ts'), last('go'));
	t.upstreamCalls((call) => !call.path.includes('token'), { unordered: true });
};

const MASKS: [RegExp, string][] = [...SECRETS, [/code_challenge=[\w-]{43}/g, 'code_challenge=<c>']];

let ips = 0;
const ip = () => ({ 'x-forwarded-for': `198.51.${Math.floor(++ips / 250)}.${ips % 250}` });

const location = (step: Step, side: Side) => new URL(step[side].headers.get('location')!);
const param = (t: Scenario, step: Step, name: string) =>
	t.refOf({
		ts: location(step, 'ts').searchParams.get(name)!,
		go: location(step, 'go').searchParams.get(name)!
	});

const start = (
	t: Scenario,
	provider: Provider,
	options: RequestOptions & { link?: string; redirect?: string; cookie?: string } = {}
) => {
	const { link, redirect, cookie, headers, ...rest } = options;
	return t.req(null, 'GET', '/api/auth/login', {
		query: { provider, link, redirect },
		replace: MASKS,
		status: 302,
		...rest,
		headers: { ...ip(), ...(cookie ? { cookie } : {}), ...headers }
	});
};

type SignIn = {
	code?: string;
	claims?: Record<string, unknown>;
	userinfo?: Record<string, unknown>;
	token?: (nonce: string) => UpstreamReply;
	cookie?: string;
	link?: string;
	redirect?: string;
	headers?: Record<string, string>;
	/** The fields of Apple's form; `state` is filled in. */
	form?: Record<string, string>;
	status?: number;
};

let codes = 0;

/** A whole round trip through a provider, the way the browser makes it. */
const signIn = async (t: Scenario, answers: Answers, provider: Provider, options: SignIn = {}) => {
	const code = options.code ?? `code-${++codes}`;
	const { link, redirect } = options;
	const begun = await start(t, provider, { link, redirect, cookie: options.cookie });
	for (const side of SIDES) {
		const nonce = location(begun, side).searchParams.get('nonce')!;
		const access = `access-${code}`;
		answers.token[`${side}:${code}`] = options.token?.(nonce) ?? {
			json: {
				id_token: idToken(provider, { nonce, ...options.claims }),
				access_token: access,
				refresh_token: `refresh-${code}`,
				token_type: 'Bearer',
				expires_in: 3600
			}
		};
		if (options.userinfo) answers.userinfo[access] = { json: options.userinfo };
	}
	const state = param(t, begun, 'state');
	const headers = { ...ip(), ...options.headers };
	if (provider === 'apple') {
		const fields = { code, state: '__STATE__', ...options.form };
		const body = new URLSearchParams(fields).toString();
		return t.req(null, 'POST', '/api/auth/callback/apple', {
			raw: body.replace('__STATE__', state),
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				origin: ISSUERS.apple,
				'sec-fetch-site': 'cross-site',
				...headers
			},
			replace: MASKS,
			status: options.status
		});
	}
	const set = cookies(t, begun, 'oidc_state', 'oidc_nonce', 'oidc_verifier');
	const cookie = options.cookie ? `${options.cookie}; ${set}` : set;
	const path = provider === 'infomaniak' ? '/api/auth/callback' : `/api/auth/callback/${provider}`;
	return t.req(null, 'GET', path, {
		query: { code, state },
		headers: { cookie, ...headers },
		replace: MASKS,
		status: options.status
	});
};

/** The accounts a provider subject leads to, as each database has them. */
const account = async (t: Scenario, subject: string) => {
	const { ts, go } = await t.sql(
		`SELECT i.provider, i.subject, i.email AS identity_email, u.email, u.name, u.avatar_url, u.locale,
		   u.infomaniak_sub,
		   (SELECT count(*)::int FROM identities o WHERE o.user_id = u.id) AS identities,
		   (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id) AS sessions,
		   (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id AND s.refresh_token IS NOT NULL) AS with_refresh,
		   (SELECT count(*)::int FROM oauth_tokens o WHERE o.user_id = u.id) AS tokens
		 FROM identities i JOIN users u ON u.id = i.user_id WHERE i.subject = $1 ORDER BY i.provider`,
		[subject]
	);
	t.same(`the account of ${subject}`, ts, go);
};

const who = (t: Scenario, name: string) => `${name}-${t.salt.slice(0, 12)}`;

scenario(
	'signing in with google and infomaniak',
	async (t) => {
		const answers = providers(t);
		await t.req(null, 'GET', '/api/auth/providers');
		await start(t, 'google');
		await t.req(null, 'GET', '/api/auth/login', { replace: MASKS, headers: ip() });
		await t.req(null, 'GET', '/api/auth/login', { query: { provider: 'nobody' }, status: 404 });
		await t.req(null, 'GET', '/api/auth/login', { query: { provider: '' }, status: 404 });

		const google = who(t, 'google');
		const claims = {
			sub: google,
			email: `${google}@example.com`,
			email_verified: true,
			name: 'Gee',
			picture: 'https://pictures.example/a.png'
		};
		const first = await signIn(t, answers, 'google', { claims });
		const me = await t.req(null, 'GET', '/api/auth/me', {
			headers: { cookie: cookies(t, first, 'session') }
		});
		me.ref('user.id');
		await account(t, google);
		await signIn(t, answers, 'google', {
			claims: { ...claims, name: 'Changed', email_verified: false, picture: '' },
			headers: { 'accept-language': 'de-CH,de;q=0.9' }
		});
		await account(t, google);
		await t.sql(
			`UPDATE users SET locale = 'de' WHERE id IN (SELECT user_id FROM identities WHERE subject = $1)`,
			[google]
		);
		await signIn(t, answers, 'google', { claims: { sub: google } });
		await account(t, google);

		// The same verified address under another subject, and an unverified one.
		await signIn(t, answers, 'google', { claims: { ...claims, sub: `${google}-b` } });
		await account(t, `${google}-b`);
		await signIn(t, answers, 'google', {
			claims: { ...claims, sub: `${google}-c`, email_verified: 'false' }
		});
		await account(t, `${google}-c`);

		const infomaniak = who(t, 'ik');
		await signIn(t, answers, 'infomaniak', {
			claims: { sub: infomaniak },
			userinfo: {
				sub: infomaniak,
				email: `${infomaniak}@example.org`,
				name: 'Eye Kay',
				picture: 'https://pictures.example/k.png'
			},
			headers: { 'accept-language': 'de' }
		});
		await account(t, infomaniak);
		await signIn(t, answers, 'infomaniak', {
			claims: { sub: infomaniak },
			userinfo: { email: `${infomaniak}@example.org`, email_verified: false, sub: 7 }
		});
		await account(t, infomaniak);
		compareCalls(t, answers);
	},
	all
);

scenario(
	'signing in with apple',
	async (t) => {
		const answers = providers(t);
		await start(t, 'apple');
		const apple = who(t, 'apple');
		const claims = { sub: apple, email: `${apple}@privaterelay.example`, email_verified: 'true' };
		const user = JSON.stringify({ name: { firstName: ' Ann', lastName: 'Apple ' } });
		await signIn(t, answers, 'apple', { claims, form: { user } });
		await account(t, apple);
		for (const [i, raw] of [
			'not json',
			'null',
			'{}',
			'{"name":{"firstName":""}}',
			'[1]',
			'{"name":{"firstName":7,"lastName":true}}',
			'{"name":{"firstName":{},"lastName":["a",null,["b"]]}}',
			'{"name":{"firstName":0,"lastName":false}}',
			'{"name":"x"}',
			'{"name":null}'
		].entries()) {
			const sub = `${apple}-${i}`;
			await signIn(t, answers, 'apple', { claims: { sub }, form: { user: raw } });
			await account(t, sub);
		}
		const post = (path: string, fields: Record<string, string>, status: number) =>
			t.req(null, 'POST', path, {
				raw: new URLSearchParams(fields).toString(),
				headers: { 'content-type': 'application/x-www-form-urlencoded', ...ip() },
				status
			});
		await post('/api/auth/callback/google', { code: 'c', state: 's' }, 405);
		await post('/api/auth/callback/apple', { code: 'c' }, 400);
		await post('/api/auth/callback/apple', { state: 's' }, 400);
		await post('/api/auth/callback/apple', { code: 'c', state: 'never started' }, 400);
		await post('/api/auth/callback/nobody', { code: 'c', state: 's' }, 404);
		await t.req(null, 'POST', '/api/auth/callback/apple', { body: { code: 'c' }, status: 500 });
		const spent = await start(t, 'apple');
		const state = param(t, spent, 'state');
		for (const status of [500, 400]) {
			await t.req(null, 'POST', '/api/auth/callback/apple', {
				raw: `code=nothing&state=${state}`,
				headers: { 'content-type': 'application/x-www-form-urlencoded', ...ip() },
				status
			});
		}
		// A state made for google does not do for apple.
		const other = await start(t, 'google', { link: '0' });
		await t.req(null, 'POST', '/api/auth/callback/apple', {
			raw: `code=c&state=${param(t, other, 'state')}`,
			headers: { 'content-type': 'application/x-www-form-urlencoded', ...ip() },
			status: 400
		});
		compareCalls(t, answers);
	},
	{ ...all, refusals: true }
);

const ASSISTANT = '/api/oauth/authorize?response_type=code&client_id=c&state=a%20b&x=%26%2B';

scenario(
	'back to the assistant that needed the sign-in',
	async (t) => {
		const answers = providers(t);
		for (const provider of ['google', 'infomaniak', 'apple'] as const) {
			const sub = who(t, `back-${provider}`);
			const email = `${sub}@example.com`;
			const person = { claims: { sub, email }, userinfo: { sub, email } };
			for (const redirect of [
				ASSISTANT,
				ASSISTANT.replace('?', '/../evil?'),
				`https://evil.example${ASSISTANT}`,
				`//evil.example${ASSISTANT}`,
				`${ASSISTANT} ä`,
				'/foods',
				''
			]) {
				await signIn(t, answers, provider, { ...person, redirect });
			}
			await signIn(t, answers, provider, {
				...person,
				redirect: ASSISTANT,
				headers: { 'accept-language': 'de' }
			});
			await account(t, sub);
		}

		const google = who(t, 'back-google');
		const first = await signIn(t, answers, 'google', { claims: { sub: google } });
		await signIn(t, answers, 'google', {
			claims: { sub: who(t, 'back-linked') },
			link: '1',
			redirect: ASSISTANT,
			cookie: cookies(t, first, 'session')
		});
		compareCalls(t, answers);
	},
	all
);

scenario(
	'answers a provider gets wrong',
	async (t) => {
		const answers = providers(t);
		const sub = who(t, 'bad');
		const now = Math.floor(Date.now() / 1000);
		const good = (nonce: string) => idToken('google', { sub, nonce });
		const tokens: [string, (nonce: string) => UpstreamReply][] = [];
		const withToken = (name: string, make: (nonce: string) => unknown) =>
			tokens.push([name, (nonce) => ({ json: { id_token: make(nonce), access_token: 'a' } })]);
		withToken('wrong nonce', () => good('another'));
		withToken('no nonce', () => idToken('google', { sub }));
		withToken('audience', (nonce) => idToken('google', { sub, nonce, aud: 'someone' }));
		withToken('audience list', (nonce) => idToken('google', { sub, nonce, aud: ['a', 'b'] }));
		withToken('no audience', (nonce) => idToken('google', { sub, nonce, aud: undefined }));
		withToken('issuer', (nonce) => idToken('google', { sub, nonce, iss: 'https://evil.example' }));
		withToken('expired', (nonce) => idToken('google', { sub, nonce, exp: now - 60 }));
		withToken('not yet', (nonce) => idToken('google', { sub, nonce, nbf: now + 3600 }));
		withToken('exp is text', (nonce) => idToken('google', { sub, nonce, exp: 'soon' }));
		withToken('unknown key id', (nonce) => idToken('google', { sub, nonce }, { kid: 'other' }));
		withToken('unknown key', (nonce) => idToken('google', { sub, nonce }, {}, unknown.privateKey));
		withToken('alg none', (nonce) => `${b64({ alg: 'none' })}.${b64({ sub, nonce })}.`);
		withToken('alg HS256', (nonce) => idToken('google', { sub, nonce }, { alg: 'HS256' }));
		withToken('crit', (nonce) => idToken('google', { sub, nonce }, { crit: ['x'], x: 1 }));
		withToken('two parts', () => 'a.b');
		withToken('not a string', () => 5);
		withToken('no token', () => undefined);
		withToken('no subject', (nonce) => idToken('google', { nonce }));
		tokens.push([
			'token endpoint refuses',
			() => ({ status: 401, json: { error: 'invalid_grant' } })
		]);
		tokens.push(['token endpoint answers text', () => ({ body: 'oops' })]);
		tokens.push(['token endpoint answers null', () => ({ body: 'null' })]);
		tokens.push(['token endpoint drops', () => ({ drop: true })]);
		for (const [name, token] of tokens) {
			const status = /nonce|subject|endpoint/.test(name) ? 500 : undefined;
			const step = await signIn(t, answers, 'google', { token, status });
			if (step.status < 400) t.same(name, step.status, 'a refusal');
		}
		await signIn(t, answers, 'infomaniak', { claims: { sub }, status: 500 });
		await account(t, sub);

		// The cookies of the round trip have to agree with the answer.
		const begun = await start(t, 'google');
		const set = cookies(t, begun, 'oidc_state', 'oidc_nonce', 'oidc_verifier');
		const back = (query: Record<string, string>, cookie: string | undefined, status: number) =>
			t.req(null, 'GET', '/api/auth/callback/google', {
				query,
				headers: { ...ip(), ...(cookie ? { cookie } : {}) },
				replace: MASKS,
				status
			});
		await back({}, set, 400);
		await back({ code: 'c' }, set, 500);
		await back({ code: 'c', state: 'other' }, set, 500);
		await back({ code: 'c', state: param(t, begun, 'state') }, undefined, 500);
		await t.req(null, 'GET', '/api/auth/callback/nobody', { query: { code: 'c' }, status: 404 });
		compareCalls(t, answers);
	},
	{ ...all, refusals: true }
);

scenario(
	'connecting and disconnecting providers',
	async (t) => {
		const answers = providers(t);
		const user = await t.user({ empty: true });
		const other = await t.user({ empty: true });
		const cookie = `session=${user.session}`;
		const sub = who(t, 'link');
		const claims = { sub, email: `${sub}@example.com`, email_verified: true };

		await start(t, 'google', { link: '1', status: 401 });
		await signIn(t, answers, 'google', { link: '1', cookie, claims });
		await account(t, sub);
		await signIn(t, answers, 'google', { link: '1', cookie, claims });
		await signIn(t, answers, 'google', {
			link: '1',
			cookie: `session=${other.session}`,
			claims
		});
		await signIn(t, answers, 'apple', {
			link: '1',
			cookie,
			claims: { sub: `${sub}-apple` },
			form: { user: '{"name":{"firstName":"Linked"}}' }
		});
		await account(t, `${sub}-apple`);
		const list = await t.req(user, 'GET', '/api/auth/identities', { as: 'session' });
		await t.req(other, 'GET', '/api/auth/identities');
		await t.req(null, 'GET', '/api/auth/identities', { status: 401 });

		const first = t.refOf({ ts: list.ts.json.identities[0].id, go: list.go.json.identities[0].id });
		const second = t.refOf({
			ts: list.ts.json.identities[1].id,
			go: list.go.json.identities[1].id
		});
		const remove = (who_: typeof user | null, id: string, options: RequestOptions = {}) =>
			t.req(who_, 'DELETE', `/api/auth/identities/${id}`, { as: 'session', ...options });
		await remove(null, first, { status: 401 });
		await t.addToken(user.id, `apps-${user.id}`, ['mcp:access']);
		await t.req(null, 'DELETE', `/api/auth/identities/${first}`, {
			headers: { authorization: `Bearer apps-${user.id}` },
			status: 403
		});
		await remove(other, first);
		await remove(user, 'nothing', { status: undefined });
		await remove(user, t.id('nobody'));
		await remove(user, first);
		await remove(user, second, { status: 409 });
		await t.req(user, 'DELETE', `/api/auth/identities/${second}`, { status: 409 });

		// With something to confirm with, an old session is asked first.
		await t.sql(`INSERT INTO local_credentials (user_id, password_hash) VALUES ($1, 'x')`, [
			user.id
		]);
		await t.sql(
			`INSERT INTO identities (id, user_id, provider, subject, created_at) VALUES ($1, $2, 'local', $3, '2026-02-01T08:00:00Z')`,
			[t.id('local'), user.id, who(t, 'name')]
		);
		await t.sql(`UPDATE sessions SET confirmed_at = '2026-01-01T00:00:00Z' WHERE user_id = $1`, [
			user.id
		]);
		await start(t, 'google', { link: '1', cookie, status: 303 });
		await start(t, 'google', {
			link: '1',
			cookie,
			status: 303,
			headers: { 'accept-language': 'de' }
		});
		await t.req(null, 'GET', '/de/api/auth/login', {
			query: { provider: 'google', link: '1' },
			headers: { ...ip(), cookie },
			status: 303
		});
		await remove(user, second, { status: 403 });
		await t.req(user, 'DELETE', `/api/auth/identities/${second}`);
		await account(t, `${sub}-apple`);
		compareCalls(t, answers);
	},
	{ ...all, refusals: true }
);

scenario(
	'a second factor after a provider',
	async (t) => {
		const answers = providers(t);
		const sub = who(t, 'mfa');
		const claims = { sub, email: `${sub}@example.com`, email_verified: true };
		const first = await signIn(t, answers, 'google', { claims });
		const cookie = cookies(t, first, 'session');
		const setup = await page(t, 'POST', '/api/auth/security/totp', { cookie });
		const code = (side: Side, steps = 0) => totp(setup[side].json.secret, steps);
		await page(t, 'POST', '/api/auth/security/totp/enable', {
			cookie,
			raw: (side) => JSON.stringify({ code: code(side, -1) }),
			headers: { 'content-type': 'application/json' }
		});
		const held = await signIn(t, answers, 'google', {
			claims,
			redirect: ASSISTANT,
			headers: { 'accept-language': 'de' }
		});
		await page(t, 'POST', '/api/auth/second-factor', {
			cookie: cookies(t, held, 'signin_2fa'),
			raw: (side) => JSON.stringify({ code: code(side) }),
			headers: { 'content-type': 'application/json' }
		});
		await account(t, sub);

		// The app's browser flow ends on the code page too, and returns with a code.
		const verifier = 'v'.repeat(43);
		const opened = await mobileStart(t, 'google', {
			code_challenge: createHash('sha256').update(verifier).digest('base64url')
		});
		const back = await mobileBack(t, answers, 'google', opened, claims);
		const finished = await page(t, 'POST', '/api/auth/second-factor', {
			cookie: cookies(t, back, 'signin_2fa'),
			raw: (side) => JSON.stringify({ code: code(side, 1) }),
			headers: { 'content-type': 'application/json' }
		});
		await exchange(t, {
			code: t.refOf({
				ts: new URL(finished.ts.json.location).searchParams.get('code')!,
				go: new URL(finished.go.json.location).searchParams.get('code')!
			}),
			code_verifier: verifier
		});

		// Native Sign in with Apple: told to go on in the browser, or nowhere.
		const apple = who(t, 'mfa-apple');
		const native = (body: Record<string, unknown>, status: number) =>
			nativeSignIn(t, { sub: apple }, body, { status, replace: MASKS });
		await native({}, 200);
		await t.sql(
			`INSERT INTO totp_credentials (user_id, secret, confirmed_at, created_at)
			 SELECT user_id, 'v1.x', '2026-02-01T08:00:00Z', '2026-02-01T08:00:00Z' FROM identities WHERE subject = $1`,
			[apple]
		);
		await native({}, 409);
		await native({ state: 's' }, 409);
		const onward = await native({ state: 's', code_challenge: 'c'.repeat(43) }, 409);
		const path = (side: Side) => onward[side].json.continue_path as string;
		const ticket = await t.req(null, 'GET', '/api/auth/me', {
			headers: {
				cookie: `signin_2fa=${t.refOf({ ts: path('ts').split('=')[1], go: path('go').split('=')[1] })}`
			}
		});
		ticket.ref('user');
		await account(t, apple);
		compareCalls(t, answers);
	},
	all
);

const mobileStart = (t: Scenario, provider: string, query: Record<string, string> = {}) =>
	t.req(null, 'GET', '/api/auth/mobile/login', {
		query: { state: `state-${++codes}`, provider, ...query },
		replace: MASKS,
		headers: ip(),
		status: 302
	});

const mobileBack = async (
	t: Scenario,
	answers: Answers,
	provider: Provider,
	begun: Step,
	claims: Record<string, unknown>,
	options: { status?: number; form?: boolean } = {}
) => {
	const code = `code-${++codes}`;
	for (const side of SIDES) {
		const nonce = location(begun, side).searchParams.get('nonce')!;
		answers.token[`${side}:${code}`] = {
			json: { id_token: idToken(provider, { nonce, ...claims }), access_token: 'a' }
		};
		answers.userinfo.a = { json: claims };
	}
	const state = param(t, begun, 'state');
	const path =
		provider === 'infomaniak'
			? '/api/auth/mobile/callback'
			: `/api/auth/mobile/callback/${provider}`;
	if (options.form) {
		return t.req(null, 'POST', path, {
			raw: `code=${code}&state=${state}`,
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				origin: ISSUERS.apple,
				...ip()
			},
			replace: MASKS,
			status: options.status ?? 302
		});
	}
	return t.req(null, 'GET', path, {
		query: { code, state },
		headers: ip(),
		replace: MASKS,
		status: options.status ?? 302
	});
};

const exchange = (t: Scenario, body: unknown, options: RequestOptions = {}) =>
	t.req(null, 'POST', '/api/auth/mobile/token', {
		body,
		mask: ['access_token', 'refresh_token'],
		headers: ip(),
		...options
	});

const nativeSignIn = async (
	t: Scenario,
	claims: Record<string, unknown>,
	body: Record<string, unknown> = {},
	options: RequestOptions & { nonce?: string; token?: string; bound?: string } = {}
) => {
	const nonce = options.nonce ?? 'raw-nonce';
	const hash = createHash('sha256');
	if (options.bound !== undefined) {
		hash.update(Uint8Array.of(0xff)).update(options.bound).update(Uint8Array.of(0));
	}
	const token =
		options.token ??
		idToken('apple', {
			aud: env.APPLE_BUNDLE_ID,
			nonce: hash.update(nonce).digest('hex'),
			...claims
		});
	const { nonce: _n, token: _t, bound: _b, ...rest } = options;
	return t.req(null, 'POST', '/api/auth/mobile/apple', {
		body: { identity_token: token, nonce, ...body },
		mask: ['access_token', 'refresh_token'],
		headers: ip(),
		...rest
	});
};

scenario(
	'the apps sign in through a provider',
	async (t) => {
		const answers = providers(t);
		const sub = who(t, 'mobile');
		const claims = { sub, email: `${sub}@example.com`, email_verified: true };
		const verifier = 'v'.repeat(43);
		const challenge = createHash('sha256').update(verifier).digest('base64url');

		const begun = await mobileStart(t, 'google', { code_challenge: challenge });
		const back = await mobileBack(t, answers, 'google', begun, claims);
		const codeOf = (step: Step) =>
			t.refOf({
				ts: location(step, 'ts').searchParams.get('code')!,
				go: location(step, 'go').searchParams.get('code')!
			});
		const code = codeOf(back);
		const issued = await exchange(t, { code, code_verifier: verifier });
		await exchange(t, { code, code_verifier: verifier }, { status: 400 });
		const refresh = issued.ref('refresh_token');
		await exchange(t, { refresh_token: refresh });
		await exchange(t, { refresh_token: 'nothing' }, { status: 401 });
		await account(t, sub);
		const access = issued.ref('access_token');
		await t.req(null, 'GET', '/api/auth/identities', {
			headers: { authorization: `Bearer ${access}` },
			status: undefined
		});

		// Without PKCE, as old builds; the fixed Infomaniak path; and Apple's form.
		const old = await mobileStart(t, 'infomaniak');
		const oldBack = await mobileBack(t, answers, 'infomaniak', old, claims);
		await exchange(t, { code: codeOf(oldBack) });
		const apple = await mobileStart(t, 'apple');
		await mobileBack(t, answers, 'apple', apple, { sub: `${sub}-a` }, { form: true });
		await account(t, `${sub}-a`);

		for (const verifierSent of [undefined, 'w'.repeat(43), 'short']) {
			const again = await mobileStart(t, 'google', { code_challenge: challenge });
			const done = await mobileBack(t, answers, 'google', again, claims);
			await exchange(t, { code: codeOf(done), code_verifier: verifierSent }, { status: 400 });
		}

		await mobileBack(t, answers, 'google', begun, claims, { status: 400 });
		const get = (query: Record<string, string>, status: number, path = 'login') =>
			t.req(null, 'GET', `/api/auth/mobile/${path}`, {
				query,
				headers: ip(),
				status,
				replace: MASKS
			});
		await get({}, 400);
		await get({ state: '' }, 400);
		await get({ state: 'x'.repeat(129) }, 400);
		await get({ state: 's', code_challenge: '' }, 400);
		await get({ state: 's', code_challenge: challenge, code_challenge_method: 'plain' }, 400);
		await get({ state: 's', code_challenge: challenge, code_challenge_method: 'S256' }, 302);
		await get({ state: 's', provider: 'nobody' }, 404);
		await get({ state: 's' }, 302);
		await get({ state: 's', code: 'c' }, 302);
		await get({ code: 'c' }, 400, 'callback');
		await get({ state: 'c' }, 400, 'callback/google');
		await get({ code: 'c', state: 'nothing' }, 400, 'callback/google');

		for (const body of [{}, [], { code: '' }, { code: 1 }, { refresh_token: '' }]) {
			await exchange(t, body, { status: 400 });
		}
		await t.req(null, 'POST', '/api/auth/mobile/token', { raw: '{', headers: ip(), status: 400 });
		for (let i = 0; i < 12; i++) {
			await exchange(t, {}, { status: undefined, headers: { 'x-forwarded-for': '192.0.2.9' } });
		}
		compareCalls(t, answers);
	},
	{ ...all, refusals: true }
);

scenario(
	'native sign in with apple',
	async (t) => {
		const answers = providers(t);
		const sub = who(t, 'native');
		const claims = { sub, email: `${sub}@example.com`, email_verified: 'true' };
		const issued = await nativeSignIn(t, claims, { name: 'Nat' });
		await nativeSignIn(
			t,
			claims,
			{ name: 'Other', server_origin: 'http://parity.test/path' },
			{
				bound: 'http://parity.test/path'
			}
		);
		await account(t, sub);
		issued.ref('access_token');
		await nativeSignIn(t, claims, { server_origin: 'http://parity.test' }, { status: 500 });
		await nativeSignIn(
			t,
			claims,
			{ server_origin: 'https://parity.test' },
			{
				bound: 'https://parity.test',
				status: 401
			}
		);
		await nativeSignIn(t, claims, { server_origin: 'not a url' }, { status: 401 });
		await nativeSignIn(t, claims, { server_origin: 'ftp://parity.test' }, { status: 401 });
		await nativeSignIn(t, claims, { nonce: 'another' }, { status: 500 });
		await nativeSignIn(t, claims, {}, { token: 'nonsense', status: 401 });
		await nativeSignIn(t, { ...claims, aud: env.APPLE_SERVICES_ID }, {}, { status: 401 });
		await nativeSignIn(t, { email: 'x@example.com' }, {}, { status: 500 });
		await nativeSignIn(t, claims, { name: 'x'.repeat(257) }, { status: 400 });
		await nativeSignIn(t, claims, { code_challenge: 'short' }, { status: 400 });
		await nativeSignIn(t, claims, { state: '' }, { status: 400 });
		await t.req(null, 'POST', '/api/auth/mobile/apple', { raw: '{', headers: ip(), status: 400 });
		for (let i = 0; i < 12; i++) {
			await t.req(null, 'POST', '/api/auth/mobile/apple', {
				body: {},
				headers: { 'x-forwarded-for': '192.0.2.10' },
				status: undefined
			});
		}
		compareCalls(t, answers);
	},
	{ ...all, refusals: true }
);

scenario(
	'sign-up closed to other addresses',
	async (t) => {
		const answers = providers(t);
		const sub = who(t, 'closed');
		const google = (email: string | undefined, verified: unknown, s: string) => ({
			claims: { sub: s, email, email_verified: verified }
		});
		await signIn(t, answers, 'google', google('nobody@example.com', true, `${sub}-1`));
		await signIn(t, answers, 'google', {
			...google('nobody@example.com', true, `${sub}-1`),
			headers: { 'accept-language': 'de' }
		});
		await signIn(t, answers, 'google', {
			...google('nobody@example.com', true, `${sub}-1`),
			redirect: ASSISTANT,
			headers: { 'accept-language': 'de' }
		});
		await signIn(t, answers, 'google', google('ALLOWED@example.com', true, `${sub}-2`));
		await signIn(t, answers, 'google', google('allowed@example.com', false, `${sub}-3`));
		await signIn(t, answers, 'google', google('someone@open.example', true, `${sub}-4`));
		await signIn(t, answers, 'google', google(undefined, true, `${sub}-5`));
		await signIn(t, answers, 'google', google('open.example', true, `${sub}-8`));
		await signIn(t, answers, 'google', google('@open.example', true, `${sub}-9`));
		// Someone who has an account keeps it.
		await signIn(t, answers, 'google', google('nobody@example.com', true, `${sub}-2`));
		for (const i of [1, 2, 3, 4, 5, 8, 9]) await account(t, `${sub}-${i}`);

		const begun = await mobileStart(t, 'google');
		await mobileBack(t, answers, 'google', begun, { sub: `${sub}-6` });
		await nativeSignIn(t, { sub: `${sub}-7` }, {}, { status: 403 });
		compareCalls(t, answers);
	},
	closed
);

scenario(
	'disconnecting the ways in',
	async (t) => {
		const answers = providers(t);
		// An account from before identities, which only the old column names.
		const old = who(t, 'old');
		await t.sql(`INSERT INTO users (id, infomaniak_sub) VALUES ($1, $2)`, [t.id(old), old]);
		const claims = { sub: old, email: `${old}@example.org`, email_verified: true };
		const infomaniak = () =>
			signIn(t, answers, 'infomaniak', { claims: { sub: old }, userinfo: claims });
		const cookie = cookies(t, await infomaniak(), 'session');
		const ways = async (name: string) => {
			const { ts, go } = await t.sql(
				`SELECT u.id = $1 AS adopted, u.infomaniak_sub,
				   (SELECT string_agg(provider, ',' ORDER BY provider) FROM identities WHERE user_id = u.id) AS ways,
				   (SELECT count(*)::int FROM local_credentials WHERE user_id = u.id) AS passwords
				 FROM users u WHERE u.id = $1 OR u.infomaniak_sub = $2 ORDER BY 1`,
				[t.id(old), old]
			);
			t.same(name, ts, go);
		};
		await ways('adopted');

		const disconnect = async (provider: string, options: RequestOptions = {}) => {
			const listed = await page(t, 'GET', '/api/auth/identities', { cookie });
			const path = (side: Side) =>
				listed[side].json.identities.find((i: { provider: string }) => i.provider === provider)
					.id as string;
			const id = t.refOf({ ts: path('ts'), go: path('go') });
			return page(t, 'DELETE', `/api/auth/identities/${id}`, { cookie, ...options });
		};
		await disconnect('infomaniak', { status: 409, note: 'the only way in' });
		await page(t, 'PUT', '/api/auth/security/password', {
			cookie,
			body: { username: username(t), password: 'correct horse battery staple' }
		});
		await disconnect('infomaniak');
		await ways('the old column is cleared');
		await infomaniak();
		await signIn(t, answers, 'infomaniak', {
			link: '1',
			cookie,
			claims: { sub: `${old}-2` },
			userinfo: { sub: `${old}-2` }
		});
		await ways('linked again');
		await disconnect('local');
		await ways('the password is gone');
		compareCalls(t, answers);
	},
	{ ...all, refusals: true }
);

scenario(
	'too many trips to and from a provider',
	async (t) => {
		const answers = providers(t);
		// An address of its own each time: the limits outlive a scenario.
		const hammer = async (
			path: string,
			query: Record<string, string>,
			times: number,
			status?: number
		) => {
			const from = ip();
			for (let i = 0; i < times; i++) {
				await t.req(null, 'GET', path, {
					query,
					headers: from,
					replace: MASKS,
					status: i < times - 1 ? status : undefined
				});
			}
		};
		await hammer('/api/auth/login', { provider: 'google' }, 6);
		await hammer('/api/auth/callback/google', { code: 'c', state: 's' }, 6, 500);
		await hammer('/api/auth/mobile/login', { state: 's', provider: 'google' }, 11);
		await hammer('/api/auth/mobile/callback/google', { code: 'c', state: 'nothing' }, 6);
		const from = ip();
		for (let i = 0; i < 6; i++) {
			await t.req(null, 'POST', '/api/auth/callback/apple', {
				raw: 'code=c&state=s',
				headers: {
					'content-type': 'application/x-www-form-urlencoded',
					origin: ISSUERS.apple,
					...from
				},
				status: undefined
			});
		}
		compareCalls(t, answers);
	},
	{ ...all, refusals: true }
);

scenario(
	'a connection started for one provider, finished at another',
	async (t) => {
		const answers = providers(t);
		const user = await t.user({ empty: true });
		const begun = await start(t, 'google', { link: '1', cookie: `session=${user.session}` });
		const sub = who(t, 'crossed');
		for (const side of SIDES) {
			const nonce = location(begun, side).searchParams.get('nonce')!;
			answers.token[`${side}:crossed`] = {
				json: { id_token: idToken('infomaniak', { nonce, sub }), access_token: 'crossed' }
			};
		}
		answers.userinfo.crossed = { json: { sub } };
		await t.req(null, 'GET', '/api/auth/callback', {
			query: { code: 'crossed', state: param(t, begun, 'state') },
			headers: {
				cookie: cookies(t, begun, 'oidc_state', 'oidc_nonce', 'oidc_verifier'),
				...ip()
			},
			replace: MASKS,
			status: 400
		});
		await account(t, sub);
		compareCalls(t, answers);
	},
	{ ...all, refusals: true }
);
