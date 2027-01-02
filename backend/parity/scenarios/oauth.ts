import { createHash } from 'node:crypto';
import type { Side } from '../lib/config';
import {
	scenario,
	type RequestOptions,
	type Scenario,
	type Step,
	type User
} from '../lib/scenario';

const VERIFIER = 'parity-verifier-0123456789-abcdefghijklmnopqrstuvwxyz';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const REDIRECT = 'https://client.example/callback';
const TOKENS = ['access_token', 'refresh_token'];
const CODE: [RegExp, string][] = [[/code=[\w-]{43}/g, 'code=<code>']];
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

const addClient = async (
	t: Scenario,
	name: string,
	uris: string[],
	options: { secret?: string; method?: string } = {}
) => {
	const clientId = `parity-client-${t.id(name)}`;
	await t.sql(
		`INSERT INTO oauth_clients (id, client_id, client_secret_hash, client_name, allowed_redirect_uris, token_endpoint_auth_method, created_at)
		 VALUES ($1, $2, $3, $4, $5, $6, '2026-02-01T08:00:00Z')`,
		[
			t.id(`row-${name}`),
			clientId,
			options.secret
				? Bun.password.hashSync(options.secret, { algorithm: 'bcrypt', cost: 4 })
				: null,
			`Parity ${name}`,
			uris,
			options.method ?? 'none'
		]
	);
	return clientId;
};

const approve = (t: Scenario, user: User, clientId: string) =>
	t.sql(`INSERT INTO oauth_authorizations (id, user_id, client_id) VALUES ($1, $2, $3)`, [
		t.id(`approval-${user.id}-${clientId}`),
		user.id,
		clientId
	]);

const authorizeQuery = (clientId: string, extra: Record<string, string | undefined> = {}) => ({
	response_type: 'code',
	client_id: clientId,
	redirect_uri: REDIRECT,
	state: 'st ate&=1',
	code_challenge: CHALLENGE,
	code_challenge_method: 'S256',
	...extra
});

const authorize = (
	t: Scenario,
	user: User | null,
	query: Record<string, string | undefined>,
	options: RequestOptions = {}
) =>
	t.req(user, 'GET', '/api/oauth/authorize', {
		query,
		as: 'session',
		replace: CODE,
		status: 302,
		...options
	});

/** The code each server put into its redirect. */
const codeOf = (t: Scenario, step: Step) => {
	const of = (side: Side) =>
		new URL(step[side].headers.get('location')!).searchParams.get('code') ?? '';
	return t.refOf({ ts: of('ts'), go: of('go') });
};

const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();

const tokenRequest = (fields: Record<string, string>, options: RequestOptions = {}) => ({
	raw: form(fields).replace(/%7B%7Bref%3A(\d+)%7D%7D/g, '{{ref:$1}}'),
	headers: FORM,
	mask: TOKENS,
	...options
});

const token = (t: Scenario, fields: Record<string, string>, options: RequestOptions = {}) =>
	t.req(null, 'POST', '/api/oauth/token', tokenRequest(fields, options));

const exchange = async (t: Scenario, user: User, clientId: string, secret?: string) => {
	const redirected = await authorize(t, user, authorizeQuery(clientId));
	return token(t, {
		grant_type: 'authorization_code',
		client_id: clientId,
		redirect_uri: REDIRECT,
		code: codeOf(t, redirected),
		code_verifier: VERIFIER,
		...(secret ? { client_secret: secret } : {})
	});
};

const refresh = (
	t: Scenario,
	clientId: string,
	refreshToken: string,
	options: RequestOptions = {}
) =>
	token(
		t,
		{ grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken },
		options
	);

scenario('discovery documents', async (t) => {
	for (const path of [
		'/.well-known/oauth-authorization-server',
		'/.well-known/openid-configuration',
		'/.well-known/oauth-protected-resource',
		'/.well-known/oauth-protected-resource/api/mcp'
	]) {
		await t.req(null, 'GET', path);
		await t.req(null, 'HEAD', path);
		await t.req(null, 'OPTIONS', path);
		await t.req(null, 'POST', path, { status: 405 });
		await t.req(null, 'GET', `/de${path}`);
	}
});

