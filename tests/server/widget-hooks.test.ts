import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { createMockEvent } from '../helpers/mock-request-event';
import { TEST_USER } from '../helpers/fixtures';

const mocks = vi.hoisted(() => ({
	validateAccessToken: vi.fn(),
	getUserById: vi.fn(),
	notifyWidgetChange: vi.fn(),
	cleanupStaleWidgetInstallations: vi.fn(async () => {}),
	cleanupSwissFoodSearches: vi.fn(async () => 0),
	apnsConfig: vi.fn((): unknown => null),
	checkApnsKey: vi.fn(async () => true)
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
	getSessionWithUser: async () => null,
	getUserById: mocks.getUserById,
	cleanExpiredSessions: async () => {}
}));
vi.mock('$lib/server/oauth', () => ({
	validateAccessToken: mocks.validateAccessToken,
	cleanupExpiredOAuthData: async () => {},
	SCOPE_WIDGETS_READ: 'widgets:read'
}));
vi.mock('$lib/server/mobile-auth', () => ({ ensureMobileClient: async () => {} }));
vi.mock('$lib/server/widgets/notify', () => ({ notifyWidgetChange: mocks.notifyWidgetChange }));
vi.mock('$lib/server/widgets/apns', () => ({
	apnsConfig: mocks.apnsConfig,
	checkApnsKey: mocks.checkApnsKey
}));
vi.mock('$lib/server/widgets/installations', () => ({
	cleanupStaleWidgetInstallations: mocks.cleanupStaleWidgetInstallations
}));
vi.mock('$lib/server/swiss-foods', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../src/lib/server/swiss-foods')>()),
	cleanupSwissFoodSearches: mocks.cleanupSwissFoodSearches
}));
vi.mock('$lib/server/sync/idempotency', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../src/lib/server/sync/idempotency')>()),
	cleanupIdempotencyKeys: async () => {}
}));
vi.mock('$lib/server/ai-tasks', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../src/lib/server/ai-tasks')>()),
	cleanupAiTasks: async () => {}
}));
vi.mock('$lib/server/image-cleanup', () => ({ cleanupOrphanedImages: async () => {} }));
vi.mock('$lib/server/push/scheduler', () => ({ startReminderScheduler: () => {} }));
vi.mock('$lib/server/claude/tasks/executor', () => ({ startClaudeWorker: () => {} }));
vi.mock('$lib/server/claude/chat/executor', () => ({ startChatWorker: () => {} }));
vi.mock('$lib/server/food-enrichment/worker', () => ({ startFoodEnrichmentWorker: () => {} }));

const { handle, init } = await import('../../src/hooks.server');

function request(pathname: string, method = 'GET', token = 'token') {
	const event = createMockEvent({
		method,
		url: `http://localhost:5173${pathname}`,
		headers: { authorization: `Bearer ${token}` },
		body: method === 'GET' || method === 'DELETE' ? undefined : { calories: 1 }
	});
	return Object.assign(event, { route: { id: pathname } });
}

async function send(event: RequestEvent, status = 200) {
	let reached = false;
	const response = await handle({
		event,
		resolve: async () => {
			reached = true;
			return new Response(status === 204 ? null : '{}', { status });
		}
	});
	return { response, reached };
}

describe('widget hooks', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.getUserById.mockResolvedValue(TEST_USER);
	});

	describe('widget extension tokens', () => {
		beforeEach(() => {
			mocks.validateAccessToken.mockResolvedValue({
				userId: TEST_USER.id,
				clientId: 'bissbilanz-mobile',
				scopes: ['widgets:read'],
				familyId: 'widget-family'
			});
		});

		test('may read the widget summary', async () => {
			const event = request('/api/widgets/summary');
			const { response, reached } = await send(event);
			expect(reached).toBe(true);
			expect(response.status).toBe(200);
			expect(event.locals.user?.id).toBe(TEST_USER.id);
			expect(event.locals.tokenScopes).toEqual(['widgets:read']);
		});

		test('may remove its installation', async () => {
			const event = request(
				'/api/widgets/installations/10000000-0000-4000-8000-0000000000f1',
				'DELETE'
			);
			const { response, reached } = await send(event, 204);
			expect(reached).toBe(true);
			expect(response.status).toBe(204);
			expect(event.locals.tokenFamilyId).toBe('widget-family');
		});

		test.each([
			['GET', '/api/entries'],
			['GET', '/api/widgets/summary/extra'],
			['POST', '/api/widgets/summary'],
			['POST', '/api/widgets/installations/x/token'],
			['PUT', '/api/widgets/installations/x'],
			['DELETE', '/api/widgets/installations/x/token'],
			['GET', '/uploads/photo.webp']
		])('may not %s %s', async (method, path) => {
			const { response, reached } = await send(request(path, method));
			expect(reached).toBe(false);
			expect(response.status).toBe(403);
			expect(await response.json()).toEqual({ error: 'insufficient_scope' });
		});
	});

	describe('widget pushes after writes', () => {
		beforeEach(() => {
			mocks.validateAccessToken.mockResolvedValue({
				userId: TEST_USER.id,
				clientId: 'bissbilanz-mobile',
				scopes: ['mcp:access', 'account:manage'],
				familyId: 'app-family'
			});
		});

		test('a logged entry schedules a push that skips the logging device', async () => {
			const event = request('/api/entries', 'POST');
			const { response } = await send(event, 201);
			expect(response.status).toBe(201);
			expect(event.locals.tokenFamilyId).toBe('app-family');
			expect(mocks.notifyWidgetChange).toHaveBeenCalledWith(TEST_USER.id, 'app-family');
		});

		test('reads, failed writes and unrelated writes schedule nothing', async () => {
			await send(request('/api/entries'));
			await send(request('/api/entries', 'POST'), 400);
			await send(request('/api/sleep', 'POST'), 201);
			expect(mocks.notifyWidgetChange).not.toHaveBeenCalled();
		});
	});

	describe('startup', () => {
		afterAll(() => {
			vi.useRealTimers();
			vi.unstubAllEnvs();
		});

		test('says once that widget pushes are off and cleans up old installations', async () => {
			vi.useFakeTimers();
			vi.stubEnv('DATABASE_URL', 'postgres://user:pass@localhost:5432/db');
			vi.stubEnv('SESSION_SECRET', 'x'.repeat(40));
			vi.stubEnv('PUBLIC_APP_URL', 'http://localhost:4000');
			vi.stubEnv('INFOMANIAK_CLIENT_ID', 'id');
			vi.stubEnv('INFOMANIAK_CLIENT_SECRET', 'secret');
			vi.stubEnv('INFOMANIAK_REDIRECT_URI', 'http://localhost:4000/oauth/callback');
			const info = vi.spyOn(console, 'info').mockImplementation(() => {});

			await init();

			expect(info).toHaveBeenCalledWith(
				'[widget-push] APNS_* not set: widget push updates are off'
			);
			expect(mocks.cleanupStaleWidgetInstallations).toHaveBeenCalledTimes(1);
			await vi.advanceTimersByTimeAsync(3_600_000);
			expect(mocks.cleanupStaleWidgetInstallations).toHaveBeenCalledTimes(2);
			expect(mocks.cleanupSwissFoodSearches).toHaveBeenCalledTimes(2);

			info.mockClear();
			const apns = { bundleId: 'com.example.app' };
			mocks.apnsConfig.mockReturnValue(apns);
			await init();
			expect(info).not.toHaveBeenCalled();
			expect(mocks.checkApnsKey).toHaveBeenCalledWith(apns);
		});
	});
});
