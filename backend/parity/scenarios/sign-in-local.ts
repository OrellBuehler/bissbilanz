import { totp } from '../lib/authenticator';
import { SIDES, type Side } from '../lib/config';
import {
	scenario,
	type RequestOptions,
	type Scenario,
	type Step,
	type User
} from '../lib/scenario';
import { cookies, page, perSide, SECRETS, username, JSON_TYPE } from '../lib/signin';

const PASSWORD = 'correct horse battery staple';

const post = (
	t: Scenario,
	path: string,
	body: unknown,
	options: RequestOptions & { cookie?: string } = {}
) => page(t, 'POST', path, { body, ...options });

const register = (t: Scenario, name: string, password = PASSWORD, options = {}) =>
	post(t, '/api/auth/local/register', { username: name, password }, { status: 201, ...options });

const login = (t: Scenario, name: string, password = PASSWORD, options = {}) =>
	post(t, '/api/auth/local/login', { username: name, password }, options);

/** What the account that registration made looks like in each database. */
const account = async (t: Scenario, name: string) => {
	const { ts, go } = await t.sql(
		`SELECT u.email, u.name, u.locale, i.provider, i.subject, split_part(c.password_hash, '$', 4) AS params,
		   (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id) AS sessions
		 FROM identities i JOIN users u ON u.id = i.user_id JOIN local_credentials c ON c.user_id = u.id
		 WHERE i.subject = $1`,
		[name.toLowerCase()]
	);
	t.same('the account', ts, go);
};

/** A request of the security settings, as the signed-in web user. */
const secure = (
	t: Scenario,
	user: User,
	method: string,
	path: string,
	options: RequestOptions = {}
) =>
	t.req(user, method, `/api/auth/security${path}`, { as: 'session', replace: SECRETS, ...options });

/** The secret each server drew, and the codes for it `steps` periods from now. */
/** Codes counted from one moment, taken early enough in a time step to stay in it. */
const codes = async (step: Step) => {
	const left = 30_000 - (Date.now() % 30_000);
	if (left < 10_000) await Bun.sleep(left);
	const now = Date.now();
	return (side: Side, steps: number) => totp(step[side].json.secret, steps, now);
};

scenario('providers and the signed-in user', async (t) => {
	await t.req(null, 'GET', '/api/auth/providers');
	await t.req(null, 'GET', '/api/auth/me');
	await t.req(null, 'GET', '/api/auth/me', { headers: { cookie: 'session=nothing' } });
	await t.req(null, 'GET', '/api/auth/me', { headers: { cookie: 'session=' } });
	await t.req(null, 'POST', '/api/auth/mobile/apple', { body: {}, status: 404 });
	const user = await t.user({ empty: true });
	await t.req(user, 'GET', '/api/auth/me', { as: 'session' });
	await t.req(user, 'GET', '/api/auth/me', { as: 'bearer' });
});

scenario(
	'registration refusals',
	async (t) => {
		const name = username(t);
		for (const [who, password] of [
			['ab', PASSWORD],
			['a b c', PASSWORD],
			['x'.repeat(65), PASSWORD],
			['.dot', PASSWORD],
			['ünicode', PASSWORD],
			[name, 'short'],
			[name, 'x'.repeat(257)],
			[name, 'password123'],
			[name, 'PASSWORD123'],
			[name, 'aaaaabbbbb'],
			[name, `${name}!!`],
			[name, ''],
			['', PASSWORD],
			[name, 'x'.repeat(1025)],
			[name, 'é'.repeat(9)],
			[name, 'ﬁﬁﬁﬁﬁ']
		]) {
			await register(t, who, password, {
				status: undefined,
				note: `${who} ${password.slice(0, 20)}`
			});
		}
		const path = '/api/auth/local/register';
		await post(t, path, { username: name });
		await post(t, path, { username: name, password: PASSWORD, app: '' });
		await post(t, path, { username: name, password: PASSWORD, app: 'nothing' });
		await post(t, path, [1]);
		await page(t, 'POST', path, { raw: 'nonsense', headers: JSON_TYPE });
		await page(t, 'POST', path, { raw: '' });
		await t.req(null, 'POST', path, { body: { username: name, password: PASSWORD } });
		await page(t, 'POST', path, {
			body: {},
			origin: 'https://evil.example',
			headers: { 'sec-fetch-site': 'cross-site' }
		});
	},
	{ refusals: true }
);

