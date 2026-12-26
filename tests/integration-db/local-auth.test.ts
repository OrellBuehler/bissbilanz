import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations
} from './helpers';
import { createAuthenticator } from '../helpers/authenticator';
import {
	identities,
	localCredentials,
	oauthClients,
	oauthTokens,
	passkeys,
	recoveryCodes,
	sessions,
	totpCredentials,
	users
} from '$lib/server/schema';
import { totpCode, totpStep } from '$lib/server/local-auth/totp';

const DB_NAME = 'test_local_auth';
const ORIGIN = 'https://food.example.com';
const PASSWORD = 'three brown horses';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

const config = vi.hoisted(() => ({
	localAccounts: { enabled: true, signup: true },
	signup: { allowedEmails: null },
	session: { secret: 'test-secret-32-bytes-long-string!' },
	app: { url: 'https://food.example.com', secureCookies: true },
	google: { clientId: 'id', clientSecret: 'secret' },
	infomaniak: {},
	apple: {}
}));

let dbUrl: string;
let limited = false;

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	const db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', async () => {
		const schema = await vi.importActual<typeof import('$lib/server/schema')>('$lib/server/schema');
		return { getDB: () => db, ...schema };
	});
	vi.doMock('$lib/server/env', () => ({ config }));
	vi.doMock('$lib/server/rate-limit', async () => {
		const { RateLimitError } = await import('$lib/server/errors');
		return {
			rateLimit: () => {
				if (limited) throw new RateLimitError(30);
			}
		};
	});
	vi.doMock('$lib/server/client-ip', () => ({ getRequestIp: () => '203.0.113.9' }));
	await db.insert(oauthClients).values([
		{ clientId: 'bissbilanz-mobile', tokenEndpointAuthMethod: 'none' },
		{ clientId: 'claude', tokenEndpointAuthMethod: 'none' }
	]);
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

beforeEach(async () => {
	await getTestDB(dbUrl).delete(users);
	config.localAccounts = { enabled: true, signup: true };
	limited = false;
	vi.useRealTimers();
});

// ── A browser: keeps its cookies and calls the real route handlers ─────────────
const routes = {
	register: () => import('../../src/routes/api/auth/local/register/+server'),
	login: () => import('../../src/routes/api/auth/local/login/+server'),
	secondFactor: () => import('../../src/routes/api/auth/second-factor/+server'),
	passkeyOptions: () => import('../../src/routes/api/auth/passkey/options/+server'),
	passkeyLogin: () => import('../../src/routes/api/auth/passkey/login/+server'),
	security: () => import('../../src/routes/api/auth/security/+server'),
	confirm: () => import('../../src/routes/api/auth/security/confirm/+server'),
	confirmOptions: () => import('../../src/routes/api/auth/security/confirm/options/+server'),
	password: () => import('../../src/routes/api/auth/security/password/+server'),
	totp: () => import('../../src/routes/api/auth/security/totp/+server'),
	totpEnable: () => import('../../src/routes/api/auth/security/totp/enable/+server'),
	codes: () => import('../../src/routes/api/auth/security/recovery-codes/+server'),
	addPasskey: () => import('../../src/routes/api/auth/security/passkeys/+server'),
	addPasskeyOptions: () => import('../../src/routes/api/auth/security/passkeys/options/+server'),
	passkey: () => import('../../src/routes/api/auth/security/passkeys/[id]/+server'),
	identity: () => import('../../src/routes/api/auth/identities/[id]/+server'),
	mobileLogin: () => import('../../src/routes/api/auth/mobile/login/+server'),
	mobileToken: () => import('../../src/routes/api/auth/mobile/token/+server')
};

type Answer = { status: number; body: any };

