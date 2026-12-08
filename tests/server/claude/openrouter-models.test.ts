import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ApiError } from '$lib/server/errors';
import {
	MIN_CONTEXT_TOKENS,
	OPENROUTER_MODELS_URL,
	fetchOpenRouterModel,
	toModelInfo,
	type OpenRouterModelRecord
} from '$lib/server/claude/openrouter-models';

const h = vi.hoisted(() => ({
	openrouter: { apiKey: undefined as string | undefined }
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

const record = (overrides: object = {}): OpenRouterModelRecord =>
	({ ...GPT_4O, ...overrides }) as OpenRouterModelRecord;

const withPricing = (pricing: object) => record({ pricing: { ...GPT_4O.pricing, ...pricing } });

describe('toModelInfo', () => {
	test('reads the label, prices per million tokens and capabilities off the record', () => {
		expect(toModelInfo(record())).toEqual({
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
			supportsReasoning: false
		});
	});

	test.each([
		['0.0000025', 2.5],
		['0.000000075', 0.075],
		['0.00000015', 0.15],
		['0.000015', 15],
		['0', 0]
	])('converts the per-token price %s to %s per million tokens', (prompt, expected) => {
		expect(toModelInfo(withPricing({ prompt })).inputUsdPerMtok).toBe(expected);
	});

	test('accepts numeric prices', () => {
		const info = toModelInfo(withPricing({ prompt: 0.0000025, completion: 0.00001 }));
		expect(info.inputUsdPerMtok).toBe(2.5);
		expect(info.outputUsdPerMtok).toBe(10);
	});

	test('accepts a free model', () => {
		const info = toModelInfo(withPricing({ prompt: '0', completion: '0' }));
		expect(info).toMatchObject({
			inputUsdPerMtok: 0,
			outputUsdPerMtok: 0,
			cacheReadUsdPerMtok: 1.25,
			cacheWriteUsdPerMtok: 0
		});
	});

	test('reads explicit cache prices', () => {
		const info = toModelInfo(
			withPricing({ input_cache_read: '0.00000025', input_cache_write: '0.00000375' })
		);
		expect(info.cacheReadUsdPerMtok).toBe(0.25);
		expect(info.cacheWriteUsdPerMtok).toBe(3.75);
	});

	test('bills the cache at the input price when the record lists none', () => {
		const info = toModelInfo(record({ pricing: { prompt: '0.000003', completion: '0.000015' } }));
		expect(info.cacheReadUsdPerMtok).toBe(3);
		expect(info.cacheWriteUsdPerMtok).toBe(3);
	});

	test.each(['-1', 'abc', '', null])(
		'falls back to the input price for a cache price of %j',
		(value) => {
			const info = toModelInfo(withPricing({ input_cache_read: value, input_cache_write: value }));
			expect(info.cacheReadUsdPerMtok).toBe(2.5);
			expect(info.cacheWriteUsdPerMtok).toBe(2.5);
		}
	);

	test.each([
		['a negative prompt price (router models)', { prompt: '-1', completion: '-1' }],
		['a negative completion price', { completion: '-1' }],
		['a non-numeric prompt price', { prompt: 'free' }],
		['a non-numeric completion price', { completion: 'n/a' }],
		['an empty prompt price', { prompt: '' }],
		['a missing prompt price', { prompt: undefined }],
		['a missing completion price', { completion: null }]
	])('rejects %s', (_name, pricing) => {
		expect(() => toModelInfo(withPricing(pricing))).toThrow(
			expect.objectContaining({ status: 400, message: 'This model has no fixed price per token' })
		);
	});

	test('rejects a model that charges per request', () => {
		for (const request of ['0.01', 0.5]) {
			expect(() => toModelInfo(withPricing({ request }))).toThrow(
				expect.objectContaining({
					status: 400,
					message: 'This model charges per request, which the budget cannot price'
				})
			);
		}
	});

	test.each(['0', 0, null, undefined, ''])('accepts a request price of %j', (request) => {
		expect(toModelInfo(withPricing({ request })).inputUsdPerMtok).toBe(2.5);
	});

	test('rejects a model without tool support', () => {
		const error = (() => {
			try {
				toModelInfo(record({ supported_parameters: ['max_tokens', 'response_format'] }));
			} catch (thrown) {
				return thrown;
			}
		})();
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({ status: 400, message: 'This model does not support tool use' });
	});

	test.each([[null], [undefined], [[]]])('rejects supported_parameters %j', (supported) => {
		expect(() => toModelInfo(record({ supported_parameters: supported }))).toThrow(
			expect.objectContaining({ status: 400, message: 'This model does not support tool use' })
		);
	});

	test('rejects a model that is not served on the Messages API', () => {
		expect(() =>
			toModelInfo(record({ endpoints: ['/api/v1/chat/completions', '/api/v1/responses'] }))
		).toThrow(
			expect.objectContaining({
				status: 400,
				message: 'OpenRouter does not serve this model on its Messages API'
			})
		);
		expect(() => toModelInfo(record({ endpoints: [] }))).toThrow(
			expect.objectContaining({ status: 400 })
		);
	});

	test.each([[undefined], [null]])('accepts a record whose endpoints are %j', (endpoints) => {
		expect(toModelInfo(record({ endpoints })).supportsTools).toBe(true);
	});

	test('checks the price before the other requirements', () => {
		expect(() =>
			toModelInfo(
				record({
					pricing: { prompt: '-1', completion: '-1' },
					supported_parameters: [],
					context_length: 10
				})
			)
		).toThrow(expect.objectContaining({ message: 'This model has no fixed price per token' }));
	});

	describe('context window', () => {
		const tooSmall = expect.objectContaining({
			status: 400,
			message: `The context window of this model is below ${MIN_CONTEXT_TOKENS} tokens, too small for the assistant`
		});

		test('needs room for the first chat call and its answer', () => {
			expect(MIN_CONTEXT_TOKENS).toBe(78_000);
		});

		test('accepts exactly the minimum', () => {
			const info = toModelInfo(
				record({
					context_length: MIN_CONTEXT_TOKENS,
					top_provider: { context_length: MIN_CONTEXT_TOKENS }
				})
			);
			expect(info.contextLength).toBe(MIN_CONTEXT_TOKENS);
		});

		test('rejects one token below the minimum', () => {
			expect(() =>
				toModelInfo(
					record({
						context_length: MIN_CONTEXT_TOKENS - 1,
						top_provider: { context_length: MIN_CONTEXT_TOKENS - 1 }
					})
				)
			).toThrow(tooSmall);
		});

		test('uses the smaller of the model and provider windows', () => {
			expect(
				toModelInfo(record({ context_length: 200_000, top_provider: { context_length: 80_000 } }))
					.contextLength
			).toBe(80_000);
			expect(
				toModelInfo(record({ context_length: 90_000, top_provider: { context_length: 200_000 } }))
					.contextLength
			).toBe(90_000);
		});

		test('rejects a model whose provider window is too small even when the model window fits', () => {
			expect(() =>
				toModelInfo(record({ context_length: 200_000, top_provider: { context_length: 32_000 } }))
			).toThrow(expect.objectContaining({ status: 400 }));
		});

		test('falls back to the one window that is listed', () => {
			expect(
				toModelInfo(record({ context_length: null, top_provider: { context_length: 100_000 } }))
					.contextLength
			).toBe(100_000);
			expect(
				toModelInfo(record({ context_length: 100_000, top_provider: null })).contextLength
			).toBe(100_000);
		});

		test.each([
			['no window at all', { context_length: null, top_provider: null }],
			['a zero window', { context_length: 0, top_provider: { context_length: 0 } }]
		])('rejects %s', (_name, overrides) => {
			expect(() => toModelInfo(record(overrides))).toThrow(
				expect.objectContaining({ status: 400 })
			);
		});
	});

	describe('capabilities', () => {
		test('supportsImages follows the input modalities', () => {
			const modalities = (input_modalities: string[] | null | undefined) =>
				toModelInfo(record({ architecture: { input_modalities } })).supportsImages;
			expect(modalities(['text', 'image'])).toBe(true);
			expect(modalities(['text'])).toBe(false);
			expect(modalities(['text', 'file'])).toBe(false);
			expect(modalities(null)).toBe(false);
			expect(modalities(undefined)).toBe(false);
			expect(toModelInfo(record({ architecture: null })).supportsImages).toBe(false);
			expect(toModelInfo(record({ architecture: undefined })).supportsImages).toBe(false);
		});

		test.each(['reasoning', 'reasoning_effort'])('supportsReasoning with %s', (parameter) => {
			const info = toModelInfo(
				record({ supported_parameters: [...GPT_4O.supported_parameters, parameter] })
			);
			expect(info.supportsReasoning).toBe(true);
		});

		test('supportsReasoning is false for other parameters', () => {
			expect(
				toModelInfo(
					record({ supported_parameters: [...GPT_4O.supported_parameters, 'include_reasoning'] })
				).supportsReasoning
			).toBe(false);
		});

		test('maxOutputTokens is null when the provider lists none', () => {
			expect(
				toModelInfo(record({ top_provider: { context_length: 128000 } })).maxOutputTokens
			).toBeNull();
			expect(
				toModelInfo(
					record({ top_provider: { context_length: 128000, max_completion_tokens: null } })
				).maxOutputTokens
			).toBeNull();
			expect(
				toModelInfo(record({ top_provider: { context_length: 128000, max_completion_tokens: 0 } }))
					.maxOutputTokens
			).toBeNull();
		});

		test('maxOutputTokens keeps the provider limit', () => {
			expect(toModelInfo(record()).maxOutputTokens).toBe(16384);
		});
	});

	describe('label', () => {
		test('is the trimmed name', () => {
			expect(toModelInfo(record({ name: '  Google: Gemini 2.5 Flash ' })).label).toBe(
				'Google: Gemini 2.5 Flash'
			);
		});

		test.each([[undefined], [null], [''], ['   ']])('falls back to the id for name %j', (name) => {
			expect(toModelInfo(record({ name })).label).toBe('openai/gpt-4o');
		});
	});
});

const page = (items: unknown[], status = 200) =>
	new Response(JSON.stringify({ data: items }), {
		status,
		headers: { 'content-type': 'application/json' }
	});

const filler = (count: number, offset = 0) =>
	Array.from({ length: count }, (_, index) => ({
		id: `filler/model-${offset + index}`,
		canonical_slug: `filler/model-${offset + index}`
	}));

const stub = (...responses: (Response | Error)[]) => {
	const queue = [...responses];
	return vi.fn(async (..._args: unknown[]) => {
		const next = queue.shift();
		if (next === undefined) throw new Error('unexpected extra request');
		if (next instanceof Error) throw next;
		return next;
	});
};

const urlOf = (fetcher: ReturnType<typeof stub>, call: number) => fetcher.mock.calls[call]![0];

const thrown = async (promise: Promise<unknown>) => {
	try {
		await promise;
	} catch (error) {
		return error;
	}
	throw new Error('expected the promise to reject');
};

describe('fetchOpenRouterModel', () => {
	beforeEach(() => {
		h.openrouter.apiKey = undefined;
	});

	test('requests the models list from the public API', async () => {
		const fetcher = stub(page([GPT_4O]));
		await fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch);
		expect(urlOf(fetcher, 0)).toBe(`${OPENROUTER_MODELS_URL}?limit=1000&offset=0`);
		expect(OPENROUTER_MODELS_URL).toBe('https://openrouter.ai/api/v1/models');
		const init = fetcher.mock.calls[0]![1] as RequestInit;
		expect(init.signal).toBeInstanceOf(AbortSignal);
	});

	test('finds a model by its id', async () => {
		const other = { ...GPT_4O, id: 'openai/gpt-4o-mini', canonical_slug: 'openai/gpt-4o-mini' };
		const fetcher = stub(page([other, GPT_4O]));
		const found = await fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch);
		expect(found.id).toBe('openai/gpt-4o');
		expect(found.pricing.prompt).toBe('0.0000025');
		expect(found.supported_parameters).toContain('tools');
		expect(found.endpoints).toContain('/api/v1/messages');
	});

	test('finds a model by its canonical slug', async () => {
		const dated = { ...GPT_4O, id: 'openai/gpt-4o', canonical_slug: 'openai/gpt-4o-2024-08-06' };
		const fetcher = stub(page([dated]));
		const found = await fetchOpenRouterModel(
			'openai/gpt-4o-2024-08-06',
			fetcher as unknown as typeof fetch
		);
		expect(found.id).toBe('openai/gpt-4o');
		expect(found.canonical_slug).toBe('openai/gpt-4o-2024-08-06');
	});

	test('does not match a model on a prefix of its id', async () => {
		const fetcher = stub(page([GPT_4O]));
		const error = await thrown(
			fetchOpenRouterModel('openai/gpt', fetcher as unknown as typeof fetch)
		);
		expect(error).toMatchObject({ status: 400, message: 'OpenRouter has no model with this id' });
	});

	test('stops after a short page', async () => {
		const fetcher = stub(page(filler(999)));
		const error = await thrown(
			fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch)
		);
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({ status: 400, message: 'OpenRouter has no model with this id' });
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	test('stops after an empty page', async () => {
		const fetcher = stub(page([]));
		await expect(
			fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch)
		).rejects.toMatchObject({ status: 400 });
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	test('reads the next page when the first one is full and lacks the model', async () => {
		const fetcher = stub(page(filler(1000)), page([GPT_4O]));
		const found = await fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch);
		expect(found.id).toBe('openai/gpt-4o');
		expect(fetcher).toHaveBeenCalledTimes(2);
		expect(urlOf(fetcher, 0)).toBe(`${OPENROUTER_MODELS_URL}?limit=1000&offset=0`);
		expect(urlOf(fetcher, 1)).toBe(`${OPENROUTER_MODELS_URL}?limit=1000&offset=1000`);
	});

	test('does not read further once the model is found on a full page', async () => {
		const fetcher = stub(page([...filler(999), GPT_4O]));
		await fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch);
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	test('keeps paging while pages are full and gives up after five', async () => {
		const fetcher = stub(
			page(filler(1000, 0)),
			page(filler(1000, 1000)),
			page(filler(1000, 2000)),
			page(filler(1000, 3000)),
			page(filler(1000, 4000))
		);
		await expect(
			fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch)
		).rejects.toMatchObject({ status: 400, message: 'OpenRouter has no model with this id' });
		expect(fetcher).toHaveBeenCalledTimes(5);
		expect(urlOf(fetcher, 4)).toBe(`${OPENROUTER_MODELS_URL}?limit=1000&offset=4000`);
	});

	test('skips list entries that are not objects', async () => {
		const fetcher = stub(page([null, 'text', 7, GPT_4O]));
		const found = await fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch);
		expect(found.id).toBe('openai/gpt-4o');
	});

	describe('authorization', () => {
		test('sends no Authorization header without an API key', async () => {
			const fetcher = stub(page([GPT_4O]));
			await fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch);
			const init = fetcher.mock.calls[0]![1] as RequestInit;
			expect(init.headers).toEqual({});
			expect(init.headers).not.toHaveProperty('Authorization');
		});

		test('sends the configured API key as a bearer token', async () => {
			h.openrouter.apiKey = 'sk-or-test-key';
			const fetcher = stub(page([GPT_4O]));
			await fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch);
			const init = fetcher.mock.calls[0]![1] as RequestInit;
			expect(init.headers).toEqual({ Authorization: 'Bearer sk-or-test-key' });
		});

		test('sends the key on every page', async () => {
			h.openrouter.apiKey = 'sk-or-test-key';
			const fetcher = stub(page(filler(1000)), page([GPT_4O]));
			await fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch);
			for (const call of fetcher.mock.calls) {
				expect((call[1] as RequestInit).headers).toEqual({
					Authorization: 'Bearer sk-or-test-key'
				});
			}
		});
	});

	describe('upstream failures', () => {
		test('a non-ok status is a 502', async () => {
			const fetcher = stub(new Response('overloaded', { status: 503 }));
			const error = await thrown(
				fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch)
			);
			expect(error).toBeInstanceOf(ApiError);
			expect(error).toMatchObject({ status: 502, message: 'OpenRouter answered 503' });
		});

		test('a rejected request is a 502 that keeps its cause', async () => {
			const cause = new TypeError('fetch failed');
			const fetcher = stub(cause);
			const error = await thrown(
				fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch)
			);
			expect(error).toBeInstanceOf(ApiError);
			expect(error).toMatchObject({ status: 502, message: 'OpenRouter could not be reached' });
			expect((error as Error).cause).toBe(cause);
		});

		test('a body that is not JSON is a 502 that keeps its cause', async () => {
			const fetcher = stub(new Response('<html>bad gateway</html>', { status: 200 }));
			const error = await thrown(
				fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch)
			);
			expect(error).toMatchObject({ status: 502, message: 'OpenRouter could not be reached' });
			expect((error as Error).cause).toBeInstanceOf(SyntaxError);
		});

		test.each([
			['an object without data', {}],
			['a list that is not under data', [GPT_4O]],
			['data that is not a list', { data: 'nope' }],
			['a null body', null]
		])('%s is a 502', async (_name, body) => {
			const fetcher = stub(new Response(JSON.stringify(body), { status: 200 }));
			const error = await thrown(
				fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch)
			);
			expect(error).toBeInstanceOf(ApiError);
			expect(error).toMatchObject({
				status: 502,
				message: 'OpenRouter sent an unexpected model list'
			});
		});

		test('a failure on a later page is a 502', async () => {
			const fetcher = stub(page(filler(1000)), new Response('', { status: 429 }));
			await expect(
				fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch)
			).rejects.toMatchObject({ status: 502, message: 'OpenRouter answered 429' });
		});

		test('a matching record that fails the schema is a 502', async () => {
			const broken = { id: 'openai/gpt-4o', canonical_slug: 'openai/gpt-4o', name: 'GPT-4o' };
			const fetcher = stub(page([broken]));
			const error = await thrown(
				fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch)
			);
			expect(error).toBeInstanceOf(ApiError);
			expect(error).toMatchObject({
				status: 502,
				message: 'OpenRouter sent an unexpected model record'
			});
		});

		test.each([
			['a context length that is not a number', { context_length: 'large' }],
			['supported parameters that are not a list', { supported_parameters: 'tools' }],
			['a price that is not a string or number', { pricing: { prompt: true, completion: '0.1' } }]
		])('a matching record with %s is a 502', async (_name, overrides) => {
			const fetcher = stub(page([{ ...GPT_4O, ...overrides }]));
			await expect(
				fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch)
			).rejects.toMatchObject({ status: 502 });
		});

		test('a malformed record that does not match the slug is ignored', async () => {
			const fetcher = stub(page([{ id: 'other/model', pricing: 'free' }, GPT_4O]));
			const found = await fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch);
			expect(found.id).toBe('openai/gpt-4o');
		});
	});

	test('returns a record toModelInfo accepts', async () => {
		const fetcher = stub(page([GPT_4O]));
		const found = await fetchOpenRouterModel('openai/gpt-4o', fetcher as unknown as typeof fetch);
		expect(toModelInfo(found)).toMatchObject({ inputUsdPerMtok: 2.5, outputUsdPerMtok: 10 });
	});
});