scenario(
	'register, sign in and sign out',
	async (t) => {
		const name = username(t, 'Mixed.');
		const created = await register(t, `  ${name} `, PASSWORD, {
			headers: { 'accept-language': 'fr;q=0.9, de-CH;q=0.8, en;q=0.5' }
		});
		await account(t, name);
		const session = cookies(t, created, 'session');
		const me = await t.req(null, 'GET', '/api/auth/me', { headers: { cookie: session } });
		await register(t, name.toUpperCase(), PASSWORD, { status: 409, note: 'taken' });
		await login(t, name, 'the wrong password', { status: 401 });
		await login(t, `${name}x`, PASSWORD, { status: 401, note: 'unknown' });
		await login(t, '!!', PASSWORD, { status: 401, note: 'no username at all' });
		const signed = await login(t, name.toUpperCase());
		await post(t, '/de/api/auth/local/login', { username: name, password: PASSWORD });
		await account(t, name);

		const cookie = cookies(t, signed, 'session');
		const out = (options: RequestOptions & { origin?: string; cookie?: string }) =>
			page(t, 'POST', '/api/auth/logout', options);
		await out({ cookie, origin: 'https://elsewhere.example', status: 500 });
		await t.req(null, 'POST', '/api/auth/logout', { headers: { cookie }, status: 403 });
		await t.req(null, 'POST', '/api/auth/logout', { status: 500, note: 'no origin, no cookie' });
		await out({ origin: 'https://elsewhere.example', status: 500 });
		await out({ cookie, status: 302 });
		await t.req(null, 'GET', '/api/auth/me', { headers: { cookie } });
		await out({ status: 302 });
		await out({ status: 429 });
		me.ref('user.id');
	},
	{ refusals: true }
);

scenario(
	'back to the assistant that needed the sign-in',
	async (t) => {
		const name = username(t);
		const back = '/api/oauth/authorize?response_type=code&client_id=c&state=a%20b';
		const send = (path: string, redirect: unknown, options: RequestOptions = {}, app?: string) =>
			post(
				t,
				`/api/auth/local/${path}`,
				{ username: name, password: PASSWORD, redirect, app },
				options
			);
		await send('register', back, { status: 201 });
		for (const redirect of [
			back,
			`${back}${'x'.repeat(8192 - back.length)}`,
			`${back}${'x'.repeat(8193 - back.length)}`,
			`https://evil.example${back}`,
			`//evil.example${back}`,
			`/de${back}`,
			`${back}\n`,
			`${back}ä`,
			'/api/oauth/authorize?',
			'/foods',
			''
		]) {
			await send('login', redirect, { status: 200, note: redirect.slice(0, 80) });
		}
		await send('login', 7, { status: 400 });
		await send('login', null, { status: 400 });
		await send('login', back, { status: 410 }, 'nothing');
	},
	{ refusals: true }
);

scenario(
	'passwords hashed by either server',
	async (t) => {
		const user = await t.user({ empty: true });
		const name = username(t);
		const hash = Bun.password.hashSync(PASSWORD.normalize('NFKC'), {
			algorithm: 'argon2id',
			memoryCost: 19456,
			timeCost: 3
		});
		await t.sql(
			`INSERT INTO identities (id, user_id, provider, subject, created_at) VALUES ($1, $2, 'local', $3, now())`,
			[t.id('identity'), user.id, name]
		);
		await t.sql(`INSERT INTO local_credentials (user_id, password_hash) VALUES ($1, $2)`, [
			user.id,
			hash
		]);
		await login(t, name);
		await login(t, name, `${PASSWORD} `, { status: 401 });

		// Each server signs in with the hash the other one wrote.
		const other = `${name}-2`;
		const password = 'Ünïcode ﬁne passphrase';
		await register(t, other, password);
		const read = (side: Side) =>
			t.db.sql[side].unsafe(
				`SELECT c.user_id, c.password_hash FROM local_credentials c JOIN identities i ON i.user_id = c.user_id WHERE i.subject = $1`,
				[other]
			);
		const [[ts], [go]] = await Promise.all(SIDES.map(read));
		for (const [side, row, hashed] of [
			['ts', ts, go],
			['go', go, ts]
		] as const) {
			await t.db.sql[side].unsafe(
				`UPDATE local_credentials SET password_hash = $2 WHERE user_id = $1`,
				[row.user_id, hashed.password_hash]
			);
		}
		await login(t, other, password);
		await login(t, other, password.normalize('NFKC'));
		await login(t, other, password.normalize('NFD'));
	},
	{ refusals: true }
);