function browser() {
	const jar = new Map<string, string>();
	const cookies = {
		get: (name: string) => jar.get(name),
		set: (name: string, value: string) => void jar.set(name, value),
		delete: (name: string) => void jar.delete(name)
	};
	const send = async (
		route: keyof typeof routes,
		method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
		body?: unknown,
		options: { params?: Record<string, string>; search?: string } = {}
	): Promise<Answer> => {
		const { getSessionWithUser } = await import('$lib/server/session');
		const token = jar.get('session');
		const signedIn = token ? await getSessionWithUser(token) : null;
		const url = new URL(`${ORIGIN}/${options.search ?? ''}`);
		const event = {
			url,
			cookies,
			params: options.params ?? {},
			locals: signedIn ? { user: signedIn.user, session: signedIn.session } : {},
			request: new Request(url, {
				method,
				headers: { 'accept-language': 'de', 'user-agent': 'Mozilla/5.0 (iPhone)' },
				body: body === undefined ? undefined : JSON.stringify(body)
			})
		};
		const handlers = (await routes[route]()) as Record<
			string,
			(event: unknown) => Promise<Response>
		>;
		const response = await handlers[method](event);
		return { status: response.status, body: await response.json() };
	};
	return {
		jar,
		send,
		post: (route: keyof typeof routes, body: unknown = {}) => send(route, 'POST', body)
	};
}

const signUp = async (username = 'Anna') => {
	const tab = browser();
	const answer = await tab.post('register', { username, password: PASSWORD });
	expect(answer).toEqual({ status: 201, body: { location: '/de/home', external: false } });
	const [user] = await getTestDB(dbUrl)
		.select({ id: users.id })
		.from(users)
		.innerJoin(identities, eq(identities.userId, users.id))
		.where(eq(identities.subject, username.toLowerCase()));
	return { tab, userId: user.id };
};

const codeAt = (secret: string, offset = 0) => totpCode(secret, totpStep(Date.now()) + offset);

const turnOnSecondFactor = async (tab: ReturnType<typeof browser>) => {
	const { body } = await tab.post('totp');
	const enabled = await tab.post('totpEnable', { code: codeAt(body.secret, -1) });
	expect(enabled.status).toBe(200);
	return { secret: body.secret as string, recovery: enabled.body.recoveryCodes as string[] };
};

/** The sudo window has passed: the next change asks who it is. */
const letConfirmationLapse = (userId: string) =>
	getTestDB(dbUrl)
		.update(sessions)
		.set({ confirmedAt: new Date(Date.now() - 16 * 60_000) })
		.where(eq(sessions.userId, userId));

const addPasskey = async (tab: ReturnType<typeof browser>) => {
	const phone = createAuthenticator({ origin: ORIGIN, rpId: 'food.example.com' });
	const { body: options } = await tab.post('addPasskeyOptions');
	const added = await tab.post('addPasskey', { passkey: phone.register(options) });
	expect(added.status).toBe(201);
	return { phone, passkey: added.body.passkey };
};

