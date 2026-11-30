import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../../helpers/mock-db';
import type { CatalogEntry } from '$lib/server/claude/catalog-cache';

const h = vi.hoisted(() => ({
	config: {
		model: 'claude-sonnet-5-5',
		configured: true,
		maxWebSearches: 3,
		maxWebFetches: 3
	},
	openrouter: { apiKey: 'sk-or-test' as string | undefined },
	anthropicConfigured: true
}));

const { db, setResult, setError, reset, getCalls } = createMockDB();

vi.mock('$lib/server/db', () => ({ getDB: () => db }));
vi.mock('$lib/server/claude/config', () => ({
	claudeConfig: () => h.config,
	isClaudeConfigured: () => h.anthropicConfigured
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

const cache = await import('$lib/server/claude/catalog-cache');
const catalog = await import('$lib/server/claude/catalog');
const models = await import('$lib/server/claude/models');
const pricing = await import('$lib/server/claude/pricing');
const providers = await import('$lib/server/claude/providers');
const ids = await import('$lib/server/claude/model-ids');

const row = (overrides: Record<string, unknown> = {}) => ({
	id: 'openrouter:google/gemini-2.5-flash',
	provider: 'openrouter',
	providerModel: 'google/gemini-2.5-flash',
	label: 'Google: Gemini 2.5 Flash',
	inputUsdPerMtok: 0.3,
	outputUsdPerMtok: 2.5,
	cacheReadUsdPerMtok: 0.075,
	cacheWriteUsdPerMtok: 0.3833,
	contextLength: 1_048_576,
	maxOutputTokens: 65_535,
	supportsTools: true,
	supportsImages: true,
	supportsReasoning: true,
	enabled: true,
	pricesOverridden: false,
	pricesUpdatedAt: new Date('2026-11-30T00:00:00Z'),
	createdAt: new Date('2026-11-30T00:00:00Z'),
	updatedAt: new Date('2026-11-30T00:00:00Z'),
	...overrides
});

const entry = (overrides: Partial<CatalogEntry> = {}): CatalogEntry => ({
	...catalog.toCatalogEntry(row() as never),
	...overrides
});

const FLASH = 'openrouter:google/gemini-2.5-flash';
const MINI = 'openrouter:openai/gpt-5-nano';
const selects = () => getCalls().filter((call) => call.method === 'select').length;

beforeEach(() => {
	reset();
	h.config.model = 'claude-sonnet-5-5';
	h.config.configured = true;
	h.anthropicConfigured = true;
	h.openrouter = { apiKey: 'sk-or-test' };
	cache.replaceCatalog([], null);
	models.resetWebFetchForTests();
});

describe('model catalog', () => {
	test('maps a row to a catalog entry', () => {
		expect(catalog.toCatalogEntry(row() as never)).toEqual({
			id: FLASH,
			providerModel: 'google/gemini-2.5-flash',
			label: 'Google: Gemini 2.5 Flash',
			pricing: { input: 0.3, output: 2.5, cacheRead: 0.075, cacheWrite: 0.3833 },
			contextLength: 1_048_576,
			maxOutputTokens: 65_535,
			supportsTools: true,
			supportsImages: true,
			supportsReasoning: true,
			enabled: true
		});
	});

	test('loads once per TTL, shares a load in flight and reloads after a change', async () => {
		setResult([row()]);
		await Promise.all([catalog.loadModelCatalog(1000), catalog.loadModelCatalog(1000)]);
		expect(selects()).toBe(1);
		expect(cache.catalogEntry(FLASH)?.label).toBe('Google: Gemini 2.5 Flash');
		await catalog.loadModelCatalog(1000 + catalog.CATALOG_TTL_MS - 1);
		expect(selects()).toBe(1);
		setResult([row({ label: 'Renamed' })]);
		catalog.invalidateModelCatalog();
		expect(await catalog.findCatalogModel(FLASH)).toMatchObject({ label: 'Renamed' });
		expect(selects()).toBe(2);
		expect(cache.catalogEntries()).toHaveLength(1);
		setResult([]);
		await catalog.loadModelCatalog(Date.now() + catalog.CATALOG_TTL_MS + 1);
		expect(cache.catalogEntry(FLASH)).toBeUndefined();
	});

	test('a failed load is thrown and retried on the next call', async () => {
		setError(new Error('db down'));
		await expect(catalog.loadModelCatalog()).rejects.toThrow('db down');
		setResult([row()]);
		await catalog.loadModelCatalog();
		expect(cache.catalogEntry(FLASH)).toBeDefined();
	});
});

describe('model selection with the catalog', () => {
	test('an enabled catalog model is selectable and labelled, a disabled one is not', () => {
		cache.replaceCatalog([entry(), entry({ id: MINI, label: 'Nano', enabled: false })]);
		expect(models.isSelectableModel(FLASH)).toBe(true);
		expect(models.isSelectableModel(MINI)).toBe(false);
		expect(models.isSelectableModel('openrouter:not/added')).toBe(false);
		expect(models.isSelectableModel('claude-haiku-5-5')).toBe(true);
		expect(models.claudeModelLabel(FLASH)).toBe('Google: Gemini 2.5 Flash');
		expect(models.claudeModelLabel(MINI)).toBe('Nano');
		expect(models.claudeModelLabel('openrouter:not/added')).toBe('openrouter:not/added');
	});

	test('resolveModel loads the catalog only for an OpenRouter id', async () => {
		setResult([row()]);
		expect(await models.resolveModel('claude-haiku-5-5')).toBe('claude-haiku-5-5');
		expect(await models.resolveModel(null)).toBe('claude-sonnet-5-5');
		expect(selects()).toBe(0);
		expect(await models.resolveModel(FLASH)).toBe(FLASH);
		expect(selects()).toBe(1);
		expect(await models.resolveModel('openrouter:not/added')).toBe('claude-sonnet-5-5');
	});

	test('an OpenRouter server default loads the catalog too', async () => {
		h.config.model = FLASH;
		setResult([row()]);
		expect(await models.resolveModel(null)).toBe(FLASH);
		expect(selects()).toBe(1);
	});

	test('the task model wins when usable and falls back to the chat model', async () => {
		setResult([
			row(),
			{ ...row({ id: MINI, providerModel: 'openai/gpt-5-nano', enabled: false }) }
		]);
		expect(await models.resolveTaskModel({ model: 'claude-opus-5-5', taskModel: FLASH })).toBe(
			FLASH
		);
		expect(await models.resolveTaskModel({ model: 'claude-opus-5-5', taskModel: MINI })).toBe(
			'claude-opus-5-5'
		);
		expect(await models.resolveTaskModel({ model: FLASH, taskModel: null })).toBe(FLASH);
		expect(await models.resolveTaskModel({ model: null })).toBe('claude-sonnet-5-5');
		expect(await models.resolveTaskModel(null)).toBe('claude-sonnet-5-5');
		expect(
			await models.resolveTaskModel({ model: 'claude-opus-5-5', taskModel: 'claude-haiku-5-5' })
		).toBe('claude-haiku-5-5');
		expect(models.resolvePreparedTaskModel({ model: MINI, taskModel: 'claude-retired' })).toBe(
			'claude-sonnet-5-5'
		);
	});

	test('reports what a model can take', () => {
		cache.replaceCatalog([entry({ supportsImages: false })]);
		expect(models.modelSupport('claude-haiku-5-5')).toEqual({
			images: true,
			tools: true,
			contextLength: null
		});
		expect(models.modelSupport(FLASH)).toEqual({
			images: false,
			tools: true,
			contextLength: 1_048_576
		});
		expect(models.modelSupport('openrouter:not/added')).toEqual({
			images: false,
			tools: false,
			contextLength: null
		});
	});

	test('a model is usable with its provider key and, for OpenRouter, while enabled', () => {
		cache.replaceCatalog([entry(), entry({ id: MINI, enabled: false })]);
		expect(models.isModelUsable('claude-haiku-5-5', true)).toBe(true);
		expect(models.isModelUsable('claude-haiku-5-5', false)).toBe(false);
		expect(models.isModelUsable(FLASH, false)).toBe(true);
		expect(models.isModelUsable(MINI, true)).toBe(false);
		expect(models.isModelUsable('openrouter:not/added', true)).toBe(false);
		h.openrouter = { apiKey: undefined };
		expect(models.isModelUsable(FLASH, true)).toBe(false);
	});

	test('an OpenRouter model gets no web tools, whatever the web research option', () => {
		expect(models.taskServerTools(FLASH)).toEqual([]);
		expect(models.taskServerTools(FLASH, true)).toEqual([]);
		expect(models.taskServerTools('claude-opus-5-5').length).toBeGreaterThan(0);
	});
});

describe('pricing with the catalog', () => {
	test('prices a catalog model with its stored prices', () => {
		cache.replaceCatalog([entry()]);
		expect(pricing.pricingFor(FLASH)).toEqual({
			input: 0.3,
			output: 2.5,
			cacheRead: 0.075,
			cacheWrite: 0.3833
		});
		expect(
			pricing.priceUsage(FLASH, {
				input_tokens: 1_000_000,
				output_tokens: 100_000,
				cache_read_input_tokens: 1_000_000,
				cache_creation_input_tokens: 0
			})
		).toBe(0.3 + 0.25 + 0.075);
	});

	test('an OpenRouter model missing from the catalog is priced at the most expensive row', () => {
		expect(pricing.pricingFor('openrouter:not/added')).toEqual(
			pricing.pricingFor('claude-from-the-future')
		);
	});

	test('reserves input at the higher of the input and cache write prices', () => {
		cache.replaceCatalog([
			entry({ pricing: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 0.5 } })
		]);
		expect(pricing.maxCallCostUsd(FLASH, 1_000_000, 0)).toBe(1);
		cache.replaceCatalog([
			entry({ pricing: { input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 } })
		]);
		expect(pricing.maxCallCostUsd(FLASH, 1_000_000, 1_000_000)).toBe(5.25);
	});
});

describe('providers', () => {
	test('reads the provider and the provider model off our id', () => {
		expect(providers.providerOf(FLASH)).toBe('openrouter');
		expect(providers.providerOf('claude-opus-5-5')).toBe('anthropic');
		expect(providers.providerModelOf(FLASH)).toBe('google/gemini-2.5-flash');
		expect(providers.providerModelOf('claude-opus-5-5')).toBe('claude-opus-5-5');
		expect(providers.openRouterModelId('openai/gpt-5-mini')).toBe('openrouter:openai/gpt-5-mini');
		expect(providers.modelProviderValues).toEqual(['anthropic', 'openrouter']);
	});

	test('knows whether OpenRouter has a key', () => {
		expect(providers.openRouterApiKey()).toBe('sk-or-test');
		expect(providers.isOpenRouterConfigured()).toBe(true);
		h.openrouter = { apiKey: undefined };
		expect(providers.isOpenRouterConfigured()).toBe(false);
	});

	test.each([
		['openai/gpt-5-mini', true],
		['meta-llama/llama-3.3-70b-instruct:free', true],
		['qwen/qwen3-235b-a22b-2507', true],
		['z-ai/glm-4.6', true],
		['openai/gpt-5-mini:online', false],
		['OpenAI/gpt-5', false],
		['gpt-5', false],
		['/gpt-5', false],
		['openai/', false],
		['a/b c', false],
		[`a/${'b'.repeat(200)}`, false]
	])('slug %s is valid: %s', (slug, valid) => {
		expect(ids.isOpenRouterSlug(slug)).toBe(valid);
		expect(ids.isOpenRouterModelId(`openrouter:${slug}`)).toBe(valid);
	});

	test('an id needs the openrouter prefix', () => {
		expect(ids.isOpenRouterModelId('openai/gpt-5-mini')).toBe(false);
		expect(ids.isOpenRouterModelId('claude-opus-5-5')).toBe(false);
	});
});

describe('long-prompt tiers of catalog models', () => {
	const tiered = row({
		longPromptAboveTokens: 200_000,
		longInputUsdPerMtok: 2.5,
		longOutputUsdPerMtok: 15,
		longCacheReadUsdPerMtok: 0.625,
		longCacheWriteUsdPerMtok: 1.625
	});

	test('maps the tier of a row, and none when a column is missing', () => {
		expect(catalog.toCatalogEntry(tiered as never).longPrompt).toEqual({
			aboveTokens: 200_000,
			input: 2.5,
			output: 15,
			cacheRead: 0.625,
			cacheWrite: 1.625
		});
		expect(
			catalog.toCatalogEntry({ ...tiered, longCacheWriteUsdPerMtok: null } as never)
		).not.toHaveProperty('longPrompt');
	});

	test('prices a call above the threshold at the tier, like the Anthropic table', () => {
		cache.replaceCatalog([catalog.toCatalogEntry(tiered as never)]);
		expect(pricing.pricingFor(FLASH, 200_000)).toMatchObject({ input: 0.3, output: 2.5 });
		expect(pricing.pricingFor(FLASH, 200_001)).toMatchObject({ input: 2.5, output: 15 });
		expect(
			pricing.priceUsage(FLASH, {
				input_tokens: 150_000,
				output_tokens: 1_000_000,
				cache_read_input_tokens: 60_000
			})
		).toBe(round(150_000 * 2.5e-6 + 15 + 60_000 * 0.625e-6));
		expect(pricing.maxCallCostUsd(FLASH, 100_000, 0)).toBe(round(100_000 * 0.3833e-6));
		expect(pricing.maxCallCostUsd(FLASH, 250_000, 0)).toBe(round(250_000 * 2.5e-6));
	});
});

function round(value: number) {
	return Math.round(value * 1e6) / 1e6;
}