scenario(
	'authorize refusals',
	async (t) => {
		const user = await t.user({ empty: true });
		const clientId = await addClient(t, 'refusals', [REDIRECT]);
		const bad: Record<string, string | undefined>[] = [
			{ client_id: undefined },
			{ redirect_uri: '' },
			{ state: undefined },
			{ code_challenge: undefined },
			{ code_challenge_method: '' },
			{ response_type: undefined },
			{ response_type: 'token <&>' },
			{ code_challenge_method: 'plain' },
			{ code_challenge: 'short' },
			{ redirect_uri: 'http://client.example/callback' },
			{ redirect_uri: 'javascript:alert(1)' },
			{ redirect_uri: 'not a url' },
			{ redirect_uri: 'https://client.example/other' },
			{ client_id: 'nobody-ünknown' },
			{ client_id: 'https://localhost/client.json' },
			{ client_id: 'https://10.0.0.1/client.json' },
			{ client_id: 'https://client.example/' }
		];
		for (const extra of bad) await authorize(t, user, authorizeQuery(clientId, extra));
		await authorize(t, null, authorizeQuery(clientId));
		await authorize(t, user, authorizeQuery(clientId), {
			as: 'none',
			headers: { cookie: 'session=nothing' }
		});
		await authorize(t, user, authorizeQuery(clientId), {
			as: 'none',
			headers: { cookie: 'other_session=nothing' }
		});
		await authorize(t, user, authorizeQuery(clientId), { as: 'bearer' });
		await t.req(null, 'GET', '/de/api/oauth/authorize', { query: authorizeQuery(clientId) });
		await t.req(null, 'GET', '/authorize?client_id=a%20b&x=%E2%9C%93', { status: 302 });
		await t.req(null, 'GET', '/authorize', { status: 302 });
	},
	{ refusals: true }
);

scenario('consent, code and token exchange', async (t) => {
	const user = await t.user({ empty: true });
	const clientId = await addClient(t, 'flow', [
		REDIRECT,
		'http://127.0.0.1/cb',
		'com.example.app://done',
		'https://client.example/q?keep=1%202&code=old'
	]);
	await authorize(t, user, authorizeQuery(clientId));
	await approve(t, user, clientId);
	for (const redirect_uri of [
		`${REDIRECT}/`,
		'http://127.0.0.1:5173/cb',
		'com.example.app://done',
		'https://client.example/q?keep=1%202&code=old'
	]) {
		await authorize(t, user, authorizeQuery(clientId, { redirect_uri }));
	}
	await authorize(t, user, authorizeQuery(clientId, { redirect_uri: 'http://localhost:1/cb' }));

	const redirected = await authorize(t, user, authorizeQuery(clientId));
	const code = codeOf(t, redirected);
	const fields = {
		grant_type: 'authorization_code',
		client_id: clientId,
		redirect_uri: REDIRECT,
		code,
		code_verifier: VERIFIER
	};
	await token(t, { ...fields, redirect_uri: `${REDIRECT}/` }, { status: 400 });
	await token(t, { ...fields, client_id: 'nobody' }, { status: 401 });
	const issued = await token(t, fields);
	await token(t, fields, { status: 400, note: 'used code' });

	const second = await authorize(t, user, authorizeQuery(clientId));
	const spent = { ...fields, code: codeOf(t, second) };
	await token(t, { ...spent, code_verifier: 'w'.repeat(43) }, { status: 400, note: 'wrong' });
	await token(t, spent, { status: 400, note: 'the wrong verifier spent the code' });

	const third = await authorize(t, user, authorizeQuery(clientId));
	await t.sql(
		`UPDATE oauth_authorization_codes SET expires_at = '2026-01-01T00:00:00Z' WHERE used_at IS NULL AND user_id = $1`,
		[user.id]
	);
	await token(t, { ...fields, code: codeOf(t, third) }, { status: 400, note: 'expired' });

	const access = issued.ref('access_token');
	await t.req(null, 'GET', '/api/weight', { headers: { authorization: `Bearer ${access}` } });
});