describe('local accounts', () => {
	it('registers, signs in in any casing, and stores no password', async () => {
		const { userId } = await signUp('Anna');
		const [stored] = await getTestDB(dbUrl)
			.select()
			.from(localCredentials)
			.where(eq(localCredentials.userId, userId));
		expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
		const [user] = await getTestDB(dbUrl).select().from(users).where(eq(users.id, userId));
		expect(user).toMatchObject({ name: 'Anna', email: null, isAdmin: false, locale: 'de' });

		const tab = browser();
		const answer = await tab.post('login', { username: 'ANNA ', password: PASSWORD });
		expect(answer).toEqual({ status: 200, body: { location: '/de/home', external: false } });
		expect(tab.jar.get('session')).toBeTruthy();
	});

	it('gives the same answer for an unknown name and a wrong password', async () => {
		await signUp('anna');
		const wrong = await browser().post('login', { username: 'anna', password: 'nope nope nope' });
		const unknown = await browser().post('login', { username: 'berta', password: PASSWORD });
		expect(wrong).toEqual({
			status: 401,
			body: { error: 'invalid_credentials', code: 'invalid_credentials' }
		});
		expect(unknown).toEqual(wrong);
	});

	it('keeps usernames unique, whatever their casing, also in a race', async () => {
		await signUp('anna');
		const again = await browser().post('register', { username: 'ANNA', password: PASSWORD });
		expect(again).toMatchObject({ status: 409, body: { code: 'username_taken' } });

		const both = await Promise.all(
			[1, 2].map(() => browser().post('register', { username: 'berta', password: PASSWORD }))
		);
		expect(both.map((answer) => answer.status).sort()).toEqual([201, 409]);
		expect(await getTestDB(dbUrl).select().from(users)).toHaveLength(2);
	});

	it('refuses weak passwords and odd usernames', async () => {
		const register = async (username: string, password: string) =>
			(await browser().post('register', { username, password })).body.code;
		expect(await register('anna', 'kurz')).toBe('password_too_short');
		expect(await register('anna', 'password123')).toBe('password_too_common');
		expect(await register('a b', PASSWORD)).toBe('username_invalid');
	});

	it('is closed when switched off, for sign-up, sign-in and passkeys of local accounts', async () => {
		const { tab } = await signUp('anna');
		const { phone } = await addPasskey(tab);
		config.localAccounts = { enabled: false, signup: false };

		const login = await browser().post('login', { username: 'anna', password: PASSWORD });
		const register = await browser().post('register', { username: 'berta', password: PASSWORD });
		expect([login.status, register.status]).toEqual([404, 404]);

		const other = browser();
		const { body: options } = await other.post('passkeyOptions');
		const passkey = await other.post('passkeyLogin', { passkey: phone.sign(options) });
		expect(passkey).toMatchObject({ status: 404, body: { code: 'not_available' } });
		expect(other.jar.has('session')).toBe(false);
	});

	it('can close sign-up alone', async () => {
		await signUp('anna');
		config.localAccounts = { enabled: true, signup: false };
		const register = await browser().post('register', { username: 'berta', password: PASSWORD });
		expect(register).toMatchObject({ status: 403, body: { code: 'signup_closed' } });
		const login = await browser().post('login', { username: 'anna', password: PASSWORD });
		expect(login.status).toBe(200);
	});

	it('answers a throttled client with Retry-After semantics', async () => {
		limited = true;
		const answer = await browser().post('login', { username: 'anna', password: PASSWORD });
		expect(answer).toMatchObject({ status: 429, body: { code: 'rate_limited' } });
	});

	it('a new password ends the other sessions and the apps, not this one or MCP', async () => {
		const { tab, userId } = await signUp('anna');
		const other = browser();
		await other.post('login', { username: 'anna', password: PASSWORD });
		const { createAccessToken } = await import('$lib/server/oauth');
		await createAccessToken(userId, 'bissbilanz-mobile');
		await createAccessToken(userId, 'claude');

		const changed = await tab.send('password', 'PUT', { password: 'four green cows' });
		expect(changed.status).toBe(200);

		expect((await tab.send('security', 'GET')).status).toBe(200);
		expect((await other.send('security', 'GET')).status).toBe(401);
		const left = await getTestDB(dbUrl)
			.select({ clientId: oauthTokens.clientId })
			.from(oauthTokens)
			.where(eq(oauthTokens.userId, userId));
		expect(left).toEqual([{ clientId: 'claude' }]);

		const old = await browser().post('login', { username: 'anna', password: PASSWORD });
		expect(old.status).toBe(401);
		const fresh = await browser().post('login', { username: 'anna', password: 'four green cows' });
		expect(fresh.status).toBe(200);
	});
});

