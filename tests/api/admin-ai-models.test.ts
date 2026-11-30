import { describe, test, expect, beforeEach, vi } from 'vitest';
import { expectResponseContract } from '../helpers/contract';
import { adminEvent, ADMIN_USER } from '../helpers/admin';
import { ApiError } from '$lib/server/errors';

const MODEL_ID = 'openrouter:openai/gpt-4o';

const MODEL = {
	id: MODEL_ID,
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
	usedBy: 2,
	isDefault: false,
	pricesUpdatedAt: '2026-11-01T08:00:00.000Z',
	createdAt: '2026-11-01T08:00:00.000Z',
	updatedAt: '2026-11-02T09:30:00.000Z'
};

const LIST = {
	models: [MODEL, { ...MODEL, id: 'openrouter:google/gemini-2.5-flash', maxOutputTokens: null }],
	openRouterConfigured: true,
	minContextTokens: 76000
};

const listAiModels = vi.fn();
const addOpenRouterModel = vi.fn();
const updateAiModel = vi.fn();
const deleteAiModel = vi.fn();
const refreshAiModel = vi.fn();

const DB = { marker: 'db' };

vi.mock('$lib/server/db', () => ({ getDB: () => DB }));
vi.mock('$lib/server/admin/ai-models', () => ({
	listAiModels: (...args: unknown[]) => listAiModels(...args),
	addOpenRouterModel: (...args: unknown[]) => addOpenRouterModel(...args),
	updateAiModel: (...args: unknown[]) => updateAiModel(...args),
	deleteAiModel: (...args: unknown[]) => deleteAiModel(...args),
	refreshAiModel: (...args: unknown[]) => refreshAiModel(...args)
}));

const modelsModule = await import('../../src/routes/api/admin/ai-models/+server');
const refreshModule = await import('../../src/routes/api/admin/ai-models/refresh/+server');

const notAdmins = ['user', 'bearer-admin', 'anonymous'] as const;

const ACTOR = { userId: ADMIN_USER.id, label: ADMIN_USER.email };

const send = (method: string, body: unknown, as: Parameters<typeof adminEvent>[0] = {}) =>
	adminEvent({ method, body: body as never, ...as });

const expectNoServiceCalls = () => {
	for (const service of [
		listAiModels,
		addOpenRouterModel,
		updateAiModel,
		deleteAiModel,
		refreshAiModel
	]) {
		expect(service).not.toHaveBeenCalled();
	}
};

beforeEach(() => {
	vi.clearAllMocks();
	listAiModels.mockResolvedValue(LIST);
	addOpenRouterModel.mockResolvedValue(MODEL);
	updateAiModel.mockResolvedValue(MODEL);
	deleteAiModel.mockResolvedValue(undefined);
	refreshAiModel.mockResolvedValue(MODEL);
});

describe('GET /api/admin/ai-models', () => {
	test.each(notAdmins)('is a 404 for %s and never reaches the service', async (as) => {
		const response = await modelsModule.GET(adminEvent({ as }));
		await expectResponseContract('GET', '/api/admin/ai-models', response);
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: 'Not found' });
		expectNoServiceCalls();
	});

	test('lists the catalog', async () => {
		const response = await modelsModule.GET(adminEvent());
		await expectResponseContract('GET', '/api/admin/ai-models', response);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual(LIST);
		expect(listAiModels).toHaveBeenCalledWith(DB);
	});
});

