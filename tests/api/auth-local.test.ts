import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createAuthenticator } from '../helpers/authenticator';
import { createTableDB } from '../helpers/table-db';
import {
	identities,
	localCredentials,
	oauthTokens,
	passkeys,
	recoveryCodes,
	sessions,
	totpCredentials,
	users
} from '../../src/lib/server/schema';
import { totpCode, totpStep } from '../../src/lib/server/local-auth/totp';

const ORIGIN = 'https://food.example.com';
const PASSWORD = 'three brown horses';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const USER = {
	id: '6f0cc8a5-31a7-4a35-9b1b-0d1c8b1f6a11',
	name: 'Anna',
	email: null,
	locale: 'de'
};
const PASSKEY_ID = '0b9d3f60-7f0e-4a55-8a36-6b1f7e9f0c22';

const config = vi.hoisted(() => ({
	localAccounts: { enabled: true, signup: true },
	signup: { allowedEmails: null },
	session: { secret: 'test-secret-32-bytes-long-string!' },
	app: { url: 'https://food.example.com', secureCookies: true }
}));
const createSession = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ token: 'token' })));
const markSessionConfirmed = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}));
const rateLimit = vi.hoisted(() => vi.fn((..._args: unknown[]) => {}));

const store = createTableDB();

vi.mock('$lib/server/env', () => ({ config }));
vi.mock('$lib/server/client-ip', () => ({ getRequestIp: () => '203.0.113.9' }));
vi.mock('$lib/server/rate-limit', () => ({ rateLimit }));
vi.mock('$lib/server/session', () => ({ createSession, markSessionConfirmed }));
vi.mock('$lib/server/db', async () => ({
	...(await vi.importActual<typeof import('$lib/server/schema')>('$lib/server/schema')),
	getDB: () => store.db
}));

vi.mock('$lib/server/auth-providers', () => ({
	enabledProviderIds: () => ['google'],
	defaultProviderId: () => 'google',
	getProvider: () => ({
		id: 'google',
		clientId: 'client',
		redirectUri: 'https://food.example.com/api/auth/callback/google',
		authorizeEndpoint: 'https://idp.example/authorize',
		scopes: ['openid']
	})
}));

const { GET: startProviderSignIn } = await import('../../src/routes/api/auth/login/+server');
const routes = {
	register: await import('../../src/routes/api/auth/local/register/+server'),
	login: await import('../../src/routes/api/auth/local/login/+server'),
	secondFactor: await import('../../src/routes/api/auth/second-factor/+server'),
	signIn: await import('../../src/routes/api/auth/sign-in/+server'),
	passkeyOptions: await import('../../src/routes/api/auth/passkey/options/+server'),
	passkeyLogin: await import('../../src/routes/api/auth/passkey/login/+server'),
	security: await import('../../src/routes/api/auth/security/+server'),
	confirm: await import('../../src/routes/api/auth/security/confirm/+server'),
	confirmOptions: await import('../../src/routes/api/auth/security/confirm/options/+server'),
	password: await import('../../src/routes/api/auth/security/password/+server'),
	totp: await import('../../src/routes/api/auth/security/totp/+server'),
	totpEnable: await import('../../src/routes/api/auth/security/totp/enable/+server'),
	codes: await import('../../src/routes/api/auth/security/recovery-codes/+server'),
	addPasskey: await import('../../src/routes/api/auth/security/passkeys/+server'),
	addPasskeyOptions: await import('../../src/routes/api/auth/security/passkeys/options/+server'),
	passkey: await import('../../src/routes/api/auth/security/passkeys/[id]/+server'),
	identity: await import('../../src/routes/api/auth/identities/[id]/+server')
};
const { hashPassword } = await import('../../src/lib/server/local-auth/password');
const { startAppSignIn, isAppSignInOpen, holdForSecondFactor, pendingSecondFactor } =
	await import('../../src/lib/server/local-auth/sign-in');