describe('two-factor sign-in', () => {
	it('asks for the code after the password and opens no session before', async () => {
		const { tab } = await signUp('anna');
		const { secret } = await turnOnSecondFactor(tab);

		const next = browser();
		const first = await next.post('login', { username: 'anna', password: PASSWORD });
		expect(first).toEqual({ status: 200, body: { location: '/de/login/verify', external: false } });
		expect(next.jar.has('session')).toBe(false);

		const wrong = await next.post('secondFactor', { code: '000000' });
		expect(wrong).toMatchObject({ status: 401, body: { code: 'invalid_code' } });
		const right = await next.post('secondFactor', { code: codeAt(secret) });
		expect(right).toEqual({ status: 200, body: { location: '/de/home', external: false } });
		expect(next.jar.has('session')).toBe(true);
		expect(next.jar.has('signin_2fa')).toBe(false);
	});

	it('takes each code once', async () => {
		const { tab } = await signUp('anna');
		const { secret } = await turnOnSecondFactor(tab);
		const code = codeAt(secret);
		const use = async () => {
			const next = browser();
			await next.post('login', { username: 'anna', password: PASSWORD });
			return (await next.post('secondFactor', { code })).status;
		};
		expect(await Promise.all([use(), use()]).then((all) => all.sort())).toEqual([200, 401]);
		expect(await use()).toBe(401);
	});

	it('takes a recovery code once, however it is typed', async () => {
		const { tab } = await signUp('anna');
		const { recovery } = await turnOnSecondFactor(tab);
		expect(recovery).toHaveLength(10);
		expect(new Set(recovery).size).toBe(10);
		expect(recovery[0]).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
		const use = async (code: string) => {
			const next = browser();
			await next.post('login', { username: 'anna', password: PASSWORD });
			return (await next.post('secondFactor', { code })).status;
		};
		expect(await use(recovery[0].toLowerCase().replaceAll('-', ' '))).toBe(200);
		expect(await use(recovery[0])).toBe(401);
		expect((await tab.send('security', 'GET')).body.secondFactor).toEqual({
			enabled: true,
			recoveryCodesLeft: 9
		});
	});

	it('ends the attempt after five wrong codes, a right one included', async () => {
		const { tab } = await signUp('anna');
		const { secret } = await turnOnSecondFactor(tab);
		const next = browser();
		await next.post('login', { username: 'anna', password: PASSWORD });
		const answers = [];
		for (let i = 0; i < 5; i++) {
			answers.push((await next.post('secondFactor', { code: '000000' })).status);
		}
		expect(answers).toEqual([401, 401, 401, 401, 410]);
		expect((await next.post('secondFactor', { code: codeAt(secret) })).status).toBe(410);
		expect(next.jar.has('session')).toBe(false);
	});

	it('stays off until a code proved the app is set up', async () => {
		const { tab } = await signUp('anna');
		await tab.post('totp');
		const wrong = await tab.post('totpEnable', { code: '000000' });
		expect(wrong.status).toBe(401);
		const next = await browser().post('login', { username: 'anna', password: PASSWORD });
		expect(next.body.location).toBe('/de/home');
	});

	it('never shows or replaces the secret of a running second factor', async () => {
		const { tab, userId } = await signUp('anna');
		await turnOnSecondFactor(tab);
		expect((await tab.post('totp')).status).toBe(409);
		const [row] = await getTestDB(dbUrl)
			.select()
			.from(totpCredentials)
			.where(eq(totpCredentials.userId, userId));
		expect(row.confirmedAt).not.toBeNull();
	});

	it('stores neither the secret nor the recovery codes readably', async () => {
		const { tab } = await signUp('anna');
		const { secret, recovery } = await turnOnSecondFactor(tab);
		const db = getTestDB(dbUrl);
		const stored = JSON.stringify([
			await db.select().from(totpCredentials),
			await db.select().from(recoveryCodes)
		]);
		expect(stored).not.toContain(secret);
		expect(stored).not.toContain(recovery[0]);
		expect(stored).not.toContain(recovery[0].replaceAll('-', ''));
	});

	it('goes on with a recovery code after SESSION_SECRET changed', async () => {
		const { tab } = await signUp('anna');
		const { secret, recovery } = await turnOnSecondFactor(tab);
		const before = config.session.secret;
		config.session.secret = 'another-secret-32-bytes-long-str!';
		try {
			const next = browser();
			await next.post('login', { username: 'anna', password: PASSWORD });
			expect((await next.post('secondFactor', { code: codeAt(secret) })).status).toBe(401);
			expect((await next.post('secondFactor', { code: recovery[3] })).status).toBe(200);
		} finally {
			config.session.secret = before;
		}
	});

	it('also stands behind a provider sign-in', async () => {
		const { findOrCreateUserByIdentity } = await import('$lib/server/auth-account');
		const { completeSignIn } = await import('$lib/server/local-auth/sign-in');
		const user = await findOrCreateUserByIdentity('google', { sub: 'g-1' }, 'en');
		const tab = browser();
		const signIn = () =>
			completeSignIn({
				user,
				method: 'provider',
				destination: { kind: 'web' },
				cookies: {
					set: (name: string, value: string) => void tab.jar.set(name, value)
				} as never
			});
		expect(await signIn()).toEqual({ location: '/home', external: false });
		await turnOnSecondFactor(tab);
		tab.jar.clear();
		expect(await signIn()).toEqual({ location: '/login/verify', external: false });
		expect(tab.jar.has('session')).toBe(false);
	});
});