const GEMINI_25_PRO = {
	id: 'google/gemini-2.5-pro',
	canonical_slug: 'google/gemini-2.5-pro',
	name: 'Google: Gemini 2.5 Pro',
	context_length: 1048576,
	architecture: {
		modality: 'text+image+file->text',
		input_modalities: ['text', 'image', 'file', 'audio'],
		output_modalities: ['text'],
		tokenizer: 'Gemini',
		instruct_type: null
	},
	pricing: {
		prompt: '0.00000125',
		completion: '0.00001',
		input_cache_read: '0.00000031',
		input_cache_write: '0.000001625',
		overrides: [
			{
				min_prompt_tokens: 200000,
				prompt: '0.0000025',
				completion: '0.000015',
				input_cache_read: '0.000000625'
			}
		]
	},
	top_provider: { context_length: 1048576, max_completion_tokens: 65536, is_moderated: false },
	supported_parameters: ['include_reasoning', 'max_tokens', 'reasoning', 'tool_choice', 'tools'],
	endpoints: ['/api/v1/chat/completions', '/api/v1/messages', '/api/v1/responses']
};

const tiered = (overrides: unknown[]) =>
	({
		...GEMINI_25_PRO,
		pricing: { ...GEMINI_25_PRO.pricing, overrides }
	}) as OpenRouterModelRecord;

