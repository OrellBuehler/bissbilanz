import { afterEach, describe, expect, test, vi } from 'vitest';
import {
	AdminRequestError,
	createAiModel,
	deleteAiModel,
	fetchAiModels,
	refreshAiModel,
	updateAiModel
} from '$lib/components/admin/admin-api';
import {
	formatPrice,
	formatTokens,
	groupByProvider,
	modelProviderLabel,
	parsePriceInput
} from '$lib/components/admin/format';

vi.hoisted(() => {
	const NativeRequest = Request;
	globalThis.Request = class extends NativeRequest {
		constructor(input: RequestInfo | URL, init?: RequestInit) {
			super(
				typeof input === 'string' && input.startsWith('/') ? `http://localhost${input}` : input,
				init
			);
		}
	} as typeof Request;
});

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

const LIST = { models: [MODEL], openRouterConfigured: true, minContextTokens: 76000 };

const requests: Request[] = [];

function mockFetch(status: number, body?: unknown) {
	requests.length = 0;
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: Request) => {
			requests.push(input);
			if (body === undefined) return new Response(null, { status });
			return new Response(JSON.stringify(body), {
				status,
				headers: { 'content-type': 'application/json' }
			});
		})
	);
}

const failureOf = async (promise: Promise<unknown>) => {
	try {
		await promise;
	} catch (error) {
		return error as AdminRequestError;
	}
	throw new Error('expected the request to fail');
};

afterEach(() => vi.unstubAllGlobals());

describe('fetchAiModels', () => {
	test('gets the catalog', async () => {
		mockFetch(200, LIST);
		expect(await fetchAiModels()).toEqual(LIST);
		expect(requests).toHaveLength(1);
		expect(requests[0].method).toBe('GET');
		expect(new URL(requests[0].url).pathname).toBe('/api/admin/ai-models');
		expect(new URL(requests[0].url).search).toBe('');
	});

	test('throws the server error with its status', async () => {
		mockFetch(404, { error: 'Not found' });
		const error = await failureOf(fetchAiModels());
		expect(error).toBeInstanceOf(AdminRequestError);
		expect(error.status).toBe(404);
		expect(error.message).toBe('Not found');
	});
});

describe('createAiModel', () => {
	test('posts the slug and returns the new model', async () => {
		mockFetch(201, { model: MODEL });
		expect(await createAiModel('openai/gpt-4o')).toEqual(MODEL);
		expect(requests[0].method).toBe('POST');
		expect(new URL(requests[0].url).pathname).toBe('/api/admin/ai-models');
		expect(requests[0].headers.get('content-type')).toContain('application/json');
		expect(await requests[0].json()).toEqual({ slug: 'openai/gpt-4o' });
	});

	test.each([
		[400, 'This model does not support tool use'],
		[409, 'This model is already in the catalog'],
		[502, 'OpenRouter could not be reached']
	])('throws the server error for a %s', async (status, message) => {
		mockFetch(status, { error: message });
		const error = await failureOf(createAiModel('openai/gpt-4o'));
		expect(error).toBeInstanceOf(AdminRequestError);
		expect(error.status).toBe(status);
		expect(error.message).toBe(message);
	});
});

describe('updateAiModel', () => {
	test('patches the model and returns it', async () => {
		const updated = { ...MODEL, enabled: false };
		mockFetch(200, { model: updated });
		expect(await updateAiModel({ id: MODEL_ID, enabled: false })).toEqual(updated);
		expect(requests[0].method).toBe('PATCH');
		expect(new URL(requests[0].url).pathname).toBe('/api/admin/ai-models');
		expect(await requests[0].json()).toEqual({ id: MODEL_ID, enabled: false });
	});

	test('sends prices and the label as given', async () => {
		const patch = {
			id: MODEL_ID,
			label: 'Cheap GPT',
			inputUsdPerMtok: 0.075,
			outputUsdPerMtok: 0.3,
			cacheReadUsdPerMtok: 0,
			cacheWriteUsdPerMtok: 0.075
		};
		mockFetch(200, { model: { ...MODEL, ...patch, pricesOverridden: true } });
		const model = await updateAiModel(patch);
		expect(await requests[0].json()).toEqual(patch);
		expect(model.pricesOverridden).toBe(true);
	});

	test('throws the server error with its status', async () => {
		mockFetch(400, { error: 'Validation failed' });
		const error = await failureOf(updateAiModel({ id: MODEL_ID }));
		expect(error).toBeInstanceOf(AdminRequestError);
		expect(error.status).toBe(400);
		expect(error.message).toBe('Validation failed');
	});
});