describe('passkeys', () => {
	it('sign in without a username or a second factor', async () => {
		const { tab } = await signUp('anna');
		await turnOnSecondFactor(tab);
		const { phone, passkey } = await addPasskey(tab);
		expect(passkey).toMatchObject({ name: 'iPhone', synced: true, lastUsedAt: null });

		const next = browser();
		const { body: options } = await next.post('passkeyOptions');
		expect(options).toMatchObject({ rpId: 'food.example.com', userVerification: 'required' });
		const answer = await next.post('passkeyLogin', { passkey: phone.sign(options) });
		expect(answer).toEqual({ status: 200, body: { location: '/de/home', external: false } });
		const status = await next.send('security', 'GET');
		expect(status.body.passkeys[0].lastUsedAt).not.toBeNull();
	});

	it('refuses a replay, another origin, a skipped fingerprint and an unknown key', async () => {
		const { tab } = await signUp('anna');
		const { phone } = await addPasskey(tab);
		const next = browser();
		const fresh = async () => (await next.post('passkeyOptions')).body;
		const signIn = async (passkey: unknown) => (await next.post('passkeyLogin', { passkey })).body;

		const signed = phone.sign(await fresh());
		expect(await signIn(signed)).toMatchObject({ location: '/de/home' });
		expect(await signIn(signed)).toMatchObject({ code: 'passkey_failed' });

		const phished = phone.sign(await fresh(), { origin: 'https://food.example.net' });
		expect(await signIn(phished)).toMatchObject({ code: 'passkey_failed' });
		const unverified = phone.sign(await fresh(), { userVerified: false });
		expect(await signIn(unverified)).toMatchObject({ code: 'passkey_failed' });
		const stranger = createAuthenticator({ origin: ORIGIN, rpId: 'food.example.com' });
		expect(await signIn(stranger.sign(await fresh()))).toMatchObject({ code: 'passkey_unknown' });
		const forged = phone.sign({ challenge: 'bWFkZS11cA' });
		expect(await signIn(forged)).toMatchObject({ code: 'passkey_failed' });
	});

	it('a challenge only counts for what it was made for', async () => {
		const { tab } = await signUp('anna');
		const { phone } = await addPasskey(tab);
		const { body: confirm } = await tab.post('confirmOptions');
		const asSignIn = await browser().post('passkeyLogin', { passkey: phone.sign(confirm) });
		expect(asSignIn.body.code).toBe('passkey_failed');
		const { body: signIn } = await browser().post('passkeyOptions');
		const asConfirm = await tab.post('confirm', { passkey: phone.sign(signIn) });
		expect(asConfirm.body.code).toBe('passkey_failed');
	});

	it('cannot be added to someone else, renamed or removed by someone else', async () => {
		const anna = await signUp('anna');
		const berta = await signUp('berta');
		const phone = createAuthenticator({ origin: ORIGIN, rpId: 'food.example.com' });
		const { body: options } = await anna.tab.post('addPasskeyOptions');
		const stolen = await berta.tab.post('addPasskey', { passkey: phone.register(options) });
		expect(stolen.body.code).toBe('passkey_failed');

		const { passkey } = await addPasskey(anna.tab);
		const params = { id: passkey.id };
		const rename = await berta.tab.send('passkey', 'PATCH', { name: 'mine' }, { params });
		expect(rename.status).toBe(404);
		await berta.tab.send('passkey', 'DELETE', undefined, { params });
		expect(await getTestDB(dbUrl).select().from(passkeys)).toHaveLength(1);

		const own = await anna.tab.send('passkey', 'PATCH', { name: ' Old phone ' }, { params });
		expect(own.body.passkey.name).toBe('Old phone');
		await anna.tab.send('passkey', 'DELETE', undefined, { params });
		expect(await getTestDB(dbUrl).select().from(passkeys)).toHaveLength(0);
	});
});

