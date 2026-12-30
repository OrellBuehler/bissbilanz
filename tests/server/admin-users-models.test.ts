import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../helpers/mock-db';

const h = vi.hoisted(() => ({
	loadModelCatalog: vi.fn(async () => {}),
	defaults: undefined as string[] | undefined,
	openrouter: { apiKey: undefined as string | undefined },
	config: {
		model: 'claude-sonnet-5-5',
		defaultUserBudgetUsd: 10,
		globalMonthlyBudgetUsd: 90,
		configured: true
	}
}));

const { db, queueResults, reset } = createMockDB();

vi.mock('$lib/server/db', () => ({ getDB: () => db }));
vi.mock('$lib/server/claude/config', () => ({ claudeConfig: () => h.config }));
vi.mock('$lib/server/claude/default-models', () => ({
	getDefaultModels: async () => h.defaults ?? [h.config.model]
}));
vi.mock('$lib/server/claude/catalog', () => ({ loadModelCatalog: h.loadModelCatalog }));
vi.mock('$lib/server/env', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/env')>();
	return {
		...actual,
		config: {
			...actual.config,
			get openrouter() {
				return h.openrouter;
			}
		}
	};
});

const users = await import('$lib/server/admin/users');
const cache = await import('$lib/server/claude/catalog-cache');

const FLASH = 'openrouter:google/gemini-2.5-flash';

const catalogRow = (overrides: Record<string, unknown> = {}) => ({
	id: FLASH,
	provider: 'openrouter',
	providerModel: 'google/gemini-2.5-flash',
	label: 'Google: Gemini 2.5 Flash',
	inputUsdPerMtok: 0.3,
	outputUsdPerMtok: 2.5,
	supportsImages: false,
	enabled: true,
	...overrides
});

const userRow = (overrides: Record<string, unknown> = {}) => ({
	id: '10000000-0000-4000-8000-0000000000a1',
	name: 'Ada',
	email: 'ada@example.com',
	avatarUrl: null,
	isAdmin: false,
	infomaniakSub: null,
	createdAt: new Date('2026-01-01T00:00:00Z'),
	lastActiveMs: null,
	entryCount: 3,
	openAiTaskCount: 0,
	accessEnabled: true,
	accessBudget: null,
	accessNote: null,
	accessModel: 'claude-opus-5-5',
	accessFallbackModels: [],
	accessTaskModel: FLASH,
	accessTaskFallbackModels: [],
	monthSpendUsd: 0,
	monthCalls: 0,
	...overrides
});

beforeEach(() => {
	reset();
	h.loadModelCatalog.mockClear();
	h.openrouter = { apiKey: undefined };
	h.config.configured = true;
	h.defaults = undefined;
	cache.replaceCatalog([
		{
			id: FLASH,
			providerModel: 'google/gemini-2.5-flash',
			label: 'Google: Gemini 2.5 Flash',
			pricing: { input: 0.3, output: 2.5, cacheRead: 0.075, cacheWrite: 0.3 },
			contextLength: 1_000_000,
			maxOutputTokens: null,
			supportsTools: true,
			supportsImages: false,
			supportsReasoning: true,
			enabled: true
		}
	]);
});

describe('admin models of a user', () => {
	test('offers the Anthropic models and then the enabled catalog models', async () => {
		queueResults([[catalogRow()]]);
		const models = await users.assignableModels(db as never);
		expect(models.slice(0, 4).every((model) => model.provider === 'anthropic')).toBe(true);
		expect(models.slice(0, 4).every((model) => model.supportsImages)).toBe(true);
		expect(models.at(-1)).toEqual({
			id: FLASH,
			label: 'Google: Gemini 2.5 Flash',
			inputUsdPerMtok: 0.3,
			outputUsdPerMtok: 2.5,
			provider: 'openrouter',
			supportsImages: false,
			available: false
		});
	});

	test('reports the task model and what each feature runs with', async () => {
		queueResults([[userRow()], []]);
		const user = await users.getAdminUser(db as never, userRow().id);
		expect(h.loadModelCatalog).toHaveBeenCalled();
		expect(user?.claude).toMatchObject({
			model: 'claude-opus-5-5',
			effectiveModel: 'claude-opus-5-5',
			taskModel: FLASH,
			effectiveTaskModel: FLASH
		});
	});

	test('shows the fallbacks, and the first one that can run as the effective model', async () => {
		const own = { accessModel: FLASH, accessFallbackModels: ['claude-haiku-5-5'] };
		queueResults([[userRow({ ...own, accessTaskModel: null })], []]);
		const user = await users.getAdminUser(db as never, userRow().id);
		expect(user?.claude).toMatchObject({
			model: FLASH,
			fallbackModels: ['claude-haiku-5-5'],
			effectiveModel: 'claude-haiku-5-5',
			taskFallbackModels: [],
			effectiveTaskModel: 'claude-haiku-5-5'
		});
	});

	test('a user without a task model runs tasks on the chat model', async () => {
		queueResults([[userRow({ accessTaskModel: null, accessModel: null })], []]);
		const user = await users.getAdminUser(db as never, userRow().id);
		expect(h.loadModelCatalog).not.toHaveBeenCalled();
		expect(user?.claude).toMatchObject({
			taskModel: null,
			effectiveModel: 'claude-sonnet-5-5',
			effectiveTaskModel: 'claude-sonnet-5-5'
		});
	});

	test('the overview says whether the OpenRouter key is set', async () => {
		const results = () => [
			[],
			[{ spendUsd: 3, calls: 5 }],
			[
				{ provider: 'openrouter', spendUsd: 1, calls: 2 },
				{ provider: 'anthropic', spendUsd: 2, calls: 3 }
			],
			[catalogRow()],
			[{ value: 32_000 }],
			[{ ms: '1795000000000' }],
			[{ open: 0 }],
			[],
			[{ queued: 0, running: 0, retryWait: 0, blocked: 0, proposed: 0, dismissedThisMonth: 0 }]
		];
		queueResults(results());
		expect((await users.getClaudeOverview(db as never)).openRouterConfigured).toBe(false);
		h.openrouter = { apiKey: 'sk-or-test' };
		h.config.configured = false;
		h.defaults = ['claude-opus-5-5', FLASH];
		queueResults(results());
		const overview = await users.getClaudeOverview(db as never);
		expect(overview.openRouterConfigured).toBe(true);
		expect(overview.defaultModels).toEqual(['claude-opus-5-5', FLASH]);
		expect(overview.chatMaxOutputTokens).toBe(32_000);
		expect(overview.model).toBe(FLASH);
		expect(overview.models.at(-1)?.id).toBe(FLASH);
		expect(overview.spendByProvider).toEqual([
			{ provider: 'anthropic', spendUsd: 2, calls: 3 },
			{ provider: 'openrouter', spendUsd: 1, calls: 2 }
		]);
	});
});
