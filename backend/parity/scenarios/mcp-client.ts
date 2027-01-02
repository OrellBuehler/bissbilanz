import { scenario, type RequestOptions } from '../lib/scenario';

const PATH = '/api/auth/mcp-client';

/** Random, so only the length is compared. */
const SECRET = { mask: ['clientId', 'clientSecret'] };

scenario('the MCP client of an account', async (t) => {
	const user = await t.user({ empty: true });
	const req = (method: string, path = '', options: RequestOptions = {}) =>
		t.req(user, method, `${PATH}${path}`, { as: 'session', ...options });
	const made = await req('GET', '', SECRET);
	const clientId = made.ref('clientId');
	const own: RequestOptions = { replace: [[/"clientId":"[\w-]{32}"/g, '"clientId":"<own>"']] };
	await req('GET', '', own);
	await req('POST', '/secret', SECRET);
	await req('GET', '', own);

	for (const redirectUri of [
		'https://a.example/cb',
		'https://a.example/cb',
		'http://localhost:9999/cb',
		'http://127.0.0.1/cb?x=1',
		'http://[::1]/cb',
		'HTTPS://A.example'
	]) {
		await req('POST', '/redirect-uris', { body: { redirectUri } });
	}
	await req('DELETE', '/redirect-uris', { query: { uri: 'https://a.example/cb' } });
	await req('DELETE', '/redirect-uris', { query: { uri: 'https://nobody.example/' } });
	await req('GET', '', own);

	const { ts, go } = await t.sql(
		`SELECT client_name, allowed_redirect_uris, token_endpoint_auth_method,
		   client_secret_hash IS NOT NULL AS secret
		 FROM oauth_clients WHERE user_id = $1`,
		[user.id]
	);
	t.same('stored client', ts, go);

	const other = `https://client.example/${t.id('app')}`;
	await t.sql(
		`INSERT INTO oauth_clients (id, client_id, client_name, allowed_redirect_uris, token_endpoint_auth_method, created_at)
		 VALUES ($1, $2, 'An app', '{https://client.example/cb}', 'none', '2026-02-01T08:00:00Z')`,
		[t.id('client'), other]
	);
	await t.sql(
		`INSERT INTO oauth_authorizations (id, user_id, client_id, approved_at)
		 VALUES ($1, $2, $3, '2026-03-01T08:00:00Z')`,
		[t.id('approval'), user.id, other]
	);
	await req('GET', '', own);
	await req('DELETE', '/apps', { query: { clientId } });
	await req('DELETE', '/apps', { query: { clientId: other } });
	await req('GET', '', own);
});

scenario(
	'the MCP client is refused',
	async (t) => {
		const user = await t.user({ empty: true });
		for (const redirectUri of [
			'http://a.example/cb',
			'not a url',
			'com.example.app://done',
			'javascript:alert(1)',
			'',
			5,
			`https://a.example/${'x'.repeat(3000)}`
		]) {
			await t.req(user, 'POST', `${PATH}/redirect-uris`, { body: { redirectUri }, as: 'session' });
		}
		for (const raw of ['', '{', '[]', 'null', '{}']) {
			await t.req(user, 'POST', `${PATH}/redirect-uris`, { raw, as: 'session' });
		}
		await t.req(user, 'DELETE', `${PATH}/redirect-uris`, { as: 'session' });
		await t.req(user, 'DELETE', `${PATH}/apps`, { as: 'session' });
		for (const as of ['bearer', 'none'] as const) {
			await t.req(user, 'GET', PATH, { as });
			await t.req(user, 'POST', `${PATH}/secret`, { as });
			await t.req(user, 'POST', `${PATH}/redirect-uris`, {
				body: { redirectUri: 'https://a' },
				as
			});
			await t.req(user, 'DELETE', `${PATH}/redirect-uris?uri=x`, { as });
			await t.req(user, 'DELETE', `${PATH}/apps?clientId=x`, { as });
		}
		await t.req(user, 'POST', `${PATH}/secret`, {
			as: 'session',
			headers: { 'sec-fetch-site': 'cross-site' }
		});
	},
	{ refusals: true }
);

scenario(
	'no MCP client on a server without MCP',
	async (t) => {
		const user = await t.user({ empty: true });
		await t.req(user, 'GET', PATH, { as: 'session' });
		await t.req(user, 'POST', `${PATH}/secret`, { as: 'session' });
		await t.req(null, 'GET', PATH);
	},
	{ refusals: true, profile: { name: 'no-mcp', env: { MCP_ENDPOINT_ENABLED: 'false' } } }
);