const consentQuery = (clientId: string, extra: Record<string, string | undefined> = {}) => {
	const { response_type: _, ...query } = authorizeQuery(clientId, extra);
	return query;
};

scenario('the answer on the consent page', async (t) => {
	const user = await t.user({ empty: true });
	const clientId = await addClient(t, 'page', [REDIRECT, 'http://localhost/cb']);
	const show = (query: Record<string, string | undefined>, options: RequestOptions = {}) =>
		t.req(user, 'GET', '/api/auth/consent', { query, as: 'session', ...options });
	const answer = (body: Record<string, unknown>, options: RequestOptions = {}) =>
		t.req(user, 'POST', '/api/auth/consent', { body, as: 'session', replace: CODE, ...options });
	await show(consentQuery(clientId));
	await show(consentQuery(clientId, { redirect_uri: 'http://localhost:9/cb' }));
	await t.req(user, 'GET', '/oauth/consent', { query: consentQuery(clientId), as: 'session' });
	await answer({ ...consentQuery(clientId), approve: false });

	for (let i = 0; i < 2; i++) {
		const approved = await answer({ ...consentQuery(clientId), approve: true });
		const located = (side: Side) =>
			new URL(approved[side].json.location).searchParams.get('code') ?? '';
		await token(t, {
			grant_type: 'authorization_code',
			client_id: clientId,
			redirect_uri: REDIRECT,
			code: t.refOf({ ts: located('ts'), go: located('go') }),
			code_verifier: VERIFIER
		});
	}
});

scenario(
	'consent requests that are refused',
	async (t) => {
		const user = await t.user({ empty: true });
		const clientId = await addClient(t, 'refused', [REDIRECT]);
		for (const extra of [
			{ client_id: undefined },
			{ state: '' },
			{ client_id: 'nobody-ünknown' },
			{ client_id: 'https://10.0.0.1/client.json' },
			{ redirect_uri: 'https://client.example/other' },
			{ redirect_uri: 'not a url' },
			{ code_challenge_method: 'plain' },
			{ code_challenge: 'short' }
		] as Record<string, string | undefined>[]) {
			const query = consentQuery(clientId, extra);
			await t.req(user, 'GET', '/api/auth/consent', { query, as: 'session' });
			for (const approve of [true, false]) {
				const body = { ...query, approve };
				await t.req(user, 'POST', '/api/auth/consent', { body, as: 'session' });
			}
		}
		const query = consentQuery(clientId);
		for (const body of [{}, query, { ...query, approve: 'yes' }, [], null]) {
			await t.req(user, 'POST', '/api/auth/consent', { body, as: 'session' });
		}
		await t.req(user, 'POST', '/api/auth/consent', { raw: '{', as: 'session' });
		for (const as of ['bearer', 'none'] as const) {
			await t.req(user, 'GET', '/api/auth/consent', { query, as });
			await t.req(user, 'POST', '/api/auth/consent', { body: { ...query, approve: true }, as });
		}
		await t.req(user, 'POST', '/api/auth/consent', {
			body: { ...query, approve: true },
			as: 'session',
			headers: { 'sec-fetch-site': 'cross-site' }
		});
	},
	{ refusals: true }
);