describe('confirming before a change', () => {
	it('is asked of an account with a password once the sign-in is older', async () => {
		const { tab, userId } = await signUp('anna');
		await letConfirmationLapse(userId);
		expect((await tab.send('security', 'GET')).body.confirmation).toEqual({
			required: true,
			methods: ['password']
		});
		const [own] = await getTestDB(dbUrl)
			.select({ id: identities.id })
			.from(identities)
			.where(eq(identities.userId, userId));
		const attempts = [
			await tab.send('password', 'PUT', { password: 'four green cows' }),
			await tab.post('totp'),
			await tab.send('totp', 'DELETE'),
			await tab.post('codes'),
			await tab.post('addPasskeyOptions'),
			await tab.post('addPasskey', {
				passkey: createAuthenticator({ origin: ORIGIN, rpId: 'x' }).register({
					challenge: 'eA',
					user: { id: 'eA' }
				})
			}),
			await tab.send('identity', 'DELETE', undefined, { params: { id: own.id } })
		];
		expect(attempts.map((answer) => answer.body.code)).toEqual(
			attempts.map(() => 'confirmation_required')
		);

		expect((await tab.post('confirm', { password: 'nope' })).status).toBe(401);
		expect((await tab.post('confirm', { password: PASSWORD })).status).toBe(200);
		expect((await tab.post('totp')).status).toBe(200);
	});

	it('wants the second factor, not the password, once there is one', async () => {
		const { tab, userId } = await signUp('anna');
		const { secret } = await turnOnSecondFactor(tab);
		await letConfirmationLapse(userId);
		expect((await tab.post('confirm', { password: PASSWORD })).status).toBe(401);
		expect((await tab.send('totp', 'DELETE')).body.code).toBe('confirmation_required');
		expect((await tab.post('confirm', { code: codeAt(secret) })).status).toBe(200);
		expect((await tab.send('totp', 'DELETE')).status).toBe(200);
		expect(await getTestDB(dbUrl).select().from(recoveryCodes)).toHaveLength(0);
	});

	it('accepts a passkey', async () => {
		const { tab, userId } = await signUp('anna');
		const { phone } = await addPasskey(tab);
		await letConfirmationLapse(userId);
		const { body: options } = await tab.post('confirmOptions');
		expect(options.allowCredentials.map((c: { id: string }) => c.id)).toEqual([phone.id]);
		expect((await tab.post('confirm', { passkey: phone.sign(options) })).status).toBe(200);
		expect((await tab.post('totp')).status).toBe(200);
	});

	it('is not asked of an account that only uses a provider', async () => {
		const { findOrCreateUserByIdentity } = await import('$lib/server/auth-account');
		const { createSession } = await import('$lib/server/session');
		const user = await findOrCreateUserByIdentity('google', { sub: 'g-1' }, 'en');
		const tab = browser();
		tab.jar.set('session', (await createSession(user.id)).token);
		await letConfirmationLapse(user.id);
		expect((await tab.send('security', 'GET')).body.confirmation).toEqual({
			required: false,
			methods: []
		});
		const added = await tab.send('password', 'PUT', { username: 'Gina', password: PASSWORD });
		expect(added.status).toBe(200);
		const signedIn = await browser().post('login', { username: 'gina', password: PASSWORD });
		expect(signedIn.status).toBe(200);
	});

	it('needs a web session: a bearer token gets 401', async () => {
		const { userId } = await signUp('anna');
		const { GET } = await routes.security();
		const [user] = await getTestDB(dbUrl).select().from(users).where(eq(users.id, userId));
		const response = await GET({ locals: { user, tokenScopes: ['account:manage'] } } as never);
		expect(response.status).toBe(401);
	});
});