describe('POST /api/admin/ai-models', () => {
	test.each(notAdmins)('is a 404 for %s and adds nothing', async (as) => {
		const response = await modelsModule.POST(
			send('POST', { slug: 'openai/gpt-4o' }, { as }) as never
		);
		await expectResponseContract('POST', '/api/admin/ai-models', response);
		expect(response.status).toBe(404);
		expectNoServiceCalls();
	});

	test('adds a model and answers 201 with it', async () => {
		const response = await modelsModule.POST(send('POST', { slug: 'openai/gpt-4o' }));
		await expectResponseContract('POST', '/api/admin/ai-models', response);
		expect(response.status).toBe(201);
		expect(await response.json()).toEqual({ model: MODEL });
		expect(addOpenRouterModel).toHaveBeenCalledWith(DB, ACTOR, 'openai/gpt-4o');
	});

	test('trims the slug', async () => {
		const response = await modelsModule.POST(send('POST', { slug: '  openai/gpt-4o  ' }));
		await expectResponseContract('POST', '/api/admin/ai-models', response);
		expect(response.status).toBe(201);
		expect(addOpenRouterModel).toHaveBeenCalledWith(DB, ACTOR, 'openai/gpt-4o');
	});

	test('accepts a variant slug', async () => {
		const response = await modelsModule.POST(
			send('POST', { slug: 'meta-llama/llama-3.3-70b-instruct:free' })
		);
		await expectResponseContract('POST', '/api/admin/ai-models', response);
		expect(response.status).toBe(201);
		expect(addOpenRouterModel).toHaveBeenCalledWith(
			DB,
			ACTOR,
			'meta-llama/llama-3.3-70b-instruct:free'
		);
	});

	test.each([
		['an id without an author', { slug: 'gpt-4o' }],
		['the :online variant', { slug: 'openai/gpt-4o:online' }],
		['an uppercase slug', { slug: 'OpenAI/GPT-4o' }],
		['an empty slug', { slug: '' }],
		['a catalog id instead of a slug', { slug: 'openrouter:openai/gpt-4o' }],
		['a slug that is not a string', { slug: 42 }],
		['a missing slug', {}]
	])('rejects %s with 400', async (_name, body) => {
		const response = await modelsModule.POST(send('POST', body));
		// Not asserted: details is ZodError#format()'s recursive tree, which validationErrorResponseSchema can't describe without oasdiff flagging a breaking change (see shared.ts).
		expect(response.status).toBe(400);
		expect((await response.json()).error).toBe('Validation failed');
		expect(addOpenRouterModel).not.toHaveBeenCalled();
	});

	test('rejects a body that is not JSON with 400', async () => {
		const event = adminEvent({ method: 'POST' });
		const response = await modelsModule.POST({
			...event,
			request: new Request('http://localhost:5173/api/admin/ai-models', {
				method: 'POST',
				body: '{nope'
			})
		} as never);
		await expectResponseContract('POST', '/api/admin/ai-models', response);
		expect(response.status).toBe(400);
		expect(addOpenRouterModel).not.toHaveBeenCalled();
	});

	test.each([
		[400, 'This model does not support tool use'],
		[409, 'This model is already in the catalog'],
		[502, 'OpenRouter could not be reached']
	])('passes the service status %s through', async (status, message) => {
		addOpenRouterModel.mockRejectedValue(new ApiError(status, message));
		const response = await modelsModule.POST(send('POST', { slug: 'openai/gpt-4o' }));
		await expectResponseContract('POST', '/api/admin/ai-models', response);
		expect(response.status).toBe(status);
		expect(await response.json()).toEqual({ error: message });
	});
});

