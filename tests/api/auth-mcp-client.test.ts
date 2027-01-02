import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockEvent } from '../helpers/mock-request-event';
import { TEST_USER } from '../helpers/fixtures';

const config = vi.hoisted(() => ({ mcp: { enabled: true }, app: { url: '' } }));
const state = vi.hoisted(() => ({
	client: { clientId: 'mine', allowedRedirectUris: ['https://a.example/cb'] },
	secret: undefined as string | undefined,
	apps: [{ clientId: 'https://claude.ai/c.json', clientName: 'Claude', approvedAt: null }]
}));
const oauth = vi.hoisted(() => ({
	getOrCreateOAuthClient: vi.fn(async () => ({ client: state.client, secret: state.secret })),
	regenerateClientSecret: vi.fn(async () => ({ client: state.client, secret: 'new-secret' })),
	listAuthorizedClients: vi.fn(async () => state.apps),
	revokeAuthorization: vi.fn(async () => {}),
	addAllowedRedirectUri: vi.fn(async (_id: string, uri: string) => ({
		allowedRedirectUris: [...state.client.allowedRedirectUris, uri]
	})),
	removeAllowedRedirectUri: vi.fn(async () => ({ allowedRedirectUris: [] }))
}));

vi.mock('$lib/server/env', () => ({ config }));
vi.mock('$lib/server/oauth', () => oauth);

const client = await import('../../src/routes/api/auth/mcp-client/+server');
const secret = await import('../../src/routes/api/auth/mcp-client/secret/+server');
const uris = await import('../../src/routes/api/auth/mcp-client/redirect-uris/+server');
const apps = await import('../../src/routes/api/auth/mcp-client/apps/+server');

const signedIn = (options: Parameters<typeof createMockEvent>[0] = {}) => {
	const event = createMockEvent({ user: TEST_USER, ...options });
	event.locals.session = { id: 's' } as never;
	return event;
};

describe('/api/auth/mcp-client', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		config.mcp.enabled = true;
		config.app.url = 'https://bissbilanz.example/';
		state.secret = undefined;
	});

	test('needs a web session and a server with MCP', async () => {
		expect((await client.GET(createMockEvent({ user: TEST_USER }))).status).toBe(401);
		config.mcp.enabled = false;
		const response = await client.GET(signedIn());
		expect(response.status).toBe(404);
		expect(await response.json()).toMatchObject({ code: 'not_available' });
		expect(oauth.getOrCreateOAuthClient).not.toHaveBeenCalled();
	});

	test('shows the client, its apps and a secret only when it was just made', async () => {
		expect(await (await client.GET(signedIn())).json()).toEqual({
			clientId: 'mine',
			clientSecret: null,
			serverUrl: 'https://bissbilanz.example/api/mcp',
			redirectUris: ['https://a.example/cb'],
			apps: state.apps
		});
		state.secret = 'first-secret';
		expect((await (await client.GET(signedIn())).json()).clientSecret).toBe('first-secret');
	});

	test('a new secret replaces the old one', async () => {
		const response = await secret.POST(signedIn({ method: 'POST' }));
		expect(await response.json()).toEqual({ clientSecret: 'new-secret' });
	});

	test.each(['https://b.example/cb', 'http://localhost:7777/cb', 'http://[::1]/cb'])(
		'adds %s',
		async (redirectUri) => {
			const response = await uris.POST(signedIn({ body: { redirectUri: ` ${redirectUri} ` } }));
			expect(await response.json()).toEqual({
				redirectUris: ['https://a.example/cb', redirectUri]
			});
		}
	);

	test.each(['http://b.example/cb', 'myapp://cb', 'nonsense', ' ', undefined])(
		'refuses %s',
		async (redirectUri) => {
			const response = await uris.POST(signedIn({ body: { redirectUri } }));
			expect(response.status).toBe(400);
			expect(oauth.addAllowedRedirectUri).not.toHaveBeenCalled();
		}
	);

	test('removes an address', async () => {
		const searchParams = { uri: 'https://a.example/cb' };
		const response = await uris.DELETE(signedIn({ method: 'DELETE', searchParams }));
		expect(await response.json()).toEqual({ redirectUris: [] });
		expect(oauth.removeAllowedRedirectUri).toHaveBeenCalledWith(state.client, searchParams.uri);
		expect((await uris.DELETE(signedIn({ method: 'DELETE' }))).status).toBe(400);
	});

	test("takes an app's access away", async () => {
		const searchParams = { clientId: 'https://claude.ai/c.json' };
		const response = await apps.DELETE(signedIn({ method: 'DELETE', searchParams }));
		expect(await response.json()).toEqual({ apps: state.apps });
		expect(oauth.revokeAuthorization).toHaveBeenCalledWith(TEST_USER.id, searchParams.clientId);
		expect((await apps.DELETE(signedIn({ method: 'DELETE' }))).status).toBe(400);
	});
});