const { consumeWebTransaction } = await import('../../src/lib/server/auth-transactions');
const { RateLimitError } = await import('../../src/lib/server/errors');
const { resolveUser } = await import('../../src/lib/server/admin/flag');
const { createAccountFor, removeSecondFactor, resetPassword } =
	await import('../../src/lib/server/local-auth/recovery');

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A browser tab. `confirmedAt` is when a signed-in one last proved who it is. */
function browser(signedIn?: { confirmedAt: Date | null }) {
	const jar = new Map<string, string>();
	const cookies = {
		get: (name: string) => jar.get(name),
		set: (name: string, value: string) => void jar.set(name, value),
		delete: (name: string) => void jar.delete(name)
	};
	const send = async (
		route: keyof typeof routes,
		method: Method,
		body?: unknown,
		params: Record<string, string> = {},
		query = ''
	) => {
		const event = {
			cookies,
			url: new URL(query, ORIGIN),
			params,
			locals: signedIn
				? { user: USER, session: { id: 'session-1', userId: USER.id, ...signedIn } }
				: {},
			request: new Request(ORIGIN, {
				method,
				headers: { 'accept-language': 'de', 'user-agent': 'Mozilla/5.0 (iPhone)' },
				body: body === undefined ? undefined : JSON.stringify(body)
			})
		};
		const handlers = routes[route] as unknown as Record<
			string,
			(event: unknown) => Promise<Response>
		>;
		const response = await handlers[method](event);
		return { status: response.status, body: (await response.json()) as any };
	};
	return {
		jar,
		cookies: cookies as never,
		send,
		post: (route: keyof typeof routes, body: unknown = {}) => send(route, 'POST', body)
	};
}

const settings = () => browser({ confirmedAt: new Date() });
const staleSettings = () => browser({ confirmedAt: new Date(Date.now() - 16 * 60_000) });

const passwordHash = await hashPassword(PASSWORD);

/** An account with a username and password. */
const haveLocalAccount = () => {
	store.rows.set(identities, [
		{
			id: 'identity-1',
			provider: 'local',
			subject: 'anna',
			username: 'anna',
			user: USER,
			passwordHash
		}
	]);
	store.rows.set(localCredentials, [{ passwordHash }]);
	store.rows.set(users, [USER]);
};

const codeFor = (secret: string, offset = 0) => totpCode(secret, totpStep(Date.now()) + offset);

/** Runs the real setup and leaves the rows it wrote where the next sign-in finds them. */
const turnOnSecondFactor = async () => {
	const { body } = await settings().post('totp');
	const started = store.writes.findLast(({ table }) => table === totpCredentials)!.values;
	const row = { userId: USER.id, lastUsedStep: null, confirmedAt: null, ...started };
	store.rows.set(totpCredentials, [row]);
	const enabled = await settings().post('totpEnable', { code: codeFor(body.secret, -1) });
	store.rows.set(totpCredentials, [{ ...row, confirmedAt: new Date() }]);
	return { secret: body.secret as string, enabled };
};

const havePasskey = async () => {
	const phone = createAuthenticator({ origin: ORIGIN, rpId: 'food.example.com' });
	const { body: options } = await settings().post('addPasskeyOptions');
	const added = await settings().post('addPasskey', { passkey: phone.register(options) });
	const passkey = {
		...store.writes.findLast(({ table }) => table === passkeys)!.values,
		id: PASSKEY_ID,
		createdAt: new Date(),
		lastUsedAt: null
	};
	store.rows.set(passkeys, [{ ...passkey, passkey, user: USER }]);
	return { phone, added };
};

const written = (table: unknown) => store.writes.filter((write) => write.table === table);

beforeEach(() => {
	store.reset();
	vi.clearAllMocks();
	config.localAccounts = { enabled: true, signup: true };
	config.app.url = ORIGIN;
});