scenario(
	'two-factor sign-in',
	async (t) => {
		const name = username(t);
		const created = await register(t, name);
		const owner = cookies(t, created, 'session');
		const security = (method: string, path: string, options: RequestOptions = {}) =>
			page(t, method, `/api/auth/security${path}`, { cookie: owner, ...options });

		await security('GET', '');
		await security('POST', '/recovery-codes', { status: 409, note: 'not enabled' });
		await security('DELETE', '/totp', { status: 200, note: 'nothing to disable' });
		await security('POST', '/totp/enable', { body: { code: '123456' }, status: 401 });
		const setup = await security('POST', '/totp');
		const code = await codes(setup);
		await security('GET', '');
		await security('POST', '/totp/enable', { body: { code: '12' }, status: 400 });
		await security('POST', '/totp/enable', { body: { code: 'abcdef' }, status: 401 });
		await security('POST', '/totp/enable', {
			raw: perSide((s) => ({ code: code(s, -5) })),
			headers: JSON_TYPE,
			status: 401
		});
		const enabled = await security('POST', '/totp/enable', {
			raw: perSide((s) => ({ code: ` ${code(s, -1).slice(0, 3)} ${code(s, -1).slice(3)} ` })),
			headers: JSON_TYPE
		});
		await security('POST', '/totp', { status: 409, note: 'already on' });
		await security('GET', '');

		const second = (body: unknown, cookie?: string, options: RequestOptions = {}) =>
			post(t, '/api/auth/second-factor', body, { cookie, ...options });
		const fresh = async (redirect?: string) =>
			cookies(
				t,
				await post(t, '/api/auth/local/login', { username: name, password: PASSWORD, redirect }),
				'signin_2fa'
			);
		const withCode = (cookie: string, steps: number, options: RequestOptions = {}) =>
			page(t, 'POST', '/api/auth/second-factor', {
				cookie,
				raw: perSide((s) => ({ code: code(s, steps) })),
				headers: JSON_TYPE,
				...options
			});
		const recovery = (index: number, change: (c: string) => string = (c) => c) =>
			perSide((s) => ({ code: change(enabled[s].json.recoveryCodes[index]) }));

		await second({ code: '123456' });
		await second({ code: '123456' }, 'signin_2fa=nothing');
		await second({});

		let cookie = await fresh();
		await withCode(cookie, -1, { status: 401, note: 'the step that enabled it' });
		await withCode(cookie, 0);
		await withCode(cookie, 1, { status: 410, note: 'the ticket is spent' });
		cookie = await fresh('/api/oauth/authorize?client_id=c&state=a%20b');
		await withCode(cookie, 0, { status: 401, note: 'replay' });
		await withCode(cookie, 1);

		cookie = await fresh();
		await page(t, 'POST', '/api/auth/second-factor', {
			cookie,
			raw: recovery(0, (c) => c.toLowerCase().replaceAll('-', ' ')),
			headers: JSON_TYPE
		});
		cookie = await fresh();
		for (const raw of [
			recovery(0),
			recovery(0),
			recovery(0),
			recovery(0),
			recovery(0),
			recovery(1)
		]) {
			await page(t, 'POST', '/api/auth/second-factor', {
				cookie,
				raw,
				headers: JSON_TYPE,
				status: undefined
			});
		}
		await security('GET', '');

		// With two factors on, only the code or a passkey confirms.
		await t.sql(
			`UPDATE sessions SET confirmed_at = NULL WHERE user_id IN (SELECT user_id FROM identities WHERE subject = $1)`,
			[name]
		);
		await security('GET', '');
		await security('POST', '/recovery-codes', { status: 403 });
		await security('POST', '/confirm', { body: { password: PASSWORD }, status: 401 });
		await security('POST', '/confirm', { body: { code: '000000' }, status: 401 });
		await security('POST', '/confirm', { raw: recovery(2), headers: JSON_TYPE });
		const renewed = await security('POST', '/recovery-codes');
		await security('POST', '/confirm', { raw: recovery(3), headers: JSON_TYPE, status: 401 });
		await security('GET', '');
		await security('DELETE', '/totp');
		await security('GET', '');
		await login(t, name);
		renewed.ref('recoveryCodes');
	},
	{ refusals: true }
);

