import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../../helpers/mock-db';
import type { CatalogEntry } from '$lib/server/claude/catalog-cache';

const h = vi.hoisted(() => ({
	captureException: vi.fn(),
	getClaudeEnabled: vi.fn(),
	getMonthSpend: vi.fn(),
	loadModelCatalog: vi.fn(async () => {}),
	defaults: undefined as string[] | undefined,
	openrouter: { apiKey: 'sk-or-test' as string | undefined },
	config: {
		model: 'claude-opus-5-5',
		configured: true,
		globalMonthlyBudgetUsd: 90,
		defaultUserBudgetUsd: 10,
		maxWebSearches: 3,
		maxWebFetches: 3
	}
}));

const { db, queueResults, reset } = createMockDB();

vi.mock('@sentry/sveltekit', async (importOriginal) => ({
	...(await importOriginal<typeof import('@sentry/sveltekit')>()),
	captureException: h.captureException
}));
vi.mock('$lib/server/db', () => ({ getDB: () => db }));
vi.mock('$lib/server/claude/config', () => ({ claudeConfig: () => h.config }));
vi.mock('$lib/server/claude/default-models', () => ({
	getDefaultModels: async () => h.defaults ?? [h.config.model]
}));
vi.mock('$lib/server/claude/settings', () => ({ getClaudeEnabled: h.getClaudeEnabled }));
vi.mock('$lib/server/claude/catalog', () => ({ loadModelCatalog: h.loadModelCatalog }));
vi.mock('$lib/server/claude/usage', () => ({
	getMonthSpend: h.getMonthSpend,
	effectiveUserBudgetUsd: (access: { monthlyBudgetUsd: number | null } | undefined) =>
		access?.monthlyBudgetUsd ?? h.config.defaultUserBudgetUsd
}));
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

const capability = await import('$lib/server/claude/capability');
const chatCapability = await import('$lib/server/claude/chat/capability');
const cache = await import('$lib/server/claude/catalog-cache');

const CHEAP = 'openrouter:mistralai/mistral-small-3.2-24b-instruct';

const entry = (overrides: Partial<CatalogEntry> = {}): CatalogEntry => ({
	id: CHEAP,
	providerModel: 'mistralai/mistral-small-3.2-24b-instruct',
	label: 'Mistral Small 3.2',
	pricing: { input: 0.05, output: 0.1, cacheRead: 0.05, cacheWrite: 0.05 },
	contextLength: 128_000,
	maxOutputTokens: null,
	supportsTools: true,
	supportsImages: true,
	supportsReasoning: false,
	enabled: true,
	...overrides
});

const access = (value: Record<string, unknown>) =>
	queueResults([
		[{ enabled: true, monthlyBudgetUsd: 0.5, model: null, taskModel: null, ...value }]
	]);

beforeEach(() => {
	reset();
	h.getClaudeEnabled.mockReset().mockResolvedValue(true);
	h.getMonthSpend.mockReset().mockResolvedValue({ spendUsd: 0, calls: 0 });
	h.loadModelCatalog.mockClear();
	h.openrouter = { apiKey: 'sk-or-test' };
	h.config.configured = true;
	h.defaults = undefined;
	h.config.model = 'claude-opus-5-5';
	cache.replaceCatalog([entry()]);
});

