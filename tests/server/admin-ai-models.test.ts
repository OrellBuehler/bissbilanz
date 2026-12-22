import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../helpers/mock-db';
import { ApiError } from '$lib/server/errors';
import { adminAuditLog, aiModels, claudeAccess } from '$lib/server/schema';
import { MIN_CONTEXT_TOKENS } from '$lib/server/claude/openrouter-models';

const h = vi.hoisted(() => ({
	invalidateModelCatalog: vi.fn(),
	openrouter: { apiKey: undefined as string | undefined },
	config: { model: 'claude-sonnet-5-5' },
	defaults: undefined as string[] | undefined
}));

const { db, queueResults, reset, getCalls } = createMockDB();

vi.mock('$lib/server/claude/catalog', () => ({
	invalidateModelCatalog: h.invalidateModelCatalog
}));
vi.mock('$lib/server/claude/config', () => ({ claudeConfig: () => h.config }));
vi.mock('$lib/server/claude/default-models', () => ({
	getDefaultModels: async () => h.defaults ?? [h.config.model]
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

const { addOpenRouterModel, deleteAiModel, listAiModels, refreshAiModel, updateAiModel } =
	await import('$lib/server/admin/ai-models');

const ADMIN = { userId: '10000000-0000-4000-8000-0000000000a1', label: 'admin@example.com' };
const ID = 'openrouter:openai/gpt-4o';

const GPT_4O = {
	id: 'openai/gpt-4o',
	canonical_slug: 'openai/gpt-4o',
	name: 'OpenAI: GPT-4o',
	context_length: 128000,
	architecture: {
		modality: 'text+image+file->text',
		input_modalities: ['text', 'image', 'file'],
		output_modalities: ['text'],
		tokenizer: 'GPT',
		instruct_type: null
	},
	pricing: {
		prompt: '0.0000025',
		completion: '0.00001',
		input_cache_read: '0.00000125'
	},
	top_provider: {
		context_length: 128000,
		max_completion_tokens: 16384,
		is_moderated: true
	},
	supported_parameters: [
		'max_tokens',
		'response_format',
		'structured_outputs',
		'tool_choice',
		'tools'
	],
	endpoints: ['/api/v1/chat/completions', '/api/v1/messages', '/api/v1/responses']
};

const CREATED_AT = new Date('2026-11-01T08:00:00.000Z');
const UPDATED_AT = new Date('2026-11-02T09:30:00.000Z');
const PRICES_AT = new Date('2026-11-01T08:00:00.000Z');

const row = (overrides: Record<string, unknown> = {}) => ({
	id: ID,
	provider: 'openrouter',
	providerModel: 'openai/gpt-4o',
	label: 'OpenAI: GPT-4o',
	inputUsdPerMtok: 2.5,
	outputUsdPerMtok: 10,
	cacheReadUsdPerMtok: 1.25,
	cacheWriteUsdPerMtok: 2.5,
	contextLength: 128000,
	maxOutputTokens: 16384,
	supportsTools: true,
	supportsImages: true,
	supportsReasoning: false,
	enabled: true,
	pricesOverridden: false,
	pricesUpdatedAt: PRICES_AT,
	createdAt: CREATED_AT,
	updatedAt: UPDATED_AT,
	...overrides
});

const fetcherFor = (...records: unknown[]) =>
	vi.fn(
		async () =>
			new Response(JSON.stringify({ data: records }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
	) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

const callsOf = (method: string) => getCalls().filter((call) => call.method === method);
const insertedTables = () => callsOf('insert').map((call) => call.args[0]);
const auditValues = () => callsOf('values').at(-1)!.args[0];

const commitFailure = new Error('commit failed');

const failingCommit = () =>
	({
		transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
			await callback(db);
			throw commitFailure;
		}
	}) as never;

beforeEach(() => {
	reset();
	h.invalidateModelCatalog.mockReset();
	h.openrouter.apiKey = undefined;
	h.config.model = 'claude-sonnet-5-5';
});

describe('listAiModels', () => {
	test('maps rows to views with their usage', async () => {
		h.openrouter.apiKey = 'sk-or-test-key';
		queueResults([
			[row(), row({ id: 'openrouter:google/gemini-2.5-flash', label: 'Gemini 2.5 Flash' })],
			[
				{ model: ID, count: '3' },
				{ model: 'openrouter:other/unlisted', count: '9' }
			]
		]);

		const result = await listAiModels(db as never);

		expect(result.openRouterConfigured).toBe(true);
		expect(result.minContextTokens).toBe(MIN_CONTEXT_TOKENS);
		expect(result.models).toHaveLength(2);
		expect(result.models[0]).toEqual({
			id: ID,
			provider: 'openrouter',
			providerModel: 'openai/gpt-4o',
			label: 'OpenAI: GPT-4o',
			inputUsdPerMtok: 2.5,
			outputUsdPerMtok: 10,
			cacheReadUsdPerMtok: 1.25,
			cacheWriteUsdPerMtok: 2.5,
			longPrompt: null,
			contextLength: 128000,
			maxOutputTokens: 16384,
			supportsTools: true,
			supportsImages: true,
			supportsReasoning: false,
			enabled: true,
			pricesOverridden: false,
			usedBy: 3,
			isDefault: false,
			pricesUpdatedAt: '2026-11-01T08:00:00.000Z',
			createdAt: '2026-11-01T08:00:00.000Z',
			updatedAt: '2026-11-02T09:30:00.000Z'
		});
		expect(result.models[1]).toMatchObject({
			id: 'openrouter:google/gemini-2.5-flash',
			usedBy: 0
		});
	});

	test('reports whether OpenRouter has an API key', async () => {
		queueResults([[], []]);
		expect((await listAiModels(db as never)).openRouterConfigured).toBe(false);
		queueResults([[], []]);
		h.openrouter.apiKey = 'sk-or-test-key';
		expect((await listAiModels(db as never)).openRouterConfigured).toBe(true);
	});

	test('marks the server default model', async () => {
		h.config.model = ID;
		queueResults([[row(), row({ id: 'openrouter:google/gemini-2.5-flash' })], []]);
		const { models } = await listAiModels(db as never);
		expect(models.map((model) => model.isDefault)).toEqual([true, false]);
	});

	test('is empty without models', async () => {
		queueResults([[], []]);
		const result = await listAiModels(db as never);
		expect(result.models).toEqual([]);
		expect(result.minContextTokens).toBe(MIN_CONTEXT_TOKENS);
	});

	test('reads the catalog ordered by provider and label, and counts usage in one query', async () => {
		queueResults([[], []]);
		await listAiModels(db as never);
		const methods = getCalls().map((call) => call.method);
		expect(methods).toContain('orderBy');
		expect(callsOf('orderBy')[0]!.args).toHaveLength(2);
		expect(callsOf('execute')).toHaveLength(1);
		expect(callsOf('from')[0]!.args[0]).toBe(aiModels);
	});
});

describe('addOpenRouterModel', () => {
	test('inserts the model OpenRouter lists and audits it', async () => {
		const created = row();
		queueResults([[created], []]);
		const fetcher = fetcherFor(GPT_4O);

		const view = await addOpenRouterModel(db as never, ADMIN, 'openai/gpt-4o', fetcher);

		expect(insertedTables()).toEqual([aiModels, adminAuditLog]);
		const [modelInsert, auditInsert] = callsOf('values');
		expect(modelInsert!.args[0]).toEqual({
			id: ID,
			provider: 'openrouter',
			providerModel: 'openai/gpt-4o',
			label: 'OpenAI: GPT-4o',
			inputUsdPerMtok: 2.5,
			outputUsdPerMtok: 10,
			cacheReadUsdPerMtok: 1.25,
			cacheWriteUsdPerMtok: 2.5,
			longPromptAboveTokens: null,
			longInputUsdPerMtok: null,
			longOutputUsdPerMtok: null,
			longCacheReadUsdPerMtok: null,
			longCacheWriteUsdPerMtok: null,
			contextLength: 128000,
			maxOutputTokens: 16384,
			supportsTools: true,
			supportsImages: true,
			supportsReasoning: false,
			enabled: true
		});
		expect(auditInsert!.args[0]).toEqual({
			actorUserId: ADMIN.userId,
			actorLabel: ADMIN.label,
			action: 'ai_model.create',
			targetUserId: null,
			before: null,
			after: {
				id: ID,
				label: 'OpenAI: GPT-4o',
				enabled: true,
				inputUsdPerMtok: 2.5,
				outputUsdPerMtok: 10,
				cacheReadUsdPerMtok: 1.25,
				cacheWriteUsdPerMtok: 2.5,
				pricesOverridden: false
			}
		});
		expect(callsOf('onConflictDoNothing')).toHaveLength(1);
		expect(callsOf('transaction')).toHaveLength(1);
		expect(h.invalidateModelCatalog).toHaveBeenCalledTimes(1);
		expect(view).toMatchObject({
			id: ID,
			provider: 'openrouter',
			providerModel: 'openai/gpt-4o',
			enabled: true,
			pricesOverridden: false,
			usedBy: 0,
			isDefault: false,
			createdAt: '2026-11-01T08:00:00.000Z'
		});
	});

	test('keys the model by the id OpenRouter lists, not the canonical slug typed', async () => {
		queueResults([[row()], []]);
		const dated = { ...GPT_4O, canonical_slug: 'openai/gpt-4o-2024-08-06' };
		await addOpenRouterModel(db as never, ADMIN, 'openai/gpt-4o-2024-08-06', fetcherFor(dated));
		expect(callsOf('values')[0]!.args[0]).toMatchObject({
			id: 'openrouter:openai/gpt-4o',
			providerModel: 'openai/gpt-4o'
		});
	});

	test('looks the slug up on OpenRouter', async () => {
		queueResults([[row()], []]);
		const fetcher = fetcherFor(GPT_4O);
		await addOpenRouterModel(db as never, ADMIN, 'openai/gpt-4o', fetcher);
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect((fetcher as unknown as { mock: { calls: string[][] } }).mock.calls[0]![0]).toBe(
			'https://openrouter.ai/api/v1/models?limit=1000&offset=0'
		);
	});

	test('is a 409 when the model is already in the catalog', async () => {
		queueResults([[]]);
		const error = await addOpenRouterModel(
			db as never,
			ADMIN,
			'openai/gpt-4o',
			fetcherFor(GPT_4O)
		).catch((thrown: unknown) => thrown);

		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({ status: 409, message: 'This model is already in the catalog' });
		expect(insertedTables()).toEqual([aiModels]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('refuses a model that cannot call tools without writing anything', async () => {
		const noTools = { ...GPT_4O, supported_parameters: ['max_tokens'] };
		await expect(
			addOpenRouterModel(db as never, ADMIN, 'openai/gpt-4o', fetcherFor(noTools))
		).rejects.toMatchObject({ status: 400, message: 'This model does not support tool use' });
		expect(callsOf('transaction')).toEqual([]);
		expect(callsOf('insert')).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('refuses a model without a fixed price', async () => {
		const router = { ...GPT_4O, pricing: { prompt: '-1', completion: '-1' } };
		await expect(
			addOpenRouterModel(db as never, ADMIN, 'openai/gpt-4o', fetcherFor(router))
		).rejects.toMatchObject({ status: 400, message: 'This model has no fixed price per token' });
		expect(callsOf('insert')).toEqual([]);
	});

	test('refuses a slug OpenRouter does not list', async () => {
		await expect(
			addOpenRouterModel(db as never, ADMIN, 'openai/unknown', fetcherFor(GPT_4O))
		).rejects.toMatchObject({ status: 400, message: 'OpenRouter has no model with this id' });
		expect(callsOf('insert')).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('passes an unreachable OpenRouter through as a 502', async () => {
		const fetcher = vi.fn(async () => {
			throw new TypeError('fetch failed');
		}) as unknown as typeof fetch;
		await expect(
			addOpenRouterModel(db as never, ADMIN, 'openai/gpt-4o', fetcher)
		).rejects.toMatchObject({ status: 502, message: 'OpenRouter could not be reached' });
		expect(callsOf('insert')).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('does not invalidate the catalog when the transaction fails', async () => {
		queueResults([[row()], []]);
		await expect(
			addOpenRouterModel(failingCommit(), ADMIN, 'openai/gpt-4o', fetcherFor(GPT_4O))
		).rejects.toBe(commitFailure);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});
});

describe('updateAiModel', () => {
	const stored = row({ pricesOverridden: false });

	test('is a 404 for a model that is not in the catalog', async () => {
		queueResults([[]]);
		await expect(updateAiModel(db as never, ADMIN, ID, { enabled: false })).rejects.toMatchObject({
			status: 404,
			message: 'Model not found'
		});
		expect(callsOf('update')).toEqual([]);
		expect(insertedTables()).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('locks the row it reads', async () => {
		queueResults([[stored], [{ count: 0 }]]);
		await updateAiModel(db as never, ADMIN, ID, {});
		expect(callsOf('for')[0]!.args).toEqual(['update']);
	});

	test.each([
		['an empty patch', {}],
		['the current enabled flag', { enabled: true }],
		['the current label', { label: 'OpenAI: GPT-4o' }],
		['the current label with spaces around it', { label: '  OpenAI: GPT-4o  ' }],
		['a blank label', { label: '   ' }],
		[
			'the current prices',
			{ inputUsdPerMtok: 2.5, outputUsdPerMtok: 10, cacheReadUsdPerMtok: 1.25 }
		]
	])('writes and audits nothing for %s', async (_name, patch) => {
		queueResults([[stored], [{ count: 2 }]]);

		const view = await updateAiModel(db as never, ADMIN, ID, patch);

		expect(callsOf('update')).toEqual([]);
		expect(insertedTables()).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
		expect(view).toMatchObject({
			id: ID,
			label: 'OpenAI: GPT-4o',
			enabled: true,
			inputUsdPerMtok: 2.5,
			pricesOverridden: false,
			usedBy: 2,
			updatedAt: '2026-11-02T09:30:00.000Z'
		});
	});

	test('a price change marks the prices as typed and audits the before and after', async () => {
		const updated = row({
			inputUsdPerMtok: 3,
			pricesOverridden: true,
			updatedAt: new Date('2026-11-03T10:00:00.000Z')
		});
		queueResults([[stored], [{ count: 1 }], [updated], []]);

		const view = await updateAiModel(db as never, ADMIN, ID, { inputUsdPerMtok: 3 });

		const set = callsOf('set')[0]!.args[0];
		expect(set).toMatchObject({
			enabled: true,
			label: 'OpenAI: GPT-4o',
			inputUsdPerMtok: 3,
			outputUsdPerMtok: 10,
			cacheReadUsdPerMtok: 1.25,
			cacheWriteUsdPerMtok: 2.5,
			pricesOverridden: true
		});
		expect(set.pricesUpdatedAt).toBeInstanceOf(Date);
		expect(set.updatedAt).toBeInstanceOf(Date);
		expect(insertedTables()).toEqual([adminAuditLog]);
		expect(auditValues()).toEqual({
			actorUserId: ADMIN.userId,
			actorLabel: ADMIN.label,
			action: 'ai_model.update',
			targetUserId: null,
			before: {
				id: ID,
				label: 'OpenAI: GPT-4o',
				enabled: true,
				inputUsdPerMtok: 2.5,
				outputUsdPerMtok: 10,
				cacheReadUsdPerMtok: 1.25,
				cacheWriteUsdPerMtok: 2.5,
				pricesOverridden: false
			},
			after: {
				id: ID,
				label: 'OpenAI: GPT-4o',
				enabled: true,
				inputUsdPerMtok: 3,
				outputUsdPerMtok: 10,
				cacheReadUsdPerMtok: 1.25,
				cacheWriteUsdPerMtok: 2.5,
				pricesOverridden: true
			}
		});
		expect(h.invalidateModelCatalog).toHaveBeenCalledTimes(1);
		expect(view).toMatchObject({
			inputUsdPerMtok: 3,
			pricesOverridden: true,
			usedBy: 1,
			updatedAt: '2026-11-03T10:00:00.000Z'
		});
	});

	test.each([
		'inputUsdPerMtok',
		'outputUsdPerMtok',
		'cacheReadUsdPerMtok',
		'cacheWriteUsdPerMtok'
	] as const)('typing a new %s marks the prices as typed', async (field) => {
		queueResults([[stored], [{ count: 0 }], [row({ pricesOverridden: true })], []]);

		await updateAiModel(db as never, ADMIN, ID, { [field]: 7.5 });

		const set = callsOf('set')[0]!.args[0];
		expect(set[field]).toBe(7.5);
		expect(set.pricesOverridden).toBe(true);
	});

	test('a price of zero is a change', async () => {
		queueResults([[stored], [{ count: 0 }], [row({ inputUsdPerMtok: 0 })], []]);
		await updateAiModel(db as never, ADMIN, ID, { inputUsdPerMtok: 0 });
		const set = callsOf('set')[0]!.args[0];
		expect(set.inputUsdPerMtok).toBe(0);
		expect(set.pricesOverridden).toBe(true);
	});

	test('disabling audits an update and keeps the prices untouched', async () => {
		queueResults([[stored], [{ count: 4 }], [row({ enabled: false })], []]);

		const view = await updateAiModel(db as never, ADMIN, ID, { enabled: false });

		const set = callsOf('set')[0]!.args[0];
		expect(set).toMatchObject({ enabled: false, inputUsdPerMtok: 2.5, label: 'OpenAI: GPT-4o' });
		expect(set).not.toHaveProperty('pricesOverridden');
		expect(set).not.toHaveProperty('pricesUpdatedAt');
		expect(auditValues()).toMatchObject({
			action: 'ai_model.update',
			before: { enabled: true },
			after: { enabled: false }
		});
		expect(h.invalidateModelCatalog).toHaveBeenCalledTimes(1);
		expect(view).toMatchObject({ enabled: false, usedBy: 4 });
	});

	test('enabling a disabled model audits an update', async () => {
		queueResults([[row({ enabled: false })], [{ count: 0 }], [row({ enabled: true })], []]);
		await updateAiModel(db as never, ADMIN, ID, { enabled: true });
		expect(callsOf('set')[0]!.args[0]).toMatchObject({ enabled: true });
		expect(auditValues()).toMatchObject({
			action: 'ai_model.update',
			before: { enabled: false },
			after: { enabled: true }
		});
	});

	test('renaming stores the trimmed label', async () => {
		queueResults([[stored], [{ count: 0 }], [row({ label: 'GPT-4o (cheap)' })], []]);

		const view = await updateAiModel(db as never, ADMIN, ID, { label: '  GPT-4o (cheap)  ' });

		expect(callsOf('set')[0]!.args[0]).toMatchObject({ label: 'GPT-4o (cheap)' });
		expect(auditValues()).toMatchObject({
			action: 'ai_model.update',
			before: { label: 'OpenAI: GPT-4o' },
			after: { label: 'GPT-4o (cheap)' }
		});
		expect(h.invalidateModelCatalog).toHaveBeenCalledTimes(1);
		expect(view.label).toBe('GPT-4o (cheap)');
	});

	test('several fields in one patch are one write and one audit entry', async () => {
		queueResults([
			[stored],
			[{ count: 0 }],
			[row({ enabled: false, label: 'Renamed', outputUsdPerMtok: 12, pricesOverridden: true })],
			[]
		]);

		await updateAiModel(db as never, ADMIN, ID, {
			enabled: false,
			label: 'Renamed',
			outputUsdPerMtok: 12
		});

		expect(callsOf('update')).toHaveLength(1);
		expect(callsOf('set')).toHaveLength(1);
		expect(insertedTables()).toEqual([adminAuditLog]);
		expect(callsOf('set')[0]!.args[0]).toMatchObject({
			enabled: false,
			label: 'Renamed',
			outputUsdPerMtok: 12,
			pricesOverridden: true
		});
	});

	test('keeps typed prices flagged when only the label changes', async () => {
		queueResults([
			[row({ pricesOverridden: true, inputUsdPerMtok: 3 })],
			[{ count: 0 }],
			[row({ pricesOverridden: true, inputUsdPerMtok: 3, label: 'Renamed' })],
			[]
		]);

		const view = await updateAiModel(db as never, ADMIN, ID, { label: 'Renamed' });

		expect(callsOf('set')[0]!.args[0]).not.toHaveProperty('pricesOverridden');
		expect(view.pricesOverridden).toBe(true);
	});

	test('does not invalidate the catalog when the transaction fails', async () => {
		queueResults([[stored], [{ count: 0 }], [row({ enabled: false })], []]);
		await expect(updateAiModel(failingCommit(), ADMIN, ID, { enabled: false })).rejects.toBe(
			commitFailure
		);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('reports the server default on the returned view', async () => {
		h.config.model = ID;
		queueResults([[stored], [{ count: 0 }]]);
		expect((await updateAiModel(db as never, ADMIN, ID, {})).isDefault).toBe(true);
	});
});

describe('refreshAiModel', () => {
	const typed = row({ pricesOverridden: true, inputUsdPerMtok: 9, label: 'Old label' });

	test('is a 404 for a model that is not in the catalog', async () => {
		queueResults([[]]);
		const fetcher = fetcherFor(GPT_4O);
		await expect(refreshAiModel(db as never, ADMIN, ID, fetcher)).rejects.toMatchObject({
			status: 404,
			message: 'Model not found'
		});
		expect(fetcher).not.toHaveBeenCalled();
		expect(callsOf('update')).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('reloads label, prices and capabilities and clears the typed prices', async () => {
		const refreshed = row({ pricesOverridden: false });
		queueResults([[typed], [typed], [refreshed], [], [{ count: 2 }]]);
		const fetcher = fetcherFor(GPT_4O);

		const view = await refreshAiModel(db as never, ADMIN, ID, fetcher);

		expect((fetcher as unknown as { mock: { calls: string[][] } }).mock.calls).toHaveLength(1);
		const set = callsOf('set')[0]!.args[0];
		expect(set).toMatchObject({
			label: 'OpenAI: GPT-4o',
			inputUsdPerMtok: 2.5,
			outputUsdPerMtok: 10,
			cacheReadUsdPerMtok: 1.25,
			cacheWriteUsdPerMtok: 2.5,
			contextLength: 128000,
			maxOutputTokens: 16384,
			supportsTools: true,
			supportsImages: true,
			supportsReasoning: false,
			pricesOverridden: false
		});
		expect(set.pricesUpdatedAt).toBeInstanceOf(Date);
		expect(set.updatedAt).toBeInstanceOf(Date);
		expect(set).not.toHaveProperty('enabled');
		expect(insertedTables()).toEqual([adminAuditLog]);
		expect(auditValues()).toMatchObject({
			actorUserId: ADMIN.userId,
			actorLabel: ADMIN.label,
			action: 'ai_model.update',
			targetUserId: null,
			before: { label: 'Old label', inputUsdPerMtok: 9, pricesOverridden: true },
			after: { label: 'OpenAI: GPT-4o', inputUsdPerMtok: 2.5, pricesOverridden: false }
		});
		expect(h.invalidateModelCatalog).toHaveBeenCalledTimes(1);
		expect(view).toMatchObject({
			id: ID,
			label: 'OpenAI: GPT-4o',
			inputUsdPerMtok: 2.5,
			pricesOverridden: false,
			usedBy: 2
		});
	});

	test('looks the stored provider model up on OpenRouter', async () => {
		queueResults([[typed], [typed], [row()], [], [{ count: 0 }]]);
		const fetcher = fetcherFor(
			{ ...GPT_4O, id: 'openai/gpt-4o-mini', canonical_slug: 'openai/gpt-4o-mini' },
			GPT_4O
		);
		await refreshAiModel(db as never, ADMIN, ID, fetcher);
		expect(callsOf('set')[0]!.args[0]).toMatchObject({ label: 'OpenAI: GPT-4o' });
	});

	test('picks up what OpenRouter changed', async () => {
		queueResults([[row()], [row()], [row({ inputUsdPerMtok: 0.075 })], [], [{ count: 0 }]]);
		const cheaper = {
			...GPT_4O,
			name: 'OpenAI: GPT-4o (2026)',
			pricing: { prompt: '0.000000075', completion: '0.0000003' },
			supported_parameters: [...GPT_4O.supported_parameters, 'reasoning']
		};
		await refreshAiModel(db as never, ADMIN, ID, fetcherFor(cheaper));
		expect(callsOf('set')[0]!.args[0]).toMatchObject({
			label: 'OpenAI: GPT-4o (2026)',
			inputUsdPerMtok: 0.075,
			outputUsdPerMtok: 0.3,
			cacheReadUsdPerMtok: 0.075,
			cacheWriteUsdPerMtok: 0.075,
			supportsReasoning: true
		});
	});

	test('is a 409 that leaves the stored model alone when the model no longer qualifies', async () => {
		queueResults([[typed]]);
		const noTools = { ...GPT_4O, supported_parameters: ['max_tokens'] };

		const error = await refreshAiModel(db as never, ADMIN, ID, fetcherFor(noTools)).catch(
			(thrown: unknown) => thrown
		);

		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({
			status: 409,
			message: 'This model does not support tool use; the stored model was left unchanged'
		});
		expect(callsOf('transaction')).toEqual([]);
		expect(callsOf('update')).toEqual([]);
		expect(insertedTables()).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test.each([
		[
			'a context window that shrank',
			{ context_length: 32_000, top_provider: { context_length: 32_000 } },
			`The context window of this model is below ${MIN_CONTEXT_TOKENS} tokens, too small for the assistant`
		],
		[
			'a per-request fee',
			{ pricing: { prompt: '0.0000025', completion: '0.00001', request: '0.01' } },
			'This model charges per request, which the budget cannot price'
		],
		[
			'a dropped Messages API endpoint',
			{ endpoints: ['/api/v1/chat/completions'] },
			'OpenRouter does not serve this model on its Messages API'
		],
		[
			'a variable price',
			{ pricing: { prompt: '-1', completion: '-1' } },
			'This model has no fixed price per token'
		]
	])('is a 409 for %s', async (_name, overrides, reason) => {
		queueResults([[typed]]);
		await expect(
			refreshAiModel(db as never, ADMIN, ID, fetcherFor({ ...GPT_4O, ...overrides }))
		).rejects.toMatchObject({
			status: 409,
			message: `${reason}; the stored model was left unchanged`
		});
		expect(callsOf('update')).toEqual([]);
	});

	test('passes an unreachable OpenRouter through as a 502', async () => {
		queueResults([[typed]]);
		const fetcher = vi.fn(
			async () => new Response('down', { status: 503 })
		) as unknown as typeof fetch;
		await expect(refreshAiModel(db as never, ADMIN, ID, fetcher)).rejects.toMatchObject({
			status: 502,
			message: 'OpenRouter answered 503'
		});
		expect(callsOf('update')).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('is a 409 and changes nothing when OpenRouter no longer lists the model', async () => {
		queueResults([[typed]]);
		await expect(
			refreshAiModel(
				db as never,
				ADMIN,
				ID,
				fetcherFor({ ...GPT_4O, id: 'openai/other', canonical_slug: 'openai/other' })
			)
		).rejects.toMatchObject({
			status: 409,
			message: 'OpenRouter has no model with this id; the stored model was left unchanged'
		});
		expect(callsOf('update')).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('is a 404 when the model disappears while refreshing', async () => {
		queueResults([[typed], []]);
		await expect(refreshAiModel(db as never, ADMIN, ID, fetcherFor(GPT_4O))).rejects.toMatchObject({
			status: 404,
			message: 'Model not found'
		});
		expect(callsOf('update')).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});
});

describe('deleteAiModel', () => {
	const stored = row({ pricesOverridden: true, inputUsdPerMtok: 3 });

	test('is a 404 for a model that is not in the catalog', async () => {
		queueResults([[]]);
		await expect(deleteAiModel(db as never, ADMIN, ID)).rejects.toMatchObject({
			status: 404,
			message: 'Model not found'
		});
		expect(callsOf('delete')).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('is a 409 for the server default model', async () => {
		h.config.model = ID;
		queueResults([[stored]]);
		const error = await deleteAiModel(db as never, ADMIN, ID).catch((thrown: unknown) => thrown);
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({
			status: 409,
			message: 'This model is in the default list'
		});
		expect(callsOf('delete')).toEqual([]);
		expect(insertedTables()).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test.each([
		[1, [{ id: 'access-1' }]],
		[2, [{ id: 'access-1' }, { id: 'access-2' }]]
	])('is a 409 while %s user(s) still use the model', async (count, users) => {
		queueResults([[stored], users]);
		await expect(deleteAiModel(db as never, ADMIN, ID)).rejects.toMatchObject({
			status: 409,
			message: `${count} user(s) still use this model`
		});
		expect(callsOf('delete')).toEqual([]);
		expect(insertedTables()).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('looks for users in claude access and locks them', async () => {
		queueResults([[stored], []]);
		await deleteAiModel(db as never, ADMIN, ID);
		const froms = callsOf('from').map((call) => call.args[0]);
		expect(froms).toEqual([aiModels, claudeAccess]);
		expect(callsOf('for').map((call) => call.args)).toEqual([['update'], ['update']]);
	});

	test('deletes an unused model and audits it', async () => {
		queueResults([[stored], [], [], []]);

		await expect(deleteAiModel(db as never, ADMIN, ID)).resolves.toBeUndefined();

		expect(callsOf('delete').map((call) => call.args[0])).toEqual([aiModels]);
		expect(insertedTables()).toEqual([adminAuditLog]);
		expect(auditValues()).toEqual({
			actorUserId: ADMIN.userId,
			actorLabel: ADMIN.label,
			action: 'ai_model.delete',
			targetUserId: null,
			before: {
				id: ID,
				label: 'OpenAI: GPT-4o',
				enabled: true,
				inputUsdPerMtok: 3,
				outputUsdPerMtok: 10,
				cacheReadUsdPerMtok: 1.25,
				cacheWriteUsdPerMtok: 2.5,
				pricesOverridden: true
			},
			after: null
		});
		expect(h.invalidateModelCatalog).toHaveBeenCalledTimes(1);
	});

	test('deletes inside one transaction, the model first and the audit entry after it', async () => {
		queueResults([[stored], [], [], []]);
		await deleteAiModel(db as never, ADMIN, ID);
		const methods = getCalls().map((call) => call.method);
		expect(methods[0]).toBe('transaction');
		expect(callsOf('transaction')).toHaveLength(1);
		expect(methods.indexOf('delete')).toBeLessThan(methods.indexOf('insert'));
	});

	test('does not invalidate the catalog when the transaction fails', async () => {
		queueResults([[stored], [], [], []]);
		await expect(deleteAiModel(failingCommit(), ADMIN, ID)).rejects.toBe(commitFailure);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});
});

describe('the server default and long-prompt tiers', () => {
	test('refuses to disable the server default, like deleting it', async () => {
		h.config.model = ID;
		queueResults([[row()]]);
		await expect(updateAiModel(db as never, ADMIN, ID, { enabled: false })).rejects.toMatchObject({
			status: 409,
			message: 'This model is in the default list'
		});
		expect(callsOf('update')).toEqual([]);
		expect(h.invalidateModelCatalog).not.toHaveBeenCalled();
	});

	test('still reprices or renames the server default', async () => {
		h.config.model = ID;
		queueResults([[row()], [{ count: 0 }], [row({ label: 'Renamed' })], []]);
		const view = await updateAiModel(db as never, ADMIN, ID, { label: 'Renamed' });
		expect(view.label).toBe('Renamed');
		expect(view.isDefault).toBe(true);
	});

	test('stores the long-prompt tier OpenRouter lists and shows it', async () => {
		const tiered = {
			...GPT_4O,
			pricing: {
				...GPT_4O.pricing,
				overrides: [{ min_prompt_tokens: 128000, prompt: '0.000005', completion: '0.00002' }]
			}
		};
		const created = row({
			longPromptAboveTokens: 128000,
			longInputUsdPerMtok: 5,
			longOutputUsdPerMtok: 20,
			longCacheReadUsdPerMtok: 1.25,
			longCacheWriteUsdPerMtok: 2.5
		});
		queueResults([[created], []]);
		const view = await addOpenRouterModel(db as never, ADMIN, 'openai/gpt-4o', fetcherFor(tiered));
		expect(callsOf('values')[0]!.args[0]).toMatchObject({
			longPromptAboveTokens: 128000,
			longInputUsdPerMtok: 5,
			longOutputUsdPerMtok: 20,
			longCacheReadUsdPerMtok: 1.25,
			longCacheWriteUsdPerMtok: 2.5
		});
		expect(view.longPrompt).toEqual({
			aboveTokens: 128000,
			inputUsdPerMtok: 5,
			outputUsdPerMtok: 20,
			cacheReadUsdPerMtok: 1.25,
			cacheWriteUsdPerMtok: 2.5
		});
	});
});