describe('the password as one of several ways in', () => {
	const withGoogle = async () => {
		const account = await import('$lib/server/auth-account');
		const { tab, userId } = await signUp('anna');
		await account.linkIdentity(userId, 'google', { sub: 'g-1' });
		const rows = await getTestDB(dbUrl)
			.select()
			.from(identities)
			.where(eq(identities.userId, userId));
		const idOf = (provider: string) => rows.find((row) => row.provider === provider)!.id;
		return { ...account, tab, userId, idOf };
	};

	it('can be removed when a provider is left, and its hash goes with it', async () => {
		const { unlinkIdentity, userId, idOf } = await withGoogle();
		await unlinkIdentity(userId, idOf('local'));
		expect(await getTestDB(dbUrl).select().from(localCredentials)).toHaveLength(0);
		const login = await browser().post('login', { username: 'anna', password: PASSWORD });
		expect(login.status).toBe(401);
	});

	it('is no way in while local accounts are off, so the provider has to stay', async () => {
		const { unlinkIdentity, LastIdentityError, userId, idOf } = await withGoogle();
		config.localAccounts = { enabled: false, signup: false };
		await expect(unlinkIdentity(userId, idOf('google'))).rejects.toBeInstanceOf(LastIdentityError);
		await unlinkIdentity(userId, idOf('local'));
		const left = await getTestDB(dbUrl)
			.select()
			.from(identities)
			.where(and(eq(identities.userId, userId)));
		expect(left.map((row) => row.provider)).toEqual(['google']);
	});
});

describe('the command line of whoever runs the server', () => {
	it('creates accounts while sign-up is closed', async () => {
		config.localAccounts = { enabled: true, signup: false };
		const { createAccountFor } = await import('$lib/server/local-auth/recovery');
		const { password } = await createAccountFor(getTestDB(dbUrl), 'Gran');
		const answer = await browser().post('login', { username: 'gran', password });
		expect(answer.status).toBe(200);
	});

	it('replaces a forgotten password and signs the account out everywhere', async () => {
		const { resetPassword } = await import('$lib/server/local-auth/recovery');
		const { tab } = await signUp('anna');
		const { username, password } = await resetPassword(getTestDB(dbUrl), 'Anna');
		expect(username).toBe('anna');
		expect((await tab.send('security', 'GET')).status).toBe(401);
		const old = await browser().post('login', { username: 'anna', password: PASSWORD });
		expect(old.status).toBe(401);
		expect((await browser().post('login', { username: 'anna', password })).status).toBe(200);
	});

	it('refuses to reset an account that has no password', async () => {
		const { resetPassword } = await import('$lib/server/local-auth/recovery');
		const { findOrCreateUserByIdentity } = await import('$lib/server/auth-account');
		const user = await findOrCreateUserByIdentity('google', { sub: 'g-1' }, 'en');
		await expect(resetPassword(getTestDB(dbUrl), user.id)).rejects.toThrow('has no password');
	});

	it('takes two-factor sign-in off an account that lost its codes', async () => {
		const { removeSecondFactor } = await import('$lib/server/local-auth/recovery');
		const { tab } = await signUp('anna');
		await turnOnSecondFactor(tab);
		expect((await removeSecondFactor(getTestDB(dbUrl), 'anna')).removed).toBe(true);
		expect((await removeSecondFactor(getTestDB(dbUrl), 'anna')).removed).toBe(false);
		const answer = await browser().post('login', { username: 'anna', password: PASSWORD });
		expect(answer.body.location).toBe('/de/home');
	});
});

