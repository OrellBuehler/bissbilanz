import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockEvent } from '../helpers/mock-request-event';
import { TEST_USER } from '../helpers/fixtures';

const CLIENT_ID = 'https://claude.ai/client.json';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const QUERY = {
	client_id: CLIENT_ID,
	redirect_uri: REDIRECT,
	state: 'x y',
	code_challenge: 'c'.repeat(43),
	code_challenge_method: 'S256'
};

const oauth = vi.hoisted(() => ({
	createAuthorization: vi.fn(async () => {}),
	createAuthorizationCode: vi.fn(async () => 'the-code')
}));
const client = vi.hoisted(() => ({ value: null as unknown }));

vi.mock('$lib/server/env', () => ({ config: { app: { url: 'https://bissbilanz.example' } } }));
vi.mock('$lib/server/oauth', async (original) => ({
	...(await original<typeof import('$lib/server/oauth')>()),
	...oauth
}));
vi.mock('$lib/server/oauth-cimd', () => ({
	resolveOAuthClient: async () => client.value,
	isClientIdMetadataUrl: (id: string) => id.startsWith('https://')
}));

const route = await import('../../src/routes/api/auth/consent/+server');

const signedIn = (options: Parameters<typeof createMockEvent>[0]) => {
	const event = createMockEvent({ user: TEST_USER, ...options });
	event.locals.session = { id: 's' } as never;
	return event;
};
const ask = (searchParams: Record<string, string>) => route.GET(signedIn({ searchParams }));
const answer = (body: Record<string, unknown>) => route.POST(signedIn({ body }));

describe('/api/auth/consent', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		client.value = { clientId: CLIENT_ID, clientName: 'Claude', allowedRedirectUris: [REDIRECT] };
	});

	test('needs a web session', async () => {
		const bearer = createMockEvent({ user: TEST_USER, searchParams: QUERY });
		expect((await route.GET(bearer)).status).toBe(401);
		expect((await route.POST(createMockEvent({ body: QUERY }))).status).toBe(401);
	});

	test('says who asks and where the answer goes', async () => {
		const response = await ask(QUERY);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			clientName: 'Claude',
			clientHost: 'claude.ai',
			redirectHost: 'claude.ai',
			loopbackRedirect: false
		});
	});

	test.each([
		[{ state: '' }, { error: 'missing_params' }],
		[
			{ redirect_uri: 'https://evil.example/' },
			{ error: 'unregistered_redirect_uri', detail: 'https://evil.example/' }
		],
		[
			{ code_challenge_method: 'plain' },
			{ error: 'invalid_code_challenge_method', detail: 'plain' }
		],
		[{ code_challenge: 'short' }, { error: 'invalid_code_challenge' }]
	])('refuses a request with %o', async (change, refusal) => {
		const shown = await ask({ ...QUERY, ...change });
		const answered = await answer({ ...QUERY, ...change, approve: true });
		for (const response of [shown, answered]) {
			expect(response.status).toBe(400);
			expect(await response.json()).toEqual(refusal);
		}
		expect(oauth.createAuthorizationCode).not.toHaveBeenCalled();
	});

	test('refuses a client nobody knows', async () => {
		client.value = null;
		expect(await (await ask(QUERY)).json()).toEqual({ error: 'invalid_client', detail: CLIENT_ID });
	});

	test('approving sends the code and the issuer (RFC 9207) to the client', async () => {
		const response = await answer({ ...QUERY, approve: true });
		const location = new URL((await response.json()).location);
		expect(location.origin + location.pathname).toBe(REDIRECT);
		expect(Object.fromEntries(location.searchParams)).toEqual({
			code: 'the-code',
			state: 'x y',
			iss: 'https://bissbilanz.example'
		});
		expect(oauth.createAuthorization).toHaveBeenCalledWith(TEST_USER.id, CLIENT_ID);
	});

	test('denying says so and stores nothing', async () => {
		const response = await answer({ ...QUERY, approve: false });
		const location = new URL((await response.json()).location);
		expect(Object.fromEntries(location.searchParams)).toEqual({
			error: 'access_denied',
			error_description: 'User denied authorization',
			state: 'x y',
			iss: 'https://bissbilanz.example'
		});
		expect(oauth.createAuthorization).not.toHaveBeenCalled();
		expect(oauth.createAuthorizationCode).not.toHaveBeenCalled();
	});

	test('a storage failure is a 500', async () => {
		oauth.createAuthorization.mockRejectedValueOnce(new Error('db down'));
		vi.spyOn(console, 'error').mockImplementationOnce(() => {});
		expect((await answer({ ...QUERY, approve: true })).status).toBe(500);
	});
});