describe('PATCH /api/admin/ai-models', () => {
	test.each(notAdmins)('is a 404 for %s and changes nothing', async (as) => {
		const response = await modelsModule.PATCH(
			send('PATCH', { id: MODEL_ID, enabled: false }, { as }) as never
		);
		await expectResponseContract('PATCH', '/api/admin/ai-models', response);
		expect(response.status).toBe(404);
		expectNoServiceCalls();
	});

	test('disables a model', async () => {
		updateAiModel.mockResolvedValue({ ...MODEL, enabled: false });
		const response = await modelsModule.PATCH(send('PATCH', { id: MODEL_ID, enabled: false }));
		await expectResponseContract('PATCH', '/api/admin/ai-models', response);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ model: { ...MODEL, enabled: false } });
		expect(updateAiModel).toHaveBeenCalledWith(DB, ACTOR, MODEL_ID, { enabled: false });
	});

	test('passes the id separately from the patch', async () => {
		const body = {
			id: MODEL_ID,
			enabled: true,
			label: '  Cheap GPT  ',
			inputUsdPerMtok: 0.075,
			outputUsdPerMtok: 0.3,
			cacheReadUsdPerMtok: 0,
			cacheWriteUsdPerMtok: 10_000
		};
		const response = await modelsModule.PATCH(send('PATCH', body));
		await expectResponseContract('PATCH', '/api/admin/ai-models', response);
		expect(response.status).toBe(200);
		expect(updateAiModel).toHaveBeenCalledWith(DB, ACTOR, MODEL_ID, {
			enabled: true,
			label: 'Cheap GPT',
			inputUsdPerMtok: 0.075,
			outputUsdPerMtok: 0.3,
			cacheReadUsdPerMtok: 0,
			cacheWriteUsdPerMtok: 10_000
		});
	});

	test.each([
		['no field to change', { id: MODEL_ID }],
		['a missing id', { enabled: false }],
		['an id that is not a catalog id', { id: 'claude-opus-5-5', enabled: false }],
		['an :online id', { id: 'openrouter:openai/gpt-4o:online', enabled: false }],
		['a negative price', { id: MODEL_ID, inputUsdPerMtok: -0.01 }],
		['a price above 10000', { id: MODEL_ID, outputUsdPerMtok: 10_001 }],
		['a price that is not a number', { id: MODEL_ID, cacheReadUsdPerMtok: '2.5' }],
		['a blank label', { id: MODEL_ID, label: '   ' }],
		['a label over 120 characters', { id: MODEL_ID, label: 'x'.repeat(121) }],
		['an enabled flag that is not a boolean', { id: MODEL_ID, enabled: 'yes' }]
	])('rejects %s with 400', async (_name, body) => {
		const response = await modelsModule.PATCH(send('PATCH', body));
		// Not asserted: details is ZodError#format()'s recursive tree, which validationErrorResponseSchema can't describe without oasdiff flagging a breaking change (see shared.ts).
		expect(response.status).toBe(400);
		expect((await response.json()).error).toBe('Validation failed');
		expect(updateAiModel).not.toHaveBeenCalled();
	});

	test('rejects a body that is not JSON with 400', async () => {
		const event = adminEvent({ method: 'PATCH' });
		const response = await modelsModule.PATCH({
			...event,
			request: new Request('http://localhost:5173/api/admin/ai-models', {
				method: 'PATCH',
				body: '{nope'
			})
		} as never);
		await expectResponseContract('PATCH', '/api/admin/ai-models', response);
		expect(response.status).toBe(400);
		expect(updateAiModel).not.toHaveBeenCalled();
	});

	test('passes a 404 for a model that is not in the catalog through', async () => {
		updateAiModel.mockRejectedValue(new ApiError(404, 'Model not found'));
		const response = await modelsModule.PATCH(send('PATCH', { id: MODEL_ID, enabled: false }));
		await expectResponseContract('PATCH', '/api/admin/ai-models', response);
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: 'Model not found' });
	});
});

