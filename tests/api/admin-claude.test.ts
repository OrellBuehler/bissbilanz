import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { expectResponseContract } from '../helpers/contract';
import { adminEvent } from '../helpers/admin';
import { onClaudeAccessChanged } from '$lib/server/claude/events';

const OVERVIEW = {
	configured: true,
	enabled: false,
	model: 'claude-opus-5-5',
	defaultModels: ['claude-opus-5-5'],
	chatMaxOutputTokens: 64_000,
	models: [
		{
			id: 'claude-opus-5-5',
			label: 'Claude Opus 5.5',
			inputUsdPerMtok: 4,
			outputUsdPerMtok: 20,
			provider: 'anthropic',
			supportsImages: true
		}
	],
	monthStart: '2026-10-01T00:00:00.000Z',
	globalBudgetUsd: 90,
	defaultUserBudgetUsd: 10,
	monthSpendUsd: 12.5,
	monthCalls: 31,
	spendByProvider: [{ provider: 'anthropic', spendUsd: 12.5, calls: 31 }],
	openReservations: 1,
	topUsers: [{ userId: null, name: null, email: null, spendUsd: 2, calls: 3 }],
	runs: { queued: 1, running: 0, retryWait: 0, blocked: 2, proposed: 0, dismissedThisMonth: 4 }
};

const getClaudeOverview = vi.fn();
const setClaudeEnabled = vi.fn();
const setDefaultModels = vi.fn();
const setChatMaxOutputTokens = vi.fn();

vi.mock('$lib/server/db', () => ({ getDB: () => ({}) }));
vi.mock('$lib/server/admin/users', () => ({
	getClaudeOverview: (...args: unknown[]) => getClaudeOverview(...args),
	listAdminUsers: async () => ({}),
	getAdminUserDetail: async () => ({})
}));
vi.mock('$lib/server/claude/settings', () => ({
	setClaudeEnabled: (...args: unknown[]) => setClaudeEnabled(...args),
	getClaudeEnabled: async () => true,
	setChatMaxOutputTokens: (...args: unknown[]) => setChatMaxOutputTokens(...args),
	getChatMaxOutputTokens: async () => 32_000
}));
vi.mock('$lib/server/claude/default-models', () => ({
	setDefaultModels: (...args: unknown[]) => setDefaultModels(...args),
	getDefaultModels: async () => ['claude-opus-5-5', 'openrouter:openai/gpt-5-mini']
}));

const claudeModule = await import('../../src/routes/api/admin/claude/+server');

const notAdmins = ['user', 'bearer-admin', 'anonymous'] as const;

const changes: unknown[] = [];
let unsubscribe: () => void;

beforeEach(() => {
	vi.clearAllMocks();
	changes.length = 0;
	unsubscribe = onClaudeAccessChanged((change) => {
		changes.push(change);
	});
	getClaudeOverview.mockResolvedValue(OVERVIEW);
	setClaudeEnabled.mockResolvedValue({ changed: true });
	setDefaultModels.mockResolvedValue({ changed: true });
});

afterEach(() => unsubscribe());

describe('GET /api/admin/claude', () => {
	test.each(notAdmins)('is a 404 for %s', async (as) => {
		const response = await claudeModule.GET(adminEvent({ as }));
		await expectResponseContract('GET', '/api/admin/claude', response);
		expect(response.status).toBe(404);
		expect(getClaudeOverview).not.toHaveBeenCalled();
	});

	test('returns the overview', async () => {
		const response = await claudeModule.GET(adminEvent());
		await expectResponseContract('GET', '/api/admin/claude', response);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual(OVERVIEW);
	});
});