describe('a username and password', () => {
	test('registering stores a hash and opens a session', async () => {
		const tab = browser();
		const answer = await tab.post('register', { username: ' Anna ', password: PASSWORD });
		expect(answer).toEqual({ status: 201, body: { location: '/de/home', external: false } });
		expect(written(users)[0].values).toEqual({ name: 'Anna', locale: 'de' });
		expect(written(identities)[0].values).toMatchObject({ provider: 'local', subject: 'anna' });
		expect(written(localCredentials)[0].values.passwordHash).toMatch(/^\$argon2id\$/);
		expect(tab.jar.get('session')).toBe('token');
	});

	test.each([
		['a b', PASSWORD, 'username_invalid'],
		['anna', 'kurz', 'password_too_short'],
		['anna', 'password123', 'password_too_common']
	])('refuses %s / %s with %s', async (username, password, code) => {
		const answer = await browser().post('register', { username, password });
		expect(answer).toMatchObject({ status: 400, body: { error: code, code } });
		expect(store.writes).toEqual([]);
	});

	test('a username someone took meanwhile is a refusal, not an error', async () => {
		const taken = Object.assign(new Error('duplicate key'), {
			name: 'PostgresError',
			constraint_name: 'uq_identities_provider_subject'
		});
		store.failures.set(identities, taken);
		const answer = await browser().post('register', { username: 'anna', password: PASSWORD });
		expect(answer).toMatchObject({ status: 409, body: { code: 'username_taken' } });
	});

	test('signing in checks the password and says nothing about the username', async () => {
		haveLocalAccount();
		const tab = browser();
		expect(await tab.post('login', { username: 'ANNA', password: PASSWORD })).toEqual({
			status: 200,
			body: { location: '/de/home', external: false }
		});
		expect(createSession).toHaveBeenCalledWith(USER.id, undefined);
		expect(rateLimit).toHaveBeenCalledWith('auth:local:user:anna', 30, 15 * 60_000);

		const wrong = await browser().post('login', { username: 'anna', password: 'nope nope' });
		store.rows.delete(identities);
		const unknown = await browser().post('login', { username: 'berta', password: PASSWORD });
		const impossible = await browser().post('login', { username: '??', password: PASSWORD });
		expect(wrong).toMatchObject({ status: 401, body: { code: 'invalid_credentials' } });
		expect([unknown, impossible]).toEqual([wrong, wrong]);
	});

	test('nothing works while local accounts are off, and sign-up can close alone', async () => {
		haveLocalAccount();
		const body = { username: 'anna', password: PASSWORD };
		config.localAccounts = { enabled: true, signup: false };
		expect(await browser().post('register', body)).toMatchObject({
			status: 403,
			body: { code: 'signup_closed' }
		});
		config.localAccounts = { enabled: false, signup: false };
		for (const route of ['register', 'login'] as const) {
			expect((await browser().post(route, body)).body.code).toBe('not_available');
		}
		expect(createSession).not.toHaveBeenCalled();
	});

	test('a throttled client and a broken body get their own codes', async () => {
		expect(await browser().post('login', { username: 'anna' })).toMatchObject({
			status: 400,
			body: { code: 'invalid_request' }
		});
		rateLimit.mockImplementationOnce(() => {
			throw new RateLimitError(30);
		});
		expect(await browser().post('login', { username: 'anna', password: PASSWORD })).toMatchObject({
			status: 429,
			body: { code: 'rate_limited' }
		});
	});

	test('an unexpected failure is a 500 without details', async () => {
		store.failures.set(users, new Error('secret detail'));
		const answer = await browser().post('register', { username: 'anna', password: PASSWORD });
		expect(answer.status).toBe(500);
		expect(JSON.stringify(answer.body)).not.toContain('secret detail');
	});
});