describe('DELETE /api/admin/ai-models', () => {
	const remove = (id: string | null, as: Parameters<typeof adminEvent>[0] = {}) =>
		adminEvent({
			method: 'DELETE',
			url: 'http://localhost:5173/api/admin/ai-models',
			searchParams: id === null ? {} : { id },
			...as
		});

	test.each(notAdmins)('is a 404 for %s and deletes nothing', async (as) => {
		const response = await modelsModule.DELETE(remove(MODEL_ID, { as }));
		await expectResponseContract('DELETE', '/api/admin/ai-models', response);
		expect(response.status).toBe(404);
		expectNoServiceCalls();
	});

	test('deletes the model named in the query with 204', async () => {
		const response = await modelsModule.DELETE(remove(MODEL_ID));
		await expectResponseContract('DELETE', '/api/admin/ai-models', response);
		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(deleteAiModel).toHaveBeenCalledWith(DB, ACTOR, MODEL_ID);
	});

	test('reads an id with a variant', async () => {
		const response = await modelsModule.DELETE(
			remove('openrouter:meta-llama/llama-3.3-70b-instruct:free')
		);
		await expectResponseContract('DELETE', '/api/admin/ai-models', response);
		expect(response.status).toBe(204);
		expect(deleteAiModel).toHaveBeenCalledWith(
			DB,
			ACTOR,
			'openrouter:meta-llama/llama-3.3-70b-instruct:free'
		);
	});

	test.each([
		['no id', null],
		['an empty id', ''],
		['an Anthropic id', 'claude-opus-5-5'],
		['an id without the prefix', 'openai/gpt-4o'],
		['the :online variant', 'openrouter:openai/gpt-4o:online']
	])('rejects %s with 400', async (_name, id) => {
		const response = await modelsModule.DELETE(remove(id));
		// Not asserted: details is ZodError#format()'s recursive tree, which validationErrorResponseSchema can't describe without oasdiff flagging a breaking change (see shared.ts).
		expect(response.status).toBe(400);
		expect((await response.json()).error).toBe('Validation failed');
		expect(deleteAiModel).not.toHaveBeenCalled();
	});

	test.each([
		[404, 'Model not found'],
		[409, '2 user(s) still use this model'],
		[409, 'This model is the server default (CLAUDE_MODEL)']
	])('passes the service status %s through', async (status, message) => {
		deleteAiModel.mockRejectedValue(new ApiError(status, message));
		const response = await modelsModule.DELETE(remove(MODEL_ID));
		await expectResponseContract('DELETE', '/api/admin/ai-models', response);
		expect(response.status).toBe(status);
		expect(await response.json()).toEqual({ error: message });
	});
});

describe('POST /api/admin/ai-models/refresh', () => {
	test.each(notAdmins)('is a 404 for %s and refreshes nothing', async (as) => {
		const response = await refreshModule.POST(send('POST', { id: MODEL_ID }, { as }) as never);
		await expectResponseContract('POST', '/api/admin/ai-models/refresh', response);
		expect(response.status).toBe(404);
		expectNoServiceCalls();
	});

	test('refreshes the model and answers 200 with it', async () => {
		const refreshed = { ...MODEL, label: 'OpenAI: GPT-4o (new)', pricesOverridden: false };
		refreshAiModel.mockResolvedValue(refreshed);
		const response = await refreshModule.POST(send('POST', { id: MODEL_ID }));
		await expectResponseContract('POST', '/api/admin/ai-models/refresh', response);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ model: refreshed });
		expect(refreshAiModel).toHaveBeenCalledWith(DB, ACTOR, MODEL_ID);
	});

	test.each([
		['a missing id', {}],
		['an id that is not a catalog id', { id: 'claude-opus-5-5' }],
		['a bare slug', { id: 'openai/gpt-4o' }],
		['an id that is not a string', { id: 7 }]
	])('rejects %s with 400', async (_name, body) => {
		const response = await refreshModule.POST(send('POST', body));
		// Not asserted: details is ZodError#format()'s recursive tree, which validationErrorResponseSchema can't describe without oasdiff flagging a breaking change (see shared.ts).
		expect(response.status).toBe(400);
		expect((await response.json()).error).toBe('Validation failed');
		expect(refreshAiModel).not.toHaveBeenCalled();
	});

	test('rejects a body that is not JSON with 400', async () => {
		const event = adminEvent({ method: 'POST' });
		const response = await refreshModule.POST({
			...event,
			request: new Request('http://localhost:5173/api/admin/ai-models/refresh', {
				method: 'POST',
				body: '{nope'
			})
		} as never);
		await expectResponseContract('POST', '/api/admin/ai-models/refresh', response);
		expect(response.status).toBe(400);
		expect(refreshAiModel).not.toHaveBeenCalled();
	});

	test.each([
		[404, 'Model not found'],
		[409, 'This model does not support tool use; the stored model was left unchanged'],
		[502, 'OpenRouter could not be reached']
	])('passes the service status %s through', async (status, message) => {
		refreshAiModel.mockRejectedValue(new ApiError(status, message));
		const response = await refreshModule.POST(send('POST', { id: MODEL_ID }));
		await expectResponseContract('POST', '/api/admin/ai-models/refresh', response);
		expect(response.status).toBe(status);
		expect(await response.json()).toEqual({ error: message });
	});
});