describe('PATCH /api/admin/claude', () => {
	const patch = (body: unknown, as: Parameters<typeof adminEvent>[0] = {}) =>
		adminEvent({ method: 'PATCH', body: body as never, ...as });

	test.each(notAdmins)('is a 404 for %s and changes nothing', async (as) => {
		const response = await claudeModule.PATCH(patch({ enabled: true }, { as }));
		await expectResponseContract('PATCH', '/api/admin/claude', response);
		expect(response.status).toBe(404);
		expect(setClaudeEnabled).not.toHaveBeenCalled();
		expect(changes).toEqual([]);
	});

	test('flips the kill switch and tells running work to re-check access', async () => {
		const response = await claudeModule.PATCH(patch({ enabled: true }));
		await expectResponseContract('PATCH', '/api/admin/claude', response);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			enabled: true,
			defaultModels: ['claude-opus-5-5', 'openrouter:openai/gpt-5-mini'],
			chatMaxOutputTokens: 32_000
		});
		expect(setChatMaxOutputTokens).not.toHaveBeenCalled();
		expect(setDefaultModels).not.toHaveBeenCalled();
		expect(setClaudeEnabled).toHaveBeenCalledWith(
			expect.anything(),
			{ userId: expect.any(String), label: 'test@example.com' },
			true
		);
		expect(changes).toEqual([{}]);
	});

	test('sets the default models in their order without touching the kill switch', async () => {
		const defaultModels = ['openrouter:openai/gpt-5-mini', 'claude-opus-5-5'];
		const response = await claudeModule.PATCH(patch({ defaultModels }));
		await expectResponseContract('PATCH', '/api/admin/claude', response);
		expect(response.status).toBe(200);
		expect(setDefaultModels).toHaveBeenCalledWith(
			expect.anything(),
			{ userId: expect.any(String), label: 'test@example.com' },
			defaultModels
		);
		expect(setClaudeEnabled).not.toHaveBeenCalled();
		expect(changes).toEqual([{}]);
	});

	test('sets the longest answer without interrupting running work', async () => {
		const response = await claudeModule.PATCH(patch({ chatMaxOutputTokens: 32_000 }));
		await expectResponseContract('PATCH', '/api/admin/claude', response);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ chatMaxOutputTokens: 32_000 });
		expect(setChatMaxOutputTokens).toHaveBeenCalledWith(
			expect.anything(),
			{ userId: expect.any(String), label: 'test@example.com' },
			32_000
		);
		expect(setClaudeEnabled).not.toHaveBeenCalled();
		expect(setDefaultModels).not.toHaveBeenCalled();
		expect(changes).toEqual([]);
	});

	test('does not emit when nothing changed', async () => {
		setClaudeEnabled.mockResolvedValue({ changed: false });
		const response = await claudeModule.PATCH(patch({ enabled: false }));
		expect(response.status).toBe(200);
		expect(changes).toEqual([]);
	});

	test.each([
		{},
		{ enabled: 'on' },
		{ enabled: null },
		{ defaultModels: [] },
		{ defaultModels: ['claude-unknown'] },
		{ defaultModels: Array(6).fill('claude-opus-5-5') },
		{ chatMaxOutputTokens: 15_999 },
		{ chatMaxOutputTokens: 128_001 },
		{ chatMaxOutputTokens: 20_000.5 },
		{ chatMaxOutputTokens: '64000' }
	])('rejects body %o with 400', async (body) => {
		const response = await claudeModule.PATCH(patch(body));
		// Not asserted: details is ZodError#format()'s recursive tree, which validationErrorResponseSchema can't describe without oasdiff flagging a breaking change (see shared.ts).
		expect(response.status).toBe(400);
		expect(setClaudeEnabled).not.toHaveBeenCalled();
		expect(setDefaultModels).not.toHaveBeenCalled();
		expect(setChatMaxOutputTokens).not.toHaveBeenCalled();
	});

	test('rejects a body that is not JSON with 400', async () => {
		const event = adminEvent({ method: 'PATCH' });
		const response = await claudeModule.PATCH({
			...event,
			request: new Request('http://localhost:5173/api/admin/claude', {
				method: 'PATCH',
				body: '{nope'
			})
		} as never);
		await expectResponseContract('PATCH', '/api/admin/claude', response);
		expect(response.status).toBe(400);
	});
});