describe('toModelInfo with price overrides', () => {
	test('stores a long-prompt tier, keeping the base price of every key it leaves out', () => {
		expect(toModelInfo(GEMINI_25_PRO as OpenRouterModelRecord)).toMatchObject({
			inputUsdPerMtok: 1.25,
			outputUsdPerMtok: 10,
			cacheReadUsdPerMtok: 0.31,
			cacheWriteUsdPerMtok: 1.625,
			longPrompt: {
				aboveTokens: 200000,
				inputUsdPerMtok: 2.5,
				outputUsdPerMtok: 15,
				cacheReadUsdPerMtok: 0.625,
				cacheWriteUsdPerMtok: 1.625
			},
			supportsReasoning: true
		});
	});

	test('has no tier without overrides', () => {
		expect(toModelInfo(tiered([])).longPrompt).toBeNull();
	});

	test.each([
		[
			'a price by time of day',
			[{ utc_start: '14:00', utc_end: '18:00', prompt: '0.0000025' }],
			'The price of this model changes with the time, which the budget cannot price'
		],
		[
			'a price by weekday',
			[{ utc_days: [0, 6], prompt: '0.000001' }],
			'The price of this model changes with the time, which the budget cannot price'
		],
		[
			'two long-prompt tiers',
			[
				{ min_prompt_tokens: 128000, prompt: '0.000002' },
				{ min_prompt_tokens: 200000, prompt: '0.000003' }
			],
			'This model has price tiers the budget cannot price'
		],
		[
			'an override without a threshold',
			[{ prompt: '0.000002' }],
			'This model has price tiers the budget cannot price'
		],
		[
			'a fractional threshold',
			[{ min_prompt_tokens: 1.5, prompt: '0.000002' }],
			'This model has price tiers the budget cannot price'
		]
	])('refuses %s', (_name, overrides, message) => {
		expect(() => toModelInfo(tiered(overrides))).toThrow(
			expect.objectContaining({ status: 400, message })
		);
	});
});