describe('signing in to the app on the server’s own page', () => {
	const openFromApp = async (search = `?provider=local&state=s1&code_challenge=${CHALLENGE}`) => {
		try {
			await browser().send('mobileLogin', 'GET', undefined, { search });
		} catch (err) {
			return err as { status: number; location?: string };
		}
		throw new Error('expected a redirect');
	};

	const redeem = async (location: string, verifier: string) => {
		const { POST } = await routes.mobileToken();
		const code = new URL(location).searchParams.get('code');
		return POST({
			request: new Request(ORIGIN, {
				method: 'POST',
				body: JSON.stringify({ code, code_verifier: verifier })
			})
		} as never);
	};

	it('ends in the app’s deep link with a code only that app can redeem', async () => {
		await signUp('anna');
		const { location } = await openFromApp();
		expect(location).toMatch(/^\/de\/login\?app=[\w-]{43}$/);
		const app = new URL(location!, ORIGIN).searchParams.get('app')!;

		const page = browser();
		const wrong = await page.post('login', { username: 'anna', password: 'nope', app });
		expect(wrong.status).toBe(401);
		const answer = await page.post('login', { username: 'anna', password: PASSWORD, app });
		expect(answer.body.external).toBe(true);
		expect(answer.body.location).toMatch(/^bissbilanz:\/\/oauth\/callback\?code=.+&state=s1$/);
		expect(page.jar.has('session')).toBe(false);

		await expect(redeem(answer.body.location, 'x'.repeat(43))).rejects.toMatchObject({
			status: 400
		});
		const again = await page.post('login', { username: 'anna', password: PASSWORD, app });
		const tokens = await redeem(again.body.location, VERIFIER);
		expect(await tokens.json()).toMatchObject({ token_type: 'Bearer' });
	});

	it('goes through the second factor on the way', async () => {
		const { tab } = await signUp('anna');
		const { secret } = await turnOnSecondFactor(tab);
		const app = new URL((await openFromApp()).location!, ORIGIN).searchParams.get('app')!;
		const page = browser();
		const first = await page.post('login', { username: 'anna', password: PASSWORD, app });
		expect(first.body).toEqual({ location: '/de/login/verify', external: false });
		const second = await page.post('secondFactor', { code: codeAt(secret) });
		expect(second.body.location).toMatch(/^bissbilanz:\/\//);
		expect(page.jar.has('session')).toBe(false);
		expect((await redeem(second.body.location, VERIFIER)).status).toBe(200);
	});

	it('creates an account from the app, and takes a passkey', async () => {
		const app = new URL((await openFromApp()).location!, ORIGIN).searchParams.get('app')!;
		const made = await browser().post('register', { username: 'cleo', password: PASSWORD, app });
		expect(made.body.location).toMatch(/^bissbilanz:\/\//);

		const { tab } = await signUp('anna');
		const { phone } = await addPasskey(tab);
		const { body: options } = await browser().post('passkeyOptions');
		const signedIn = await browser().post('passkeyLogin', { passkey: phone.sign(options), app });
		expect(signedIn.body.location).toMatch(/^bissbilanz:\/\//);
	});

	it('refuses an unknown page id and a flow without a challenge', async () => {
		await signUp('anna');
		const stale = await browser().post('login', {
			username: 'anna',
			password: PASSWORD,
			app: 'gone'
		});
		expect(stale).toMatchObject({ status: 410, body: { code: 'expired' } });
		expect((await openFromApp('?provider=local&state=s1')).status).toBe(400);
	});
});