scenario(
	'authenticator secrets of either server',
	async (t) => {
		const user = await t.user({ empty: true });
		const setup = await secure(t, user, 'POST', '/totp');
		const enabled = await secure(t, user, 'POST', '/totp/enable', {
			raw: perSide((s) => ({ code: totp(setup[s].json.secret, -1) })),
			headers: JSON_TYPE
		});
		const read = (side: Side) =>
			t.db.sql[side].unsafe(`SELECT secret FROM totp_credentials WHERE user_id = $1`, [user.id]);
		const [[ts], [go]] = await Promise.all(SIDES.map(read));
		await t.db.sql.ts.unsafe(`UPDATE totp_credentials SET secret = $2 WHERE user_id = $1`, [
			user.id,
			go.secret
		]);
		await t.db.sql.go.unsafe(`UPDATE totp_credentials SET secret = $2 WHERE user_id = $1`, [
			user.id,
			ts.secret
		]);
		await t.sql(`UPDATE sessions SET confirmed_at = NULL WHERE user_id = $1`, [user.id]);
		const other = (s: Side) => (s === 'ts' ? 'go' : 'ts');
		await secure(t, user, 'POST', '/confirm', {
			raw: perSide((s) => ({ code: totp(setup[other(s)].json.secret) })),
			headers: JSON_TYPE
		});
		await t.sql(`UPDATE totp_credentials SET secret = 'v1.broken' WHERE user_id = $1`, [user.id]);
		await t.sql(`UPDATE sessions SET confirmed_at = NULL WHERE user_id = $1`, [user.id]);
		await secure(t, user, 'POST', '/confirm', { body: { code: '123456' }, status: 401 });
		await secure(t, user, 'POST', '/confirm', {
			raw: perSide((s) => ({ code: enabled[s].json.recoveryCodes[0] })),
			headers: JSON_TYPE
		});
	},
	{ refusals: true }
);

scenario(
	'passwords in the security settings',
	async (t) => {
		const user = await t.user({ empty: true });
		const name = username(t);
		const put = (body: unknown, options: RequestOptions = {}) =>
			secure(t, user, 'PUT', '/password', { body, ...options });
		await put({ password: PASSWORD }, { status: 400, note: 'no username' });
		await put({ password: 'short', username: name }, { status: 400 });
		await put({ password: PASSWORD, username: '!' }, { status: 400 });
		await put({ password: PASSWORD, username: name });
		await secure(t, user, 'GET', '');
		const elsewhere = await login(t, name);
		await t.addToken(user.id, `apps-${user.id}`, ['mcp:access']);
		await put({ password: `${PASSWORD} 2`, username: 'ignored' });
		await t.req(null, 'GET', '/api/auth/me', {
			headers: { cookie: cookies(t, elsewhere, 'session') }
		});
		await secure(t, user, 'GET', '');
		await login(t, name, PASSWORD, { status: 401 });
		await login(t, name, `${PASSWORD} 2`);
		await put({}, { status: 400 });

		await t.sql(`UPDATE sessions SET confirmed_at = '2026-01-01T00:00:00Z' WHERE user_id = $1`, [
			user.id
		]);
		await put({ password: PASSWORD }, { status: 403 });
		await secure(t, user, 'POST', '/totp', { status: 403 });
		await secure(t, user, 'POST', '/passkeys/options', { status: 403 });
		await secure(t, user, 'POST', '/confirm', { body: { code: '123456' }, status: 401 });
		await secure(t, user, 'POST', '/confirm', { body: { password: 'nope' }, status: 401 });
		await secure(t, user, 'POST', '/confirm', { body: {}, status: 400 });
		await secure(t, user, 'POST', '/confirm', { body: { password: `${PASSWORD} 2` } });
		await put({ password: PASSWORD });

		for (const as of ['bearer', 'none'] as const) {
			await secure(t, user, 'GET', '', { as });
			await secure(t, user, 'PUT', '/password', { as, body: { password: PASSWORD } });
			await secure(t, user, 'POST', '/confirm', { as, body: { password: PASSWORD } });
		}
		// The limit on confirming counts every attempt.
		for (let i = 0; i < 7; i++) {
			await secure(t, user, 'POST', '/confirm', { body: { password: 'nope' }, status: undefined });
		}
	},
	{ refusals: true }
);