scenario(
	'token refusals',
	async (t) => {
		const user = await t.user({ empty: true });
		const secretClient = await addClient(t, 'secret', [REDIRECT], {
			secret: 's3cret',
			method: 'client_secret_post'
		});
		const fields = {
			grant_type: 'authorization_code',
			client_id: secretClient,
			redirect_uri: REDIRECT,
			code: 'x',
			code_verifier: VERIFIER
		};
		await token(t, {});
		await token(t, { grant_type: '' });
		await token(t, { grant_type: 'password' });
		await token(t, { grant_type: 'refresh_token' });
		await token(t, {
			grant_type: 'refresh_token',
			client_id: 'a',
			refresh_token: 'x'.repeat(2049)
		});
		await token(t, { grant_type: 'authorization_code' });
		await token(t, { ...fields, code: 'x'.repeat(2049) });
		await token(t, { ...fields, code_verifier: 'short' });
		await token(t, fields, { note: 'no secret for a confidential client' });
		await token(t, { ...fields, client_secret: 'wrong' });
		await token(t, { ...fields, client_secret: 's3cret' });
		await refresh(t, secretClient, 'nothing');
		await token(t, {
			grant_type: 'refresh_token',
			client_id: secretClient,
			client_secret: 's3cret',
			refresh_token: 'nothing'
		});
		await token(t, { grant_type: 'refresh_token', client_id: 'nobody', refresh_token: 'n' });

		await approve(t, user, secretClient);
		const issued = await exchange(t, user, secretClient, 's3cret');
		await token(t, {
			grant_type: 'refresh_token',
			client_id: secretClient,
			client_secret: 's3cret',
			refresh_token: issued.ref('refresh_token')
		});

		const file = new FormData();
		file.set('grant_type', new Blob(['refresh_token']), 'g.txt');
		await t.req(null, 'POST', '/api/oauth/token', { raw: file });
		for (const [raw, type] of [
			['{"grant_type":"refresh_token"}', 'application/json'],
			['grant_type=refresh_token', 'text/plain'],
			['broken', 'multipart/form-data; boundary=x']
		]) {
			await t.req(null, 'POST', '/api/oauth/token', {
				raw,
				headers: { 'content-type': type, accept: 'application/json' },
				status: 500
			});
		}
	},
	{ refusals: true }
);

/** Moves the rotations back in time, past the grace in which a replay is a retry. */
const age = (t: Scenario, user: User) =>
	t.sql(
		`UPDATE oauth_tokens SET refresh_token_consumed_at = refresh_token_consumed_at - interval '2 minutes' WHERE user_id = $1`,
		[user.id]
	);

scenario('refresh rotation and reuse', async (t) => {
	const user = await t.user({ empty: true });
	const clientId = await addClient(t, 'rotate', [REDIRECT]);
	await approve(t, user, clientId);

	const first = await exchange(t, user, clientId);
	const r1 = first.ref('refresh_token');
	const second = await refresh(t, clientId, r1);
	await refresh(t, clientId, r1, { note: 'retry within the grace' });
	await age(t, user);
	const again = await refresh(t, clientId, r1, { note: 'late, but nothing since was used' });
	await refresh(t, clientId, second.ref('refresh_token'), {
		status: 400,
		note: 'a retired replacement revokes the family'
	});
	await refresh(t, clientId, again.ref('refresh_token'), { status: 400 });

	const one = await exchange(t, user, clientId);
	const two = await refresh(t, clientId, one.ref('refresh_token'));
	await t.req(null, 'GET', '/api/weight', {
		headers: { authorization: `Bearer ${two.ref('access_token')}` }
	});
	await age(t, user);
	await refresh(t, clientId, one.ref('refresh_token'), {
		status: 400,
		note: 'the replacement was used'
	});

	const a = await exchange(t, user, clientId);
	const b = await refresh(t, clientId, a.ref('refresh_token'));
	await refresh(t, clientId, b.ref('refresh_token'));
	await age(t, user);
	await refresh(t, clientId, a.ref('refresh_token'), {
		status: 400,
		note: 'the chain rotated on'
	});
});

