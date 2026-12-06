import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockEvent } from '../helpers/mock-request-event';
import { expectResponseContract } from '../helpers/contract';
import { TEST_USER } from '../helpers/fixtures';
import { RateLimitError } from '../../src/lib/server/errors';

const INSTALLATION_ID = '10000000-0000-4000-8000-0000000000f1';
const PUSH_TOKEN = 'ab'.repeat(32);

const mocks = vi.hoisted(() => ({
	saveWidgetInstallation: vi.fn(),
	deleteWidgetInstallation: vi.fn(),
	mintWidgetAccess: vi.fn(),
	getWidgetSummary: vi.fn(),
	apnsConfig: vi.fn(),
	rateLimit: vi.fn()
}));

vi.mock('$lib/server/widgets/installations', () => ({
	saveWidgetInstallation: mocks.saveWidgetInstallation,
	deleteWidgetInstallation: mocks.deleteWidgetInstallation,
	mintWidgetAccess: mocks.mintWidgetAccess
}));
vi.mock('$lib/server/widgets/summary', () => ({ getWidgetSummary: mocks.getWidgetSummary }));
vi.mock('$lib/server/widgets/apns', () => ({ apnsConfig: mocks.apnsConfig }));
vi.mock('$lib/server/rate-limit', () => ({ rateLimit: mocks.rateLimit }));

const installationModule = await import('../../src/routes/api/widgets/installations/[id]/+server');
const tokenModule = await import('../../src/routes/api/widgets/installations/[id]/token/+server');
const summaryModule = await import('../../src/routes/api/widgets/summary/+server');

function event(
	options: Parameters<typeof createMockEvent>[0] & { scopes?: string[]; familyId?: string } = {}
) {
	const { scopes, familyId, ...rest } = options;
	const e = createMockEvent({ user: TEST_USER, params: { id: INSTALLATION_ID }, ...rest });
	if (scopes) e.locals.tokenScopes = scopes;
	if (familyId) e.locals.tokenFamilyId = familyId;
	return e;
}

const SUMMARY = {
	date: '2026-12-06',
	totals: { calories: 1430, protein: 96, carbs: 152, fat: 48, fiber: 21 },
	goals: { calorieGoal: 2400, proteinGoal: 150, carbGoal: 250, fatGoal: 70, fiberGoal: 30 },
	meals: [{ mealType: 'Breakfast', calories: 410 }],
	latestWeight: { weightKg: 78.4, entryDate: '2026-12-05' }
};