describe('gates with an OpenRouter model', () => {
	test('prices the task and chat minimums with the model of each feature', async () => {
		access({ model: 'claude-opus-5-5', taskModel: CHEAP });
		const [task, chat] = await capability.gateStatesFor('user-1', [
			capability.minTaskCallUsd,
			chatCapability.minChatCallUsd
		]);
		expect(task).toEqual({
			available: true,
			remainingUsd: 0.5,
			blockedBy: null,
			model: CHEAP,
			providers: ['openrouter']
		});
		expect(chat).toEqual({
			available: false,
			remainingUsd: 0.5,
			blockedBy: 'user_budget_exhausted',
			model: 'claude-opus-5-5',
			providers: ['anthropic']
		});
		expect(capability.minTaskCallUsd(CHEAP)).toBeLessThan(0.01);
		expect(h.loadModelCatalog).toHaveBeenCalled();
	});

	test('a cheap chat model fits a small budget and names its provider', async () => {
		access({ model: CHEAP });
		const capabilities = await chatCapability.getClaudeCapabilitiesSafe('user-1');
		expect(capabilities).toEqual({
			available: true,
			remainingBudgetUsd: 0.5,
			chat: { available: true, remainingBudgetUsd: 0.5, queue: true, provider: 'openrouter' }
		});
	});

	test('is not configured when the provider of the resolved model has no key', async () => {
		h.openrouter = { apiKey: undefined };
		access({ model: CHEAP });
		expect(await chatCapability.getChatCapability('user-1')).toEqual({
			available: false,
			blockedReason: 'not_configured',
			provider: 'openrouter'
		});
	});

	test('runs on OpenRouter alone, and an Anthropic model is then not configured', async () => {
		h.config.configured = false;
		access({ model: CHEAP, taskModel: 'claude-haiku-5-5' });
		const [task, chat] = await capability.gateStatesFor('user-1', [
			capability.minTaskCallUsd,
			chatCapability.minChatCallUsd
		]);
		expect(task).toMatchObject({ available: false, blockedBy: 'not_configured' });
		expect(chat).toMatchObject({ available: true, model: CHEAP });
	});

	test('is not configured without any key, before reading access', async () => {
		h.config.configured = false;
		h.openrouter = { apiKey: undefined };
		expect(await capability.getClaudeGateState('user-1')).toEqual({
			available: false,
			remainingUsd: 0,
			blockedBy: 'not_configured'
		});
		expect(h.getClaudeEnabled).not.toHaveBeenCalled();
	});

	test('a disabled model without a fallback is not configured, never the default model', async () => {
		cache.replaceCatalog([entry({ enabled: false })]);
		access({ model: CHEAP });
		expect(await chatCapability.getChatCapability('user-1')).toEqual({
			available: false,
			blockedReason: 'not_configured',
			provider: 'openrouter'
		});
	});

	test('names every provider of a list that can use both, the first choice first', async () => {
		access({ model: CHEAP, fallbackModels: ['claude-haiku-5-5'] });
		expect(await chatCapability.getChatCapability('user-1')).toEqual({
			available: true,
			remainingBudgetUsd: 0.5,
			queue: true,
			providers: ['openrouter', 'anthropic']
		});
	});

	test('prices and names only what can run: without its key a provider gets nothing', async () => {
		h.openrouter = { apiKey: undefined };
		access({ model: CHEAP, fallbackModels: ['claude-haiku-5-5'] });
		expect(await chatCapability.getChatGateState('user-1')).toMatchObject({
			model: 'claude-haiku-5-5',
			providers: ['anthropic']
		});
	});

	test('a user without a list of their own gets the default list', async () => {
		h.defaults = [CHEAP, 'claude-haiku-5-5'];
		access({});
		const [task, chat] = await capability.gateStatesFor('user-1', [
			capability.minTaskCallUsd,
			chatCapability.minChatCallUsd
		]);
		expect(task).toMatchObject({ model: CHEAP, providers: ['openrouter', 'anthropic'] });
		expect(chat).toMatchObject({ model: CHEAP, providers: ['openrouter', 'anthropic'] });
	});

	test('an OpenRouter server default missing from the catalog is not configured', async () => {
		h.config.model = 'openrouter:gone/model';
		access({});
		expect(await chatCapability.getChatCapability('user-1')).toEqual({
			available: false,
			blockedReason: 'not_configured',
			provider: 'openrouter'
		});
	});

	test('toChatCapability names the provider of the model it was given', () => {
		expect(
			chatCapability.toChatCapability({
				available: true,
				remainingUsd: 2.345,
				blockedBy: null,
				model: 'claude-opus-5-5',
				providers: ['anthropic']
			})
		).toEqual({ available: true, remainingBudgetUsd: 2.35, queue: true, provider: 'anthropic' });
		expect(
			chatCapability.toChatCapability({
				available: false,
				remainingUsd: 0,
				blockedBy: null,
				model: CHEAP,
				providers: ['openrouter']
			})
		).toEqual({ available: false, provider: 'openrouter' });
	});
});