scenario('refresh of old and capped families', async (t) => {
	const user = await t.user({ empty: true });
	const clientId = await addClient(t, 'old', [REDIRECT]);
	// Whole hours, so that no time a server writes can be taken for one of these.
	const hour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
	const moment = (days: number) => new Date(hour + days * 86_400_000).toISOString();
	const insert = (name: string, extra: { scopes?: string; created?: number; capped?: number }) =>
		t.sql(
			`INSERT INTO oauth_tokens (id, client_id, user_id, access_token_hash, refresh_token_hash, expires_at,
			   refresh_token_expires_at, scopes, created_at, family_expires_at)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
			[
				t.id(name),
				clientId,
				user.id,
				createHash('sha256')
					.update(t.id(`${name}-a`))
					.digest('hex'),
				createHash('sha256').update(`${name}`).digest('hex'),
				moment(0),
				moment(1),
				extra.scopes ?? '{mcp:access}',
				moment(-(extra.created ?? 1)),
				extra.capped === undefined ? null : moment(extra.capped)
			]
		);
	await insert('legacy', {});
	await insert('legacy-old', { created: 91 });
	await insert('legacy-app', { created: 91, scopes: '{mcp:access,account:manage}' });
	await insert('capped', { capped: 2 });
	await insert('over', { capped: -0.001 });
	await refresh(t, clientId, 'legacy');
	await refresh(t, clientId, 'legacy-old', { status: 400 });
	await refresh(t, clientId, 'legacy-app');
	await refresh(t, clientId, 'capped');
	await refresh(t, clientId, 'over', { status: 400 });
});

scenario('tokens are stored alike', async (t) => {
	const user = await t.user({ empty: true });
	const clientId = await addClient(t, 'stored', [REDIRECT]);
	await approve(t, user, clientId);
	const issued = await exchange(t, user, clientId);
	const { ts, go } = await t.sql(
		`SELECT access_token_hash, refresh_token_hash, scopes FROM oauth_tokens WHERE client_id = $1`,
		[clientId]
	);
	const hash = (value: string) => createHash('sha256').update(value).digest('hex');
	for (const [side, rows] of [
		['ts', ts],
		['go', go]
	] as const) {
		const row = (rows as Record<string, unknown>[])[0];
		const { access_token, refresh_token } = issued[side].json;
		t.same(`${side} access hash`, row.access_token_hash === hash(access_token), true);
		t.same(`${side} refresh hash`, row.refresh_token_hash === hash(refresh_token), true);
	}
});

scenario(
	'form forwarded by /token',
	async (t) => {
		const user = await t.user({ empty: true });
		const clientId = await addClient(t, 'alias', [REDIRECT]);
		await approve(t, user, clientId);
		const send = (fields: Record<string, string>, options: RequestOptions = {}) =>
			t.req(null, 'POST', '/token', tokenRequest(fields, options));

		const redirected = await authorize(t, user, authorizeQuery(clientId));
		const fields = {
			grant_type: 'authorization_code',
			client_id: clientId,
			redirect_uri: REDIRECT,
			code: codeOf(t, redirected),
			code_verifier: VERIFIER
		};
		const issued = await send(fields, { status: 200 });
		await send(fields, { status: 400, note: 'used code' });
		const renewal = { grant_type: 'refresh_token', client_id: clientId };
		await send({ ...renewal, refresh_token: issued.ref('refresh_token') }, { status: 200 });
		await send({ ...renewal, refresh_token: 'x' }, { status: 400 });
		await send({ grant_type: 'password' }, { status: 400 });

		const multipart = new FormData();
		multipart.set('grant_type', 'refresh_token');
		await t.req(null, 'POST', '/token', { raw: multipart, status: 400 });
		await t.req(null, 'POST', '/token', { body: { a: 1 }, status: 500 });
		await t.req(user, 'POST', '/token', {
			raw: 'a=1',
			headers: { ...FORM, authorization: 'Bearer nothing' }
		});
		await t.req(user, 'POST', '/token', { raw: 'a=1', headers: FORM });
		await t.req(null, 'OPTIONS', '/token');
		await t.req(null, 'GET', '/token', { status: 405 });
	},
	{ refusals: true }
);

scenario('limits of authorize and token', async (t) => {
	for (let i = 0; i < 32; i++) {
		await t.req(null, 'GET', '/api/oauth/authorize', { status: i < 30 ? 302 : 429 });
	}
	await t.req(null, 'GET', '/api/oauth/authorize', {
		headers: { accept: 'application/json' },
		status: 429
	});
	for (let i = 0; i < 22; i++) {
		await t.req(null, 'POST', '/api/oauth/token', {
			raw: 'grant_type=x',
			headers: FORM,
			status: i < 20 ? 400 : 429
		});
	}
});

const CIMD_HOST = 'cimd.parity.example';

scenario(
	'client id metadata documents',
	async (t) => {
		const user = await t.user({ empty: true });
		const url = (name: string) => `https://${CIMD_HOST}/${name}-${t.id('cimd')}`;
		const doc = (name: string, extra: Record<string, unknown> = {}) => ({
			client_id: url(name),
			client_name: `Client ${'🍎'.repeat(200)}`,
			client_uri: 'https://cimd.parity.example/about',
			redirect_uris: [`${REDIRECT}/`, 'http://localhost/cb'],
			...extra
		});
		const documents: Record<string, { status?: number; json?: unknown; body?: string }> = {
			good: { json: doc('good') },
			full: {
				json: doc('full', {
					token_endpoint_auth_method: 'none',
					grant_types: ['authorization_code'],
					response_types: ['code'],
					client_name: 5
				})
			},
			status: { status: 404, json: doc('status') },
			redirect: { status: 302 },
			text: { body: 'not json' },
			array: { json: [] },
			other: { json: doc('somebody-else') },
			none: { json: doc('none', { redirect_uris: [] }) },
			many: { json: doc('many', { redirect_uris: Array(21).fill(REDIRECT) }) },
			scheme: { json: doc('scheme', { redirect_uris: ['data:x'] }) },
			number: { json: doc('number', { redirect_uris: [1] }) },
			secret: { json: doc('secret', { token_endpoint_auth_method: 'client_secret_post' }) },
			methods: {
				json: doc('methods', {
					token_endpoint_auth_method: 'private_key_jwt',
					token_endpoint_auth_methods_supported: ['none', 'private_key_jwt']
				})
			},
			signed: {
				json: doc('signed', {
					token_endpoint_auth_method: 'none',
					token_endpoint_auth_methods_supported: ['private_key_jwt']
				})
			},
			grants: { json: doc('grants', { grant_types: ['implicit'] }) },
			types: { json: doc('types', { response_types: 'code' }) },
			large: { body: JSON.stringify(doc('large')) + ' '.repeat(65 * 1024) }
		};
		t.mock(CIMD_HOST, (call) => {
			const name = call.path.slice(1).split('-')[0];
			return documents[name] ?? { status: 404 };
		});
		for (const name of Object.keys(documents)) {
			await authorize(t, user, authorizeQuery(url(name)), {
				replace: [[/code=[\w-]{43}/g, 'code=<code>']]
			});
		}
		await approve(t, user, url('good'));
		await authorize(t, user, authorizeQuery(url('good')));
		await authorize(
			t,
			user,
			authorizeQuery(url('good'), { redirect_uri: 'http://localhost:9/cb' })
		);
		await authorize(t, user, authorizeQuery(`${url('good')}#f`));
		await authorize(t, user, authorizeQuery(`https://a:b@${CIMD_HOST}/x`));
		await authorize(t, user, authorizeQuery(`https://${CIMD_HOST}/a/../x`));
		await authorize(t, user, authorizeQuery(`https://private.example/x`));
		await authorize(t, user, authorizeQuery(`https://nxdomain.example/x`));
		const { ts, go } = await t.sql(
			`SELECT client_id, client_name, allowed_redirect_uris, token_endpoint_auth_method, client_secret_hash, user_id
			 FROM oauth_clients WHERE client_id LIKE $1 ORDER BY client_id`,
			[`https://${CIMD_HOST}/%`]
		);
		t.same('stored clients', ts, go);
	},
	{ serial: true, refusals: true }
);