describe('refreshAiModel', () => {
	test('posts the id to the refresh route and returns the model', async () => {
		const refreshed = { ...MODEL, label: 'OpenAI: GPT-4o (new)' };
		mockFetch(200, { model: refreshed });
		expect(await refreshAiModel(MODEL_ID)).toEqual(refreshed);
		expect(requests[0].method).toBe('POST');
		expect(new URL(requests[0].url).pathname).toBe('/api/admin/ai-models/refresh');
		expect(await requests[0].json()).toEqual({ id: MODEL_ID });
	});

	test.each([
		[404, 'Model not found'],
		[409, 'This model does not support tool use; the stored model was left unchanged'],
		[502, 'OpenRouter could not be reached']
	])('throws the server error for a %s', async (status, message) => {
		mockFetch(status, { error: message });
		const error = await failureOf(refreshAiModel(MODEL_ID));
		expect(error).toBeInstanceOf(AdminRequestError);
		expect(error.status).toBe(status);
		expect(error.message).toBe(message);
	});
});

describe('deleteAiModel', () => {
	test('puts the id in the URL-encoded query string and resolves without a value', async () => {
		mockFetch(204);
		await expect(deleteAiModel(MODEL_ID)).resolves.toBeUndefined();
		expect(requests[0].method).toBe('DELETE');
		const url = new URL(requests[0].url);
		expect(url.pathname).toBe('/api/admin/ai-models');
		expect(url.search).toBe('?id=openrouter%3Aopenai%2Fgpt-4o');
		expect(url.searchParams.get('id')).toBe(MODEL_ID);
		expect(requests[0].body).toBeNull();
	});

	test('encodes a variant id', async () => {
		mockFetch(204);
		await deleteAiModel('openrouter:meta-llama/llama-3.3-70b-instruct:free');
		const url = new URL(requests[0].url);
		expect(url.search).toBe('?id=openrouter%3Ameta-llama%2Fllama-3.3-70b-instruct%3Afree');
		expect(url.searchParams.get('id')).toBe('openrouter:meta-llama/llama-3.3-70b-instruct:free');
	});

	test.each([
		[404, 'Model not found'],
		[409, '2 user(s) still use this model'],
		[409, 'This model is the server default (CLAUDE_MODEL)']
	])('throws the server error for a %s', async (status, message) => {
		mockFetch(status, { error: message });
		const error = await failureOf(deleteAiModel(MODEL_ID));
		expect(error).toBeInstanceOf(AdminRequestError);
		expect(error.status).toBe(status);
		expect(error.message).toBe(message);
	});

	test('keeps the status when the failure has no body', async () => {
		mockFetch(500);
		const error = await failureOf(deleteAiModel(MODEL_ID));
		expect(error).toBeInstanceOf(AdminRequestError);
		expect(error.status).toBe(500);
		expect(error.message).toBe('Admin request failed with status 500');
	});
});

describe('failures without a message', () => {
	test('fall back to the status', async () => {
		mockFetch(500, {});
		const error = await failureOf(refreshAiModel(MODEL_ID));
		expect(error).toBeInstanceOf(AdminRequestError);
		expect(error.status).toBe(500);
		expect(error.message).toBe('Admin request failed with status 500');
	});
});

describe('formatPrice', () => {
	test('keeps up to four decimals and at least two', () => {
		expect(formatPrice(0.075, 'en')).toBe('$0.075');
		expect(formatPrice(2.5, 'en')).toBe('$2.50');
		expect(formatPrice(0, 'en')).toBe('$0.00');
		expect(formatPrice(10, 'en')).toBe('$10.00');
		expect(formatPrice(0.3, 'en')).toBe('$0.30');
		expect(formatPrice(0.1234, 'en')).toBe('$0.1234');
		expect(formatPrice(1234.5, 'en')).toBe('$1,234.50');
	});

	test('rounds beyond four decimals', () => {
		expect(formatPrice(0.12345, 'en')).toBe('$0.1235');
		expect(formatPrice(0.00004, 'en')).toBe('$0.00');
		expect(formatPrice(0.00005, 'en')).toBe('$0.0001');
	});

	test('follows the locale', () => {
		expect(formatPrice(0.075, 'de').replace(/\s/g, ' ')).toBe('0,075 $');
		expect(formatPrice(2.5, 'de').replace(/\s/g, ' ')).toBe('2,50 $');
	});
});