describe('api/widgets', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.apnsConfig.mockReturnValue(null);
		mocks.saveWidgetInstallation.mockImplementation(async (userId, installationId, input) => ({
			userId,
			installationId,
			pushToken: input.pushToken ?? null
		}));
		mocks.deleteWidgetInstallation.mockResolvedValue(true);
		mocks.mintWidgetAccess.mockResolvedValue({ accessToken: 'access', refreshToken: 'refresh' });
		mocks.getWidgetSummary.mockResolvedValue(SUMMARY);
	});

	describe('PUT /api/widgets/installations/{id}', () => {
		test('registers the installation with the calling token family as its origin', async () => {
			mocks.apnsConfig.mockReturnValue({ bundleId: 'com.example.app' });
			const response = await installationModule.PUT(
				event({
					method: 'PUT',
					body: { pushToken: PUSH_TOKEN, environment: 'production', bundleId: 'com.example.app' },
					scopes: ['mcp:access', 'account:manage'],
					familyId: 'family-app'
				})
			);
			await expectResponseContract('PUT', '/api/widgets/installations/{id}', response);
			expect(response.status).toBe(200);
			expect(await response.json()).toEqual({
				installationId: INSTALLATION_ID,
				hasPushToken: true,
				pushEnabled: true
			});
			expect(mocks.saveWidgetInstallation).toHaveBeenCalledWith(
				TEST_USER.id,
				INSTALLATION_ID,
				{ pushToken: PUSH_TOKEN, environment: 'production', bundleId: 'com.example.app' },
				'family-app'
			);
		});

		test('accepts an installation without a push token yet', async () => {
			const response = await installationModule.PUT(
				event({ method: 'PUT', body: { environment: 'sandbox' } })
			);
			await expectResponseContract('PUT', '/api/widgets/installations/{id}', response);
			expect(await response.json()).toEqual({
				installationId: INSTALLATION_ID,
				hasPushToken: false,
				pushEnabled: false
			});
			expect(mocks.saveWidgetInstallation).toHaveBeenCalledWith(
				TEST_USER.id,
				INSTALLATION_ID,
				{ environment: 'sandbox' },
				null
			);
		});

		test.each([
			['an unknown environment', { pushToken: PUSH_TOKEN, environment: 'staging' }],
			['a token that is not hex', { pushToken: 'z'.repeat(64), environment: 'production' }],
			['a malformed bundle id', { environment: 'production', bundleId: 'no dots' }]
		])('rejects %s', async (_label, body) => {
			const response = await installationModule.PUT(event({ method: 'PUT', body }));
			await expectResponseContract('PUT', '/api/widgets/installations/{id}', response);
			expect(response.status).toBe(400);
			expect(mocks.saveWidgetInstallation).not.toHaveBeenCalled();
		});

		test('rejects an id that is not a UUID', async () => {
			const response = await installationModule.PUT(
				event({ method: 'PUT', params: { id: 'nope' }, body: { environment: 'production' } })
			);
			await expectResponseContract('PUT', '/api/widgets/installations/{id}', response);
			expect(response.status).toBe(400);
		});

		test('requires a signed-in user', async () => {
			const response = await installationModule.PUT(
				event({ user: null, method: 'PUT', body: { environment: 'production' } })
			);
			await expectResponseContract('PUT', '/api/widgets/installations/{id}', response);
			expect(response.status).toBe(401);
		});

		test('is rate limited per account', async () => {
			mocks.rateLimit.mockImplementationOnce(() => {
				throw new RateLimitError(60, 'Too many requests');
			});
			const response = await installationModule.PUT(
				event({ method: 'PUT', body: { environment: 'production' } })
			);
			await expectResponseContract('PUT', '/api/widgets/installations/{id}', response);
			expect(response.status).toBe(429);
			expect(mocks.rateLimit).toHaveBeenCalledWith(
				`widgets:installation:${TEST_USER.id}`,
				30,
				3_600_000
			);
			expect(mocks.saveWidgetInstallation).not.toHaveBeenCalled();
		});

		test('refuses third-party and widget tokens', async () => {
			for (const scopes of [['mcp:access'], ['widgets:read']]) {
				const response = await installationModule.PUT(
					event({ method: 'PUT', body: { environment: 'production' }, scopes })
				);
				await expectResponseContract('PUT', '/api/widgets/installations/{id}', response);
				expect(response.status).toBe(403);
			}
			expect(mocks.saveWidgetInstallation).not.toHaveBeenCalled();
		});
	});

	describe('DELETE /api/widgets/installations/{id}', () => {
		test('removes the installation', async () => {
			const response = await installationModule.DELETE(event({ method: 'DELETE' }));
			await expectResponseContract('DELETE', '/api/widgets/installations/{id}', response);
			expect(response.status).toBe(204);
			expect(mocks.deleteWidgetInstallation).toHaveBeenCalledWith(TEST_USER.id, INSTALLATION_ID);
		});

		test('succeeds when the installation is already gone', async () => {
			mocks.deleteWidgetInstallation.mockResolvedValue(false);
			const response = await installationModule.DELETE(event({ method: 'DELETE' }));
			await expectResponseContract('DELETE', '/api/widgets/installations/{id}', response);
			expect(response.status).toBe(204);
		});

		test('refuses third-party tokens', async () => {
			const response = await installationModule.DELETE(
				event({ method: 'DELETE', scopes: ['mcp:access'] })
			);
			await expectResponseContract('DELETE', '/api/widgets/installations/{id}', response);
			expect(response.status).toBe(403);
		});

		test('lets a widget token remove only the installation it was minted for', async () => {
			const response = await installationModule.DELETE(
				event({ method: 'DELETE', scopes: ['widgets:read'], familyId: 'widget-family' })
			);
			await expectResponseContract('DELETE', '/api/widgets/installations/{id}', response);
			expect(response.status).toBe(204);
			expect(mocks.deleteWidgetInstallation).toHaveBeenCalledWith(
				TEST_USER.id,
				INSTALLATION_ID,
				'widget-family'
			);
		});

		test('refuses a widget token without a token family', async () => {
			const response = await installationModule.DELETE(
				event({ method: 'DELETE', scopes: ['widgets:read'] })
			);
			await expectResponseContract('DELETE', '/api/widgets/installations/{id}', response);
			expect(response.status).toBe(403);
			expect(mocks.deleteWidgetInstallation).not.toHaveBeenCalled();
		});
	});

	describe('POST /api/widgets/installations/{id}/token', () => {
		test('mints a token pair for the widget extension', async () => {
			const response = await tokenModule.POST(
				event({
					method: 'POST',
					scopes: ['mcp:access', 'account:manage'],
					familyId: 'family-app'
				})
			);
			await expectResponseContract('POST', '/api/widgets/installations/{id}/token', response);
			expect(await response.json()).toEqual({
				access_token: 'access',
				refresh_token: 'refresh',
				token_type: 'Bearer',
				expires_in: 3600
			});
			expect(mocks.mintWidgetAccess).toHaveBeenCalledWith(
				TEST_USER.id,
				INSTALLATION_ID,
				'family-app'
			);
			expect(mocks.rateLimit).toHaveBeenCalledWith(`widgets:token:${TEST_USER.id}`, 10, 3_600_000);
		});

		test('is rate limited', async () => {
			mocks.rateLimit.mockImplementationOnce(() => {
				throw new RateLimitError(60, 'Too many requests');
			});
			const response = await tokenModule.POST(event({ method: 'POST' }));
			await expectResponseContract('POST', '/api/widgets/installations/{id}/token', response);
			expect(response.status).toBe(429);
			expect(mocks.mintWidgetAccess).not.toHaveBeenCalled();
		});

		test('refuses widget tokens, so a widget cannot mint itself new access', async () => {
			const response = await tokenModule.POST(event({ method: 'POST', scopes: ['widgets:read'] }));
			await expectResponseContract('POST', '/api/widgets/installations/{id}/token', response);
			expect(response.status).toBe(403);
		});

		test('rejects an id that is not a UUID', async () => {
			const response = await tokenModule.POST(event({ method: 'POST', params: { id: 'x' } }));
			await expectResponseContract('POST', '/api/widgets/installations/{id}/token', response);
			expect(response.status).toBe(400);
		});

		test('requires a signed-in user', async () => {
			const response = await tokenModule.POST(event({ method: 'POST', user: null }));
			await expectResponseContract('POST', '/api/widgets/installations/{id}/token', response);
			expect(response.status).toBe(401);
		});
	});

	describe('GET /api/widgets/summary', () => {
		test('returns the summary for the requested day', async () => {
			const response = await summaryModule.GET(
				event({ searchParams: { date: '2026-12-06' }, scopes: ['widgets:read'] })
			);
			await expectResponseContract('GET', '/api/widgets/summary', response);
			expect(await response.json()).toEqual(SUMMARY);
			expect(mocks.getWidgetSummary).toHaveBeenCalledWith(TEST_USER.id, '2026-12-06');
		});

		test("defaults to the user's today", async () => {
			mocks.getWidgetSummary.mockResolvedValue({ ...SUMMARY, goals: null, latestWeight: null });
			const response = await summaryModule.GET(event());
			await expectResponseContract('GET', '/api/widgets/summary', response);
			expect(mocks.getWidgetSummary).toHaveBeenCalledWith(TEST_USER.id, undefined);
		});

		test('rejects a malformed date', async () => {
			const response = await summaryModule.GET(event({ searchParams: { date: '6.12.2026' } }));
			await expectResponseContract('GET', '/api/widgets/summary', response);
			expect(response.status).toBe(400);
		});

		test('requires a signed-in user', async () => {
			const response = await summaryModule.GET(event({ user: null }));
			await expectResponseContract('GET', '/api/widgets/summary', response);
			expect(response.status).toBe(401);
		});
	});
});