scenario(
	'sign-in rate limits',
	async (t) => {
		const name = username(t);
		for (let i = 0; i < 22; i++) {
			await login(t, `${name}${i}`, 'x', { status: undefined });
		}
		for (let i = 0; i < 32; i++) {
			await login(t, name, 'x', {
				status: undefined,
				headers: { 'x-forwarded-for': `203.0.113.${i}` }
			});
		}
		for (let i = 0; i < 22; i++) {
			await post(t, '/api/auth/second-factor', { code: '123456' }, { status: undefined });
		}
		for (let i = 0; i < 22; i++) {
			await post(t, '/api/auth/local/register', { username: 'x' }, { status: undefined });
		}
	},
	{ refusals: true }
);

scenario(
	'sessions from before their tokens were hashed',
	async (t) => {
		const user = await t.user({ empty: true });
		const old = t.id('legacy');
		const insert = (id: string, expires: string) =>
			t.sql(`INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)`, [
				id,
				user.id,
				expires
			]);
		const rows = async (name: string) => {
			const { ts, go } = await t.sql(
				`SELECT token_hash, id = $2 AS unmoved FROM sessions WHERE user_id = $1 ORDER BY 1, 2`,
				[user.id, old]
			);
			t.same(name, ts, go);
		};
		const me = (session: string) =>
			t.req(null, 'GET', '/api/auth/me', { headers: { cookie: `session=${session}` } });
		await insert(old, '2099-01-01T00:00:00Z');
		await me(old);
		await rows('moved to a hash');
		await me(old);
		await insert(t.id('expired'), '2026-01-01T00:00:00Z');
		await me(t.id('expired'));
		await insert(t.id('left'), '2099-01-01T00:00:00Z');
		await page(t, 'POST', '/api/auth/logout', {
			cookie: `session=${t.id('left')}`,
			status: undefined
		});
		await rows('signed out');
	},
	{ refusals: true }
);

scenario(
	'no new username where local sign-up is closed',
	async (t) => {
		await register(t, username(t), PASSWORD, { status: 403 });
		await t.req(null, 'GET', '/api/auth/providers');
		const user = await t.user({ empty: true });
		await secure(t, user, 'PUT', '/password', {
			body: { username: username(t), password: PASSWORD }
		});
		await login(t, username(t));
	},
	{ profile: { name: 'no-local-signup', env: { LOCAL_SIGNUP_ENABLED: 'false' } }, refusals: true }
);

scenario(
	'no password where local accounts are off',
	async (t) => {
		const user = await t.user({ empty: true });
		await secure(t, user, 'PUT', '/password', {
			body: { username: username(t), password: PASSWORD },
			status: 404
		});
		await secure(t, user, 'GET', '');
		// Nothing to confirm with: an old session may still change the sign-in.
		await t.sql(`UPDATE sessions SET confirmed_at = NULL WHERE user_id = $1`, [user.id]);
		const setup = await secure(t, user, 'POST', '/totp');
		const enable = (steps: number, status: number) =>
			secure(t, user, 'POST', '/totp/enable', {
				raw: perSide((s) => ({ code: totp(setup[s].json.secret, steps) })),
				headers: JSON_TYPE,
				status
			});
		await enable(-1, 200);
		await enable(0, 403);
		await t.sql(`UPDATE sessions SET confirmed_at = now() WHERE user_id = $1`, [user.id]);
		await enable(0, 409);
	},
	{
		profile: {
			name: 'no-local-accounts',
			env: {
				LOCAL_ACCOUNTS_ENABLED: 'false',
				GOOGLE_CLIENT_ID: 'parity-google',
				GOOGLE_CLIENT_SECRET: 'google-secret'
			}
		},
		refusals: true
	}
);
