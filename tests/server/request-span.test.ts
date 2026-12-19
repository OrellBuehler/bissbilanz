import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { createMockEvent } from '../helpers/mock-request-event';
import { TEST_USER } from '../helpers/fixtures';

const mocks = vi.hoisted(() => ({
	validateAccessToken: vi.fn(),
	getSessionWithUser: vi.fn(),
	annotateRequestSpan: vi.fn()
}));

vi.mock('$app/env/public', () => ({ PUBLIC_SENTRY_DSN: '', PUBLIC_SENTRY_ENVIRONMENT: '' }));
vi.mock('@sveltejs/kit/hooks', () => {
	type Resolve = (event: RequestEvent) => Promise<Response>;
	type Handler = (input: { event: RequestEvent; resolve: Resolve }) => Promise<Response>;
	return {
		sequence:
			(...handlers: Handler[]): Handler =>
			({ event, resolve }) => {
				const run = (index: number, current: RequestEvent): Promise<Response> =>
					index === handlers.length
						? resolve(current)
						: handlers[index]({ event: current, resolve: (next) => run(index + 1, next) });
				return run(0, event);
			}
	};
});
vi.mock('$lib/paraglide/server', () => ({
	paraglideMiddleware: (
		request: Request,
		resolve: (args: { request: Request; locale: string }) => Promise<Response>
	) => resolve({ request, locale: 'en' })
}));
vi.mock('@sentry/sveltekit', async (importOriginal) => ({
	...(await importOriginal<typeof import('@sentry/sveltekit')>()),
	sentryHandle:
		() =>
		({
			event,
			resolve
		}: {
			event: RequestEvent;
			resolve: (e: RequestEvent) => Promise<Response>;
		}) =>
			resolve(event)
}));
vi.mock('$lib/server/db', () => ({
	getDB: () => ({}),
	runMigrations: async () => {},
	withDbRetry: <T>(fn: () => Promise<T>) => fn()
}));
vi.mock('$lib/server/session', () => ({
	getSessionWithUser: mocks.getSessionWithUser,
	getUserById: async () => TEST_USER,
	cleanExpiredSessions: async () => {}
}));
vi.mock('$lib/server/oauth', () => ({
	validateAccessToken: mocks.validateAccessToken,
	cleanupExpiredOAuthData: async () => {},
	SCOPE_WIDGETS_READ: 'widgets:read'
}));
vi.mock('$lib/server/client-version', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../src/lib/server/client-version')>()),
	recordClientVersion: () => {}
}));
vi.mock('$lib/server/request-telemetry', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../src/lib/server/request-telemetry')>()),
	annotateRequestSpan: mocks.annotateRequestSpan
}));

const { handle } = await import('../../src/hooks.server');

function send(
	pathname: string,
	options: { headers?: Record<string, string>; sessionCookie?: string } = {}
) {
	const event = createMockEvent({
		url: `http://localhost:5173${pathname}`,
		headers: options.headers
	});
	Object.assign(event, {
		route: { id: pathname },
		cookies: { ...event.cookies, get: () => options.sessionCookie }
	});
	return handle({ event, resolve: async () => new Response('{}') });
}

const attributes = () => Object.assign({}, ...mocks.annotateRequestSpan.mock.calls.map(([a]) => a));

describe('request span attributes', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.validateAccessToken.mockResolvedValue(undefined);
		mocks.getSessionWithUser.mockResolvedValue(null);
	});

	test('a request without a credential is marked as such', async () => {
		await send('/api/entries');
		expect(attributes()).toEqual({ 'client.identity': 'signed_out' });
	});

	test('a token the server no longer accepts is told apart from none', async () => {
		await send('/api/entries', { headers: { authorization: 'Bearer stale' } });
		expect(attributes()).toEqual({ 'client.identity': 'api_rejected' });
	});

	test('an accepted token carries the app and its version', async () => {
		mocks.validateAccessToken.mockResolvedValue({
			userId: TEST_USER.id,
			clientId: 'bissbilanz-mobile',
			scopes: ['mcp:access'],
			familyId: 'family'
		});

		await send('/api/entries', {
			headers: {
				authorization: 'Bearer good',
				'x-client-platform': 'ios',
				'x-client-version': '2.0.4'
			}
		});

		expect(attributes()).toEqual({
			'client.identity': 'api',
			'client.platform': 'ios',
			'client.version': '2.0.4'
		});
	});

	test('a signed-out app is still named', async () => {
		await send('/api/entries', {
			headers: { 'x-client-platform': 'android', 'x-client-version': '2.2.2' }
		});

		expect(attributes()).toEqual({
			'client.identity': 'signed_out',
			'client.platform': 'android',
			'client.version': '2.2.2'
		});
	});

	test('a web session and a stale session cookie are told apart', async () => {
		mocks.getSessionWithUser.mockResolvedValue({ user: TEST_USER, session: { id: 's1' } });
		await send('/api/entries', { sessionCookie: 's1' });
		expect(attributes()).toEqual({ 'client.identity': 'browser' });

		mocks.annotateRequestSpan.mockClear();
		mocks.getSessionWithUser.mockResolvedValue(null);
		await send('/api/entries', { sessionCookie: 'gone' });
		expect(attributes()).toEqual({ 'client.identity': 'browser_rejected' });
	});

	test('pages are left alone', async () => {
		await send('/privacy');
		expect(mocks.annotateRequestSpan).not.toHaveBeenCalled();
	});
});