describe('a sign-in an assistant needed', () => {
	const redirect = '/api/oauth/authorize?response_type=code&client_id=c&state=a%20b';
	const back = { location: redirect, external: false };

	test('leads back to its request, whatever the way in', async () => {
		const body = { username: 'anna', password: PASSWORD, redirect };
		expect((await browser().post('register', body)).body).toEqual(back);
		haveLocalAccount();
		expect((await browser().post('login', body)).body).toEqual(back);

		const { phone } = await havePasskey();
		const tab = browser();
		const { body: options } = await tab.post('passkeyOptions');
		const passkey = phone.sign(options);
		expect((await tab.post('passkeyLogin', { passkey, redirect })).body).toEqual(back);
	});

	test('still does so after the second factor', async () => {
		haveLocalAccount();
		const { secret } = await turnOnSecondFactor();
		const tab = browser();
		const first = await tab.post('login', { username: 'anna', password: PASSWORD, redirect });
		expect(first.body).toEqual({ location: '/de/login/verify', external: false });
		expect((await tab.post('secondFactor', { code: codeFor(secret) })).body).toEqual(back);
	});

	test('leads nowhere else, and not away from the app', async () => {
		haveLocalAccount();
		const body = { username: 'anna', password: PASSWORD };
		for (const other of ['https://evil.example/', `//evil.example${redirect}`, '/foods', '']) {
			const answer = await browser().post('login', { ...body, redirect: other });
			expect(answer.body).toEqual({ location: '/de/home', external: false });
		}
		const app = startAppSignIn({ state: 's', codeChallenge: CHALLENGE });
		const answer = await browser().post('login', { ...body, app, redirect });
		expect(answer.body.location).toMatch(/^bissbilanz:\/\//);
	});

	test.each([
		['a sign-in', '', redirect],
		['a sign-in to another place', '', undefined],
		['connecting a provider', '&link=1', undefined]
	])('%s with a provider keeps it on the server', async (name, link, returnTo) => {
		const to = name.includes('another') ? '/foods' : redirect;
		const url = new URL(`${ORIGIN}/api/auth/login?provider=google${link}`);
		url.searchParams.set('redirect', to);
		const session = { id: 'session-1', userId: USER.id, confirmedAt: new Date() };
		const started = async () =>
			startProviderSignIn({
				url,
				locals: link ? { user: USER, session } : {},
				cookies: browser().cookies
			} as never);
		const { location } = await started().catch((err) => err);
		const state = new URL(location).searchParams.get('state')!;
		expect(consumeWebTransaction(state)?.returnTo).toBe(returnTo);
	});
});

describe('a sign-in the app started', () => {
	test('ends in its deep link and opens no session', async () => {
		haveLocalAccount();
		const app = startAppSignIn({ state: 's 1', codeChallenge: CHALLENGE });
		expect(isAppSignInOpen(app)).toBe(true);
		const tab = browser();
		const { body } = await tab.post('login', { username: 'anna', password: PASSWORD, app });
		expect(body.external).toBe(true);
		expect(body.location).toMatch(/^bissbilanz:\/\/oauth\/callback\?code=[\w-]+&state=s%201$/);
		expect(tab.jar.has('session')).toBe(false);
	});

	test('is refused when the page is too old', async () => {
		haveLocalAccount();
		expect(isAppSignInOpen('gone')).toBe(false);
		const body = { username: 'anna', password: PASSWORD, app: 'gone' };
		expect(await browser().post('login', body)).toMatchObject({
			status: 410,
			body: { code: 'expired' }
		});
	});
});

describe('what the sign-in pages show', () => {
	const options = {
		appExpired: false,
		providers: ['google'],
		localAccounts: { enabled: true, signup: true },
		passkeys: true,
		secondFactor: false
	};
	const ask = async (query = '', tab = browser()) =>
		(await tab.send('signIn', 'GET', undefined, {}, query)).body;

	test('the ways in, or none of the providers for a page an app opened', async () => {
		expect(await ask()).toEqual(options);
		const app = startAppSignIn({ state: 's', codeChallenge: CHALLENGE });
		expect(await ask(`?app=${app}`)).toEqual({ ...options, providers: [] });
		for (const query of ['?app=gone', '?app=']) {
			expect(await ask(query)).toEqual({ ...options, providers: [], appExpired: true });
		}
	});

	test('whether a sign-in waits for its code', async () => {
		const tab = browser();
		tab.jar.set('signin_2fa', 'gone');
		expect(await ask('', tab)).toEqual(options);
		const waiting = { userId: USER.id, locale: null, destination: { kind: 'web' as const } };
		tab.jar.set('signin_2fa', holdForSecondFactor(waiting));
		expect(await ask('', tab)).toEqual({ ...options, secondFactor: true });
	});
});

describe('two-factor sign-in', () => {
	test('is set up with a code and gives ten recovery codes', async () => {
		haveLocalAccount();
		const { secret, enabled } = await turnOnSecondFactor();
		expect(enabled.body.recoveryCodes).toHaveLength(10);
		const stored = JSON.stringify(store.writes.map(({ values }) => values));
		expect(stored).not.toContain(secret);
		expect(stored).not.toContain(enabled.body.recoveryCodes[0]);

		expect((await settings().post('totpEnable', { code: codeFor(secret) })).body.code).toBe(
			'already_enabled'
		);
	});

	test('a wrong first code leaves it off', async () => {
		haveLocalAccount();
		await settings().post('totp');
		const { values } = written(totpCredentials)[0];
		store.rows.set(totpCredentials, [{ ...values, confirmedAt: null, lastUsedStep: null }]);
		const answer = await settings().post('totpEnable', { code: '000000' });
		expect(answer).toMatchObject({ status: 401, body: { code: 'invalid_code' } });
		expect(written(recoveryCodes)).toEqual([]);
	});

	test('asks for the code after the password and before any session', async () => {
		haveLocalAccount();
		const { secret } = await turnOnSecondFactor();
		const tab = browser();
		const first = await tab.post('login', { username: 'anna', password: PASSWORD });
		expect(first.body).toEqual({ location: '/de/login/verify', external: false });
		expect(createSession).not.toHaveBeenCalled();
		expect(pendingSecondFactor(tab.cookies)).toMatchObject({ userId: USER.id });

		const wrong = await tab.post('secondFactor', { code: '000000' });
		expect(wrong).toMatchObject({ status: 401, body: { code: 'invalid_code' } });
		const right = await tab.post('secondFactor', { code: codeFor(secret) });
		expect(right.body).toEqual({ location: '/de/home', external: false });
		expect(tab.jar.get('session')).toBe('token');
		expect(pendingSecondFactor(tab.cookies)).toBeUndefined();
	});

	test('takes an unused recovery code, and nothing that is no code', async () => {
		haveLocalAccount();
		const { enabled } = await turnOnSecondFactor();
		store.unmatched.add(recoveryCodes);
		const tab = browser();
		await tab.post('login', { username: 'anna', password: PASSWORD });
		const [code] = enabled.body.recoveryCodes;
		expect((await tab.post('secondFactor', { code })).status).toBe(401);
		expect((await tab.post('secondFactor', { code: 'not a code' })).status).toBe(401);
		store.unmatched.clear();
		expect((await tab.post('secondFactor', { code })).status).toBe(200);
	});

	test('five wrong codes end the attempt', async () => {
		haveLocalAccount();
		await turnOnSecondFactor();
		const tab = browser();
		await tab.post('login', { username: 'anna', password: PASSWORD });
		const answers = [];
		for (let i = 0; i < 6; i++) {
			answers.push((await tab.post('secondFactor', { code: '000000' })).status);
		}
		expect(answers).toEqual([401, 401, 401, 401, 410, 410]);
	});

	test('a sign-in held for the app ends in the app', async () => {
		haveLocalAccount();
		const { secret } = await turnOnSecondFactor();
		const tab = browser();
		const destination = { kind: 'app', state: 's1', codeChallenge: CHALLENGE } as const;
		tab.jar.set('signin_2fa', holdForSecondFactor({ userId: USER.id, locale: 'de', destination }));
		const answer = await tab.post('secondFactor', { code: codeFor(secret) });
		expect(answer.body.location).toMatch(/^bissbilanz:\/\//);
		expect(tab.jar.has('session')).toBe(false);
	});

	test('a changed SESSION_SECRET refuses the app’s codes without failing', async () => {
		haveLocalAccount();
		const { secret } = await turnOnSecondFactor();
		const before = config.session.secret;
		config.session.secret = 'another-secret-32-bytes-long-str!';
		try {
			const tab = browser();
			await tab.post('login', { username: 'anna', password: PASSWORD });
			expect((await tab.post('secondFactor', { code: codeFor(secret) })).status).toBe(401);
		} finally {
			config.session.secret = before;
		}
	});

	test('can be turned off and get new recovery codes, but not a second secret', async () => {
		haveLocalAccount();
		expect((await settings().post('codes')).body.code).toBe('not_enabled');
		await turnOnSecondFactor();
		expect((await settings().post('codes')).body.recoveryCodes).toHaveLength(10);
		expect((await settings().send('totp', 'DELETE')).status).toBe(200);
		expect(store.writes.slice(-2).map(({ op, table }) => [op, table])).toEqual([
			['delete', totpCredentials],
			['delete', recoveryCodes]
		]);
	});
});

describe('passkeys', () => {
	test('one is added, named after its device, and signs in without a second factor', async () => {
		haveLocalAccount();
		await turnOnSecondFactor();
		const { phone, added } = await havePasskey();
		expect(added).toMatchObject({
			status: 201,
			body: { passkey: { name: 'iPhone', synced: true } }
		});

		const tab = browser();
		const { body: options } = await tab.post('passkeyOptions');
		const passkey = phone.sign(options);
		expect(await tab.post('passkeyLogin', { passkey })).toEqual({
			status: 200,
			body: { location: '/de/home', external: false }
		});
		expect(written(passkeys).at(-1)).toMatchObject({ op: 'update', values: { counter: 1 } });
		const replay = await browser().post('passkeyLogin', { passkey });
		expect(replay).toMatchObject({ status: 401, body: { code: 'passkey_failed' } });
	});

	test('refuses an unknown one, another origin and a challenge made for something else', async () => {
		haveLocalAccount();
		const { phone } = await havePasskey();
		const signInOptions = async () => (await browser().post('passkeyOptions')).body;
		const phished = phone.sign(await signInOptions(), { origin: 'https://food.example.net' });
		const { body: confirmOptions } = await staleSettings().post('confirmOptions');
		const codes = [
			(await browser().post('passkeyLogin', { passkey: phished })).body.code,
			(await browser().post('passkeyLogin', { passkey: phone.sign(confirmOptions) })).body.code
		];
		store.rows.delete(passkeys);
		const unknown = phone.sign(await signInOptions());
		codes.push((await browser().post('passkeyLogin', { passkey: unknown })).body.code);
		codes.push((await staleSettings().post('confirm', { passkey: unknown })).body.code);
		expect(codes).toEqual([
			'passkey_failed',
			'passkey_failed',
			'passkey_unknown',
			'passkey_unknown'
		]);
	});

	test('is no way into a password account while local accounts are off', async () => {
		haveLocalAccount();
		const { phone } = await havePasskey();
		config.localAccounts = { enabled: false, signup: false };
		const signIn = async () => {
			const { body: options } = await browser().post('passkeyOptions');
			return browser().post('passkeyLogin', { passkey: phone.sign(options) });
		};
		expect((await signIn()).body.code).toBe('not_available');
		store.rows.set(identities, [{ provider: 'local' }, { provider: 'google' }]);
		expect((await signIn()).status).toBe(200);
	});

	test('the same one twice, too many, and an address without passkeys are refusals', async () => {
		haveLocalAccount();
		store.failures.set(
			passkeys,
			Object.assign(new Error('duplicate key'), {
				name: 'PostgresError',
				constraint_name: 'idx_passkeys_credential_id'
			})
		);
		const phone = createAuthenticator({ origin: ORIGIN, rpId: 'food.example.com' });
		const { body: options } = await settings().post('addPasskeyOptions');
		const again = await settings().post('addPasskey', { passkey: phone.register(options) });
		expect(again).toMatchObject({ status: 409, body: { code: 'passkey_exists' } });

		store.rows.set(
			passkeys,
			Array.from({ length: 20 }, (_, i) => ({ credentialId: `key-${i}`, transports: null }))
		);
		expect((await settings().post('addPasskeyOptions')).body.code).toBe('passkey_limit');

		for (const url of ['http://food.example.com', 'https://192.168.1.4', 'nonsense']) {
			config.app.url = url;
			expect((await browser().post('passkeyOptions')).body.code).toBe('not_available');
		}
	});

	test('one is renamed and removed by its id', async () => {
		haveLocalAccount();
		await havePasskey();
		const params = { id: PASSKEY_ID };
		const renamed = await settings().send('passkey', 'PATCH', { name: ' Old phone ' }, params);
		expect(renamed.status).toBe(200);
		expect(written(passkeys).at(-1)).toMatchObject({ op: 'update', values: { name: 'Old phone' } });
		store.unmatched.add(passkeys);
		const missing = await settings().send('passkey', 'PATCH', { name: 'x' }, params);
		expect(missing.status).toBe(404);
		expect((await settings().send('passkey', 'DELETE', undefined, params)).status).toBe(200);
		expect(written(passkeys).at(-1)!.op).toBe('delete');
	});
});

describe('the security settings', () => {
	test('say how the account signs in', async () => {
		haveLocalAccount();
		await turnOnSecondFactor();
		await havePasskey();
		store.rows.set(recoveryCodes, [{ left: 9 }]);
		expect((await staleSettings().send('security', 'GET')).body).toMatchObject({
			localAccounts: true,
			username: 'anna',
			passkeysAvailable: true,
			passkeys: [{ id: PASSKEY_ID, name: 'iPhone' }],
			secondFactor: { enabled: true, recoveryCodesLeft: 9 },
			confirmation: { required: true, methods: ['code', 'passkey'] }
		});
	});

	test('are for web sessions only', async () => {
		expect((await browser().send('security', 'GET')).status).toBe(401);
	});

	test('ask for a fresh proof before every change', async () => {
		haveLocalAccount();
		const tab = staleSettings();
		const passkey = createAuthenticator({ origin: ORIGIN, rpId: 'x' }).register({
			challenge: 'eA',
			user: { id: 'eA' }
		});
		const params = { id: 'identity-1' };
		const attempts = [
			await tab.send('password', 'PUT', { password: 'four green cows' }),
			await tab.post('totp'),
			await tab.post('totpEnable', { code: '000000' }),
			await tab.send('totp', 'DELETE'),
			await tab.post('codes'),
			await tab.post('addPasskeyOptions'),
			await tab.post('addPasskey', { passkey }),
			await tab.send('passkey', 'DELETE', undefined, { id: PASSKEY_ID }),
			await tab.send('identity', 'DELETE', undefined, params)
		];
		expect(attempts.map(({ body }) => body.code)).toEqual(
			attempts.map(() => 'confirmation_required')
		);
		expect(store.writes).toEqual([]);
	});

	test('connecting a provider asks for the same proof', async () => {
		haveLocalAccount();
		const connect = (confirmedAt: Date | null) => {
			const url = new URL(`${ORIGIN}/api/auth/login?provider=google&link=1`);
			const session = { id: 'session-1', userId: USER.id, confirmedAt };
			return startProviderSignIn({
				url,
				locals: { user: USER, session },
				cookies: browser().cookies
			} as never);
		};
		await expect(connect(null)).rejects.toMatchObject({
			location: expect.stringContaining('/settings/security?link_error=confirmation_required')
		});
		await expect(connect(new Date())).rejects.toMatchObject({
			location: expect.stringMatching(/^https:\/\/idp\.example\/authorize\?/)
		});
	});

	test('take the password, but not once there is a second factor', async () => {
		haveLocalAccount();
		expect((await staleSettings().post('confirm', { password: 'nope' })).status).toBe(401);
		expect((await staleSettings().post('confirm', { code: '123456' })).status).toBe(401);
		expect(markSessionConfirmed).not.toHaveBeenCalled();
		expect((await staleSettings().post('confirm', { password: PASSWORD })).status).toBe(200);
		expect(markSessionConfirmed).toHaveBeenCalledWith('session-1');

		const { secret } = await turnOnSecondFactor();
		expect((await staleSettings().post('confirm', { password: PASSWORD })).status).toBe(401);
		expect((await staleSettings().post('confirm', { code: codeFor(secret) })).status).toBe(200);
	});

	test('take a passkey', async () => {
		haveLocalAccount();
		const { phone } = await havePasskey();
		const { body: options } = await staleSettings().post('confirmOptions');
		expect(options.allowCredentials.map((c: { id: string }) => c.id)).toEqual([phone.id]);
		const answer = await staleSettings().post('confirm', { passkey: phone.sign(options) });
		expect(answer.status).toBe(200);
	});

	test('ask nothing of an account that only uses a provider, which can add a password', async () => {
		const add = (body: unknown) => staleSettings().send('password', 'PUT', body);
		expect((await add({ password: PASSWORD })).body.code).toBe('username_invalid');
		expect((await add({ username: 'Gina', password: PASSWORD })).status).toBe(200);
		expect(written(identities)[0].values).toMatchObject({ provider: 'local', subject: 'gina' });
		config.localAccounts = { enabled: false, signup: false };
		expect((await add({ username: 'gina', password: PASSWORD })).body.code).toBe('not_available');
	});

	test('a new password signs out everything else', async () => {
		haveLocalAccount();
		const changed = await settings().send('password', 'PUT', { password: 'four green cows' });
		expect(changed.status).toBe(200);
		expect(store.writes.map(({ op, table }) => [op, table])).toEqual([
			['update', localCredentials],
			['delete', sessions],
			['delete', oauthTokens]
		]);
	});

	test('the username goes with its password, and never as the last way in', async () => {
		haveLocalAccount();
		const remove = () => settings().send('identity', 'DELETE', undefined, { id: 'identity-1' });
		await expect(remove()).rejects.toMatchObject({ status: 409 });
		store.rows.get(identities)!.push({ id: 'identity-2', provider: 'google' });
		expect((await remove()).status).toBe(200);
		expect(store.writes.map(({ op, table }) => [op, table])).toEqual([
			['delete', identities],
			['delete', localCredentials]
		]);
	});
});

describe('the command line of whoever runs the server', () => {
	test('creates an account although sign-up is closed', async () => {
		config.localAccounts = { enabled: true, signup: false };
		const { user, password } = await createAccountFor(store.db, 'Gran');
		expect(user.name).toBe('Gran');
		expect(password).toMatch(/^[a-z2-9]{20}$/);
	});

	test('resets the password of an account that has one', async () => {
		haveLocalAccount();
		const { username, password } = await resetPassword(store.db, 'anna');
		expect(username).toBe('anna');
		expect(password).toHaveLength(20);
		expect(written(sessions)[0].op).toBe('delete');
		store.rows.delete(identities);
		await expect(resetPassword(store.db, 'anna')).rejects.toThrow('has no password');
	});

	test('turns two-factor sign-in off', async () => {
		haveLocalAccount();
		store.rows.set(totpCredentials, [{ userId: USER.id }]);
		expect((await removeSecondFactor(store.db, 'anna')).removed).toBe(true);
		store.unmatched.add(totpCredentials);
		expect((await removeSecondFactor(store.db, 'anna')).removed).toBe(false);
	});

	test('names the account it cannot find or tell apart', async () => {
		await expect(resolveUser(store.db, ' ')).rejects.toThrow('A username, email or id is required');
		await expect(resolveUser(store.db, 'nobody')).rejects.toThrow('No user matching "nobody"');
		store.rows.set(users, [USER, { ...USER, id: 'other', email: 'a@example.com' }]);
		await expect(resolveUser(store.db, 'a@example.com')).rejects.toThrow('matches 2 users');
	});
});