describe('formatTokens', () => {
	test('groups the digits in the locale format', () => {
		expect(formatTokens(128000, 'en')).toBe('128,000');
		expect(formatTokens(76000, 'en')).toBe('76,000');
		expect(formatTokens(1_000_000, 'en')).toBe('1,000,000');
		expect(formatTokens(512, 'en')).toBe('512');
		expect(formatTokens(0, 'en')).toBe('0');
		expect(formatTokens(128000, 'de')).toBe('128.000');
	});
});

describe('parsePriceInput', () => {
	test.each([
		['0.075', 0.075],
		['2,5', 2.5],
		['2.5', 2.5],
		['0', 0],
		['10', 10],
		['  3  ', 3],
		['0,3', 0.3],
		['10000', 10_000],
		['10000.0', 10_000],
		['1.123456', 1.123456],
		['0.000001', 0.000001]
	])('reads %j as %s', (text, expected) => {
		expect(parsePriceInput(text)).toBe(expected);
	});

	test.each([
		['a negative price', '-1'],
		['letters', 'abc'],
		['a price above 10000', '10001'],
		['a price just above 10000', '10000.01'],
		['more than six decimals', '1.1234567'],
		['an empty string', ''],
		['blanks', '   '],
		['a trailing separator', '2.'],
		['a leading separator', '.5'],
		['two separators', '1,2,3'],
		['a mixed separator', '1.234,5'],
		['an exponent', '1e3'],
		['a currency sign', '$2.50'],
		['a plus sign', '+2']
	])('rejects %s', (_name, text) => {
		expect(parsePriceInput(text)).toBeNull();
	});
});

describe('groupByProvider', () => {
	test('groups models by provider in the order they come', () => {
		const models = [
			{ id: 'a', provider: 'anthropic' },
			{ id: 'b', provider: 'openrouter' },
			{ id: 'c', provider: 'anthropic' },
			{ id: 'd', provider: 'openrouter' },
			{ id: 'e', provider: 'anthropic' }
		];
		expect(groupByProvider(models)).toEqual([
			{
				provider: 'anthropic',
				models: [
					{ id: 'a', provider: 'anthropic' },
					{ id: 'c', provider: 'anthropic' },
					{ id: 'e', provider: 'anthropic' }
				]
			},
			{
				provider: 'openrouter',
				models: [
					{ id: 'b', provider: 'openrouter' },
					{ id: 'd', provider: 'openrouter' }
				]
			}
		]);
	});

	test('counts a missing provider as anthropic', () => {
		const models = [
			{ id: 'a' },
			{ id: 'b', provider: 'openrouter' },
			{ id: 'c', provider: undefined }
		];
		expect(groupByProvider(models)).toEqual([
			{ provider: 'anthropic', models: [{ id: 'a' }, { id: 'c', provider: undefined }] },
			{ provider: 'openrouter', models: [{ id: 'b', provider: 'openrouter' }] }
		]);
	});

	test('keeps the models themselves', () => {
		const model = { id: 'a', provider: 'openrouter' };
		expect(groupByProvider([model])[0].models[0]).toBe(model);
	});

	test('keeps an unknown provider as its own group', () => {
		expect(
			groupByProvider([{ id: 'a', provider: 'mistral' }]).map((group) => group.provider)
		).toEqual(['mistral']);
	});

	test('is empty without models', () => {
		expect(groupByProvider([])).toEqual([]);
	});
});

describe('modelProviderLabel', () => {
	test('names the known providers', () => {
		expect(modelProviderLabel('anthropic')).toBe('Anthropic');
		expect(modelProviderLabel('openrouter')).toBe('OpenRouter');
	});

	test('passes an unknown provider through', () => {
		expect(modelProviderLabel('mistral')).toBe('mistral');
		expect(modelProviderLabel('')).toBe('');
		expect(modelProviderLabel('OpenRouter')).toBe('OpenRouter');
	});
});
