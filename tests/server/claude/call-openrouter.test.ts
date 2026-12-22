import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import type { CatalogEntry } from '$lib/server/claude/catalog-cache';

const OPENROUTER_KEY = 'sk-or-v1-unit-test-secret';
const MODEL = 'openrouter:openai/gpt-5-mini';

const h = vi.hoisted(() => ({
	config: { model: 'claude-sonnet-5-5', effort: 'medium', configured: true },
	openrouter: { apiKey: 'sk-or-v1-unit-test-secret' as string | undefined },
	loadModelCatalog: vi.fn(async () => {})
}));
const sentry = vi.hoisted(() => ({
	captureException: vi.fn(),
	captureMessage: vi.fn(),
	addBreadcrumb: vi.fn(),
	logger: { info: vi.fn(), warn: vi.fn() }
}));
const budget = vi.hoisted(() => ({ reserveCall: vi.fn(), settleCall: vi.fn() }));

vi.mock('@sentry/sveltekit', () => sentry);
vi.mock('$lib/server/claude/budget', () => budget);
vi.mock('$lib/server/claude/catalog', () => ({ loadModelCatalog: h.loadModelCatalog }));
vi.mock('$lib/server/claude/config', () => ({
	claudeConfig: () => h.config,
	claudeApiKey: () => 'sk-ant-unit-test-secret',
	isClaudeConfigured: () => h.config.configured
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

const entry = (overrides: Partial<CatalogEntry> = {}): CatalogEntry => ({
	id: MODEL,
	providerModel: 'openai/gpt-5-mini',
	label: 'OpenAI: GPT-5 Mini',
	pricing: { input: 0.25, output: 2, cacheRead: 0.025, cacheWrite: 0.25 },
	contextLength: 400_000,
	maxOutputTokens: 128_000,
	supportsTools: true,
	supportsImages: false,
	supportsReasoning: true,
	enabled: true,
	...overrides
});

const tool: Anthropic.Tool = {
	name: 'complete_ai_task',
	description: 'Finish',
	strict: true,
	input_schema: {
		type: 'object',
		properties: { resultSummary: { type: 'string' } },
		required: ['resultSummary'],
		additionalProperties: false
	}
};

const params = {
	system: [{ type: 'text' as const, text: 'system' }],
	tools: [tool],
	messages: [{ role: 'user' as const, content: 'lunch' }]
};

const answer = (overrides: Record<string, unknown> = {}) => ({
	id: 'msg_or_1',
	type: 'message',
	role: 'assistant',
	model: 'openai/gpt-5-mini-2025-08-07',
	content: [
		{ type: 'tool_use', id: 'call_1', name: 'complete_ai_task', input: { resultSummary: 'ok' } }
	],
	stop_reason: 'tool_use',
	stop_sequence: null,
	usage: {
		input_tokens: 2000,
		output_tokens: 400,
		cache_read_input_tokens: 1000,
		cache_creation_input_tokens: 0,
		cost: 0.00131
	},
	...overrides
});

const sse = (events: Record<string, unknown>[]) =>
	`: OPENROUTER PROCESSING\n\n${events
		.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
		.join('')}`;

// OpenRouter reports a Messages stream's usage in message_delta, before message_stop
// (https://openrouter.ai/docs/api_reference/streaming); the cost comes with it.
const STREAMED_COST = 0.00915;

const streamOf = (
	startUsage: Record<string, unknown> = { input_tokens: 30_000, output_tokens: 1 },
	deltaUsage: Record<string, unknown> = {
		output_tokens: 50,
		cache_read_input_tokens: 20_000,
		cost: STREAMED_COST,
		is_byok: false
	}
) =>
	sse([
		{
			type: 'message_start',
			message: {
				id: 'msg_or_2',
				type: 'message',
				role: 'assistant',
				model: 'openai/gpt-5-mini',
				content: [],
				stop_reason: null,
				stop_sequence: null,
				usage: startUsage
			}
		},
		{ type: 'ping' },
		{
			type: 'content_block_start',
			index: 0,
			content_block: { type: 'thinking', thinking: '', signature: '' }
		},
		{ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Plan' } },
		{ type: 'content_block_stop', index: 0 },
		{ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
		{ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Hal' } },
		{ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'lo' } },
		{ type: 'content_block_stop', index: 1 },
		{
			type: 'message_delta',
			delta: { stop_reason: 'end_turn', stop_sequence: null },
			usage: deltaUsage
		},
		{ type: 'message_stop' }
	]);

const streamBody = streamOf();

const streamResponse = (body: string) =>
	new Response(body, {
		headers: { 'content-type': 'text/event-stream', 'x-generation-id': 'gen-stream' }
	});

const load = async () => {
	vi.resetModules();
	const mod = await import('$lib/server/claude/call');
	const cache = await import('$lib/server/claude/catalog-cache');
	cache.replaceCatalog([entry()]);
	return { mod, cache };
};

const call = (mod: typeof import('$lib/server/claude/call'), extra: Record<string, unknown> = {}) =>
	mod.callClaude({
		userId: 'u1',
		feature: 'ai_task',
		model: MODEL,
		aiTaskId: 't1',
		params,
		imageCount: 0,
		...extra
	});

const sentBody = (fetchMock: ReturnType<typeof vi.fn>, index = 0) =>
	JSON.parse(String((fetchMock.mock.calls[index] as unknown as [string, RequestInit])[1].body));

beforeEach(() => {
	h.config.configured = true;
	h.openrouter = { apiKey: OPENROUTER_KEY };
	h.loadModelCatalog.mockClear();
	budget.reserveCall.mockReset().mockResolvedValue('usage-1');
	budget.settleCall.mockReset().mockResolvedValue(undefined);
	for (const fn of [
		sentry.captureException,
		sentry.captureMessage,
		sentry.addBreadcrumb,
		sentry.logger.info
	])
		fn.mockReset();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('callClaude with an OpenRouter model', () => {
	test("sends the translated request to OpenRouter's Messages API with the OpenRouter key", async () => {
		const fetchMock = vi.fn(async () =>
			Response.json(answer(), { headers: { 'x-generation-id': 'gen-abc' } })
		);
		vi.stubGlobal('fetch', fetchMock);
		const { mod } = await load();
		const response = await call(mod, { params: { ...params, container: 'container_1' } });

		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://openrouter.ai/api/v1/messages');
		const headers = new Headers(init.headers);
		expect(`${headers.get('authorization')} ${headers.get('x-api-key')}`).toContain(OPENROUTER_KEY);
		expect(JSON.stringify([...headers.entries()])).not.toContain('sk-ant-unit-test-secret');
		const body = sentBody(fetchMock);
		expect(body).toMatchObject({
			model: 'openai/gpt-5-mini',
			max_tokens: 16_000,
			output_config: { effort: 'medium' },
			provider: { data_collection: 'deny', max_price: { prompt: 0.250001, completion: 2.000002 } },
			messages: params.messages
		});
		expect(body).not.toHaveProperty('container');
		expect(body.tools).toEqual([
			{ name: 'complete_ai_task', description: 'Finish', input_schema: tool.input_schema }
		]);
		expect(h.loadModelCatalog).toHaveBeenCalled();

		expect(response.model).toBe(MODEL);
		expect(response.content[0]).toMatchObject({ type: 'tool_use', id: 'call_1' });
		expect((response as { _request_id?: string })._request_id).toBe('gen-abc');
	});

	test('reserves with the catalog prices and settles at the cost OpenRouter reports', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json(answer(), { headers: { 'x-generation-id': 'gen-1' } }))
		);
		const { mod } = await load();
		const pricing = await import('$lib/server/claude/pricing');
		await call(mod);
		const reservation = budget.reserveCall.mock.calls[0]![0];
		expect(reservation).toMatchObject({ model: MODEL, feature: 'ai_task', aiTaskId: 't1' });
		expect(reservation.reservedUsd).toBe(
			pricing.maxCallCostUsd(MODEL, mod.estimateInputTokens(params, 0), 16_000)
		);
		expect(reservation.reservedUsd).toBeLessThan(
			pricing.maxCallCostUsd('claude-sonnet-5-5', mod.estimateInputTokens(params, 0), 16_000)
		);
		expect(budget.settleCall).toHaveBeenCalledWith('usage-1', {
			status: 'succeeded',
			model: MODEL,
			costUsd: 0.00131,
			inputTokens: 2000,
			outputTokens: 400,
			cacheReadInputTokens: 1000,
			cacheCreationInputTokens: 0,
			requestId: 'gen-1'
		});
		expect(sentry.logger.info).toHaveBeenCalledWith(
			'Claude call finished',
			expect.objectContaining({ provider: 'openrouter', requestedModel: MODEL, costUsd: 0.00131 })
		);
	});

	test('prices the tokens with the catalog when OpenRouter reports no cost', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				Response.json(answer({ usage: { input_tokens: 2000, output_tokens: 400 } }))
			)
		);
		const { mod } = await load();
		await call(mod);
		expect(budget.settleCall.mock.calls[0]![1].costUsd).toBe((2000 * 0.25 + 400 * 2) / 1e6);
	});

	test('streams the answer, reports text, blocks and activity, and keeps the generation id', async () => {
		const fetchMock = vi.fn(
			async () =>
				new Response(streamBody, {
					headers: { 'content-type': 'text/event-stream', 'x-generation-id': 'gen-stream' }
				})
		);
		vi.stubGlobal('fetch', fetchMock);
		const { mod } = await load();
		const deltas: string[] = [];
		const blocks: Anthropic.ContentBlock[] = [];
		const activity = vi.fn();
		const response = await call(mod, {
			feature: 'chat',
			chatConversationId: 'c1',
			maxTokens: 16_000,
			stream: {
				onText: (delta: string) => deltas.push(delta),
				onBlock: (block: Anthropic.ContentBlock) => blocks.push(block),
				onActivity: activity
			}
		});
		expect(sentBody(fetchMock)).toMatchObject({ stream: true, model: 'openai/gpt-5-mini' });
		expect(deltas).toEqual(['Hal', 'lo']);
		expect(blocks.map((block) => block.type)).toEqual(['thinking', 'text']);
		expect(activity).toHaveBeenCalled();
		expect(response.model).toBe(MODEL);
		expect(response.content[0]).toEqual({ type: 'thinking', thinking: 'Plan', signature: '' });
		expect((response as { _request_id?: string })._request_id).toBe('gen-stream');
		expect(budget.settleCall).toHaveBeenCalledWith(
			'usage-1',
			expect.objectContaining({
				status: 'succeeded',
				costUsd: STREAMED_COST,
				requestId: 'gen-stream'
			})
		);
	});

	test.each([
		[
			'only in message_delta',
			{ input_tokens: 30_000, output_tokens: 1 },
			{ output_tokens: 50, cost: 0.0123 },
			0.0123
		],
		[
			'as a zero in message_start and the real one in message_delta',
			{ input_tokens: 30_000, output_tokens: 1, cost: 0 },
			{ output_tokens: 50, cost: 0.0123 },
			0.0123
		],
		[
			'nowhere: the catalog prices apply',
			{ input_tokens: 30_000, output_tokens: 1 },
			{ output_tokens: 50 },
			(30_000 * 0.25 + 50 * 2) / 1e6
		],
		[
			'only as a zero in message_start: the catalog prices apply',
			{ input_tokens: 30_000, output_tokens: 1, cost: 0 },
			{ output_tokens: 50 },
			(30_000 * 0.25 + 50 * 2) / 1e6
		]
	])('settles a stream whose cost comes %s', async (_name, start, delta, costUsd) => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => streamResponse(streamOf(start, delta)))
		);
		const { mod } = await load();
		const response = await call(mod, { stream: {} });
		expect(budget.settleCall).toHaveBeenCalledWith(
			'usage-1',
			expect.objectContaining({ status: 'succeeded', costUsd, outputTokens: 50 })
		);
		expect(mod.responseCostUsd(response)).toBe(costUsd);
	});

	test('a provider refusal sent as an error is a free refusal, reported as a warning', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				Response.json(
					{
						type: 'error',
						error: {
							type: 'invalid_request_error',
							message: 'flagged: secret prompt',
							error_type: 'content_policy_violation'
						}
					},
					{ status: 403 }
				)
			)
		);
		const { mod } = await load();
		const error = await call(mod).catch((e: unknown) => e);
		expect(error).toMatchObject({ kind: 'invalid_request', topic: 'refusal', retryable: false });
		expect(JSON.stringify(error)).not.toContain('secret');
		expect(sentry.captureException).not.toHaveBeenCalled();
		expect(sentry.captureMessage).toHaveBeenCalledWith('Claude refused a request', {
			level: 'warning',
			tags: { model: MODEL, feature: 'ai_task', category: 'provider_block', provider: 'openrouter' }
		});
		expect(budget.settleCall.mock.calls[0]![1]).toMatchObject({ costUsd: 0 });
	});

	test('no provider within the routing rules is not retried and is reported', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				Response.json(
					{
						type: 'error',
						error: {
							type: 'api_error',
							message: 'No endpoints found matching your data policy and max price'
						}
					},
					{ status: 503 }
				)
			)
		);
		const { mod } = await load();
		await expect(call(mod)).rejects.toMatchObject({
			kind: 'no_provider',
			status: 503,
			retryable: false
		});
		expect(sentry.captureException).toHaveBeenCalledWith(
			expect.objectContaining({ kind: 'no_provider' }),
			{
				tags: { model: MODEL, provider: 'openrouter' },
				extra: {
					apiErrorType: 'api_error',
					apiErrorMessage: 'No endpoints found matching your data policy and max price'
				}
			}
		);
		expect(budget.settleCall.mock.calls[0]![1]).toMatchObject({
			costUsd: 0,
			errorCode: 'no_provider'
		});
	});

	test('a stream that breaks off before its end is billed as unknown', async () => {
		const cut = streamBody.slice(0, streamBody.indexOf('event: message_delta'));
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(cut, { headers: { 'content-type': 'text/event-stream' } }))
		);
		const { mod } = await load();
		await expect(call(mod, { stream: {} })).rejects.toMatchObject({
			name: 'ClaudeApiError',
			retryable: false
		});
		expect(budget.settleCall).toHaveBeenCalledWith(
			'usage-1',
			expect.objectContaining({ status: 'failed', errorCode: 'billing_unknown' })
		);
	});

	test('a mid-stream error event fails the call as billed and unknown', async () => {
		const body = `${streamBody.slice(0, streamBody.indexOf('event: content_block_start'))}event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'x', error_type: 'provider_overloaded' } })}\n\n`;
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(body, { headers: { 'content-type': 'text/event-stream' } }))
		);
		const { mod } = await load();
		await expect(call(mod, { stream: {} })).rejects.toMatchObject({
			kind: 'server',
			retryable: true
		});
		expect(budget.settleCall).toHaveBeenCalledWith(
			'usage-1',
			expect.objectContaining({ status: 'failed', errorCode: 'billing_unknown' })
		);
	});

	test('an error body after a 200 fails the call as billed and unknown', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				Response.json({
					type: 'error',
					error: { type: 'api_error', message: 'secret', error_type: 'provider_unavailable' }
				})
			)
		);
		const { mod } = await load();
		const error = await call(mod).catch((e: unknown) => e);
		expect(error).toMatchObject({ name: 'ClaudeApiError', kind: 'server' });
		expect(budget.settleCall).toHaveBeenCalledWith(
			'usage-1',
			expect.objectContaining({ status: 'failed', costUsd: expect.any(Number) })
		);
		expect(budget.settleCall.mock.calls[0]![1].errorCode).toBe('billing_unknown');
	});

	test('an empty account is credits_exhausted, free, and reported once with the provider', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				Response.json(
					{
						type: 'error',
						error: {
							type: 'billing_error',
							message: `${OPENROUTER_KEY} needs credits`,
							error_type: 'payment_required'
						},
						request_id: 'gen-402'
					},
					{ status: 402 }
				)
			)
		);
		const { mod } = await load();
		const error = await call(mod).catch((e: unknown) => e);
		expect(error).toMatchObject({
			kind: 'credits_exhausted',
			status: 402,
			retryable: false,
			requestId: 'gen-402'
		});
		expect(JSON.stringify(error)).not.toContain(OPENROUTER_KEY);
		expect(budget.settleCall).toHaveBeenCalledWith('usage-1', {
			status: 'failed',
			costUsd: 0,
			errorCode: 'credits_exhausted',
			requestId: 'gen-402'
		});
		expect(sentry.captureException).toHaveBeenCalledWith(expect.anything(), {
			tags: { model: MODEL, provider: 'openrouter' },
			extra: { apiErrorType: 'payment_required', apiErrorMessage: 'sk-… needs credits' }
		});
		expect(JSON.stringify(sentry.captureException.mock.calls)).not.toContain(OPENROUTER_KEY);
	});

	test('a rate limit is retryable with its retry-after, free and only logged', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				Response.json(
					{ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } },
					{ status: 429, headers: { 'retry-after': '2' } }
				)
			)
		);
		const { mod } = await load();
		await expect(call(mod)).rejects.toMatchObject({
			kind: 'rate_limited',
			retryable: true,
			retryAfterMs: 2000
		});
		expect(budget.settleCall.mock.calls[0]![1]).toMatchObject({
			costUsd: 0,
			errorCode: 'rate_limited'
		});
		expect(sentry.captureException).not.toHaveBeenCalled();
		expect(sentry.logger.info).toHaveBeenCalledWith(
			'Claude call failed',
			expect.objectContaining({ provider: 'openrouter', kind: 'rate_limited' })
		);
	});

	test('a full context window is a prompt that is too long', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				Response.json(
					{
						type: 'error',
						error: {
							type: 'invalid_request_error',
							message: 'too long',
							error_type: 'context_length_exceeded'
						}
					},
					{ status: 400 }
				)
			)
		);
		const { mod } = await load();
		await expect(call(mod, { expectedRejection: () => true })).rejects.toMatchObject({
			kind: 'invalid_request',
			topic: 'prompt_too_long'
		});
		expect(sentry.addBreadcrumb).toHaveBeenCalledWith(
			expect.objectContaining({ data: expect.objectContaining({ provider: 'openrouter' }) })
		);
	});

	test('is not configured without an OpenRouter key, even with an Anthropic one', async () => {
		h.openrouter = { apiKey: undefined };
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		const { mod } = await load();
		await expect(call(mod)).rejects.toMatchObject({
			name: 'ClaudeGateError',
			code: 'not_configured'
		});
		expect(budget.reserveCall).not.toHaveBeenCalled();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	test('needs the model in the catalog and enabled', async () => {
		const { mod, cache } = await load();
		cache.replaceCatalog([]);
		await expect(call(mod)).rejects.toMatchObject({ code: 'not_configured' });
		cache.replaceCatalog([entry({ enabled: false })]);
		await expect(call(mod)).rejects.toMatchObject({ code: 'not_configured' });
		expect(budget.reserveCall).not.toHaveBeenCalled();
	});

	test('refuses photos for a model that cannot read them before reserving anything', async () => {
		const fetchMock = vi.fn(async () => Response.json(answer()));
		vi.stubGlobal('fetch', fetchMock);
		const { mod, cache } = await load();
		await expect(call(mod, { imageCount: 2 })).rejects.toMatchObject({
			name: 'ClaudeApiError',
			kind: 'invalid_request',
			topic: 'images_unsupported',
			retryable: false
		});
		expect(budget.reserveCall).not.toHaveBeenCalled();
		expect(fetchMock).not.toHaveBeenCalled();
		expect(sentry.addBreadcrumb).toHaveBeenCalledWith(
			expect.objectContaining({ data: expect.objectContaining({ reason: 'images_unsupported' }) })
		);
		cache.replaceCatalog([entry({ supportsImages: true })]);
		await call(mod, { imageCount: 2 });
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	test('a stalled OpenRouter stream ends on the idle deadline and the total one', async () => {
		const { mod } = await load();
		const quiet = (_params: unknown, options: { signal?: AbortSignal }) =>
			new Promise<Anthropic.Message>((_resolve, reject) => {
				options.signal?.addEventListener('abort', () => reject(new Anthropic.APIUserAbortError()));
			});
		const chatty = (
			_params: unknown,
			options: { signal?: AbortSignal; onText?: (d: string) => void }
		) =>
			new Promise<Anthropic.Message>((_resolve, reject) => {
				const tick = setInterval(() => options.onText?.('.'), 10);
				options.signal?.addEventListener('abort', () => {
					clearInterval(tick);
					reject(new Anthropic.APIUserAbortError());
				});
			});
		mod.setOpenRouterClientForTests({ messages: { create: vi.fn(), stream: quiet } });
		await expect(call(mod, { stream: { idleMs: 30, totalMs: 5000 } })).rejects.toMatchObject({
			name: 'ClaudeApiError',
			kind: 'timeout',
			retryable: true
		});
		expect(budget.settleCall).toHaveBeenLastCalledWith(
			'usage-1',
			expect.objectContaining({ errorCode: 'billing_unknown' })
		);
		mod.setOpenRouterClientForTests({ messages: { create: vi.fn(), stream: chatty } });
		await expect(call(mod, { stream: { idleMs: 40, totalMs: 120 } })).rejects.toMatchObject({
			kind: 'timeout'
		});
		mod.setOpenRouterClientForTests({ messages: { create: vi.fn() } });
		await expect(call(mod, { stream: {} })).rejects.toThrow('The Claude client cannot stream');
		mod.setOpenRouterClientForTests(null);
	});

	test('uses the OpenRouter test client and never the Anthropic one', async () => {
		const { mod } = await load();
		const anthropic = vi.fn();
		const openrouter = vi.fn(async () => answer() as unknown as Anthropic.Message);
		mod.setClaudeClientForTests({ messages: { create: anthropic } });
		mod.setOpenRouterClientForTests({ messages: { create: openrouter } });
		const response = await call(mod);
		expect(anthropic).not.toHaveBeenCalled();
		expect(openrouter).toHaveBeenCalledWith(
			expect.objectContaining({
				model: 'openai/gpt-5-mini',
				provider: expect.objectContaining({ data_collection: 'deny' })
			}),
			expect.anything()
		);
		expect(response.model).toBe(MODEL);
		mod.setOpenRouterClientForTests(null);
		mod.setClaudeClientForTests(null);
	});

	test('an Anthropic model still goes to Anthropic unchanged', async () => {
		const fetchMock = vi.fn(async () =>
			Response.json(
				answer({
					model: 'claude-haiku-5-5',
					usage: { input_tokens: 10, output_tokens: 5, cost: 99 }
				})
			)
		);
		vi.stubGlobal('fetch', fetchMock);
		const { mod } = await load();
		const pricing = await import('$lib/server/claude/pricing');
		await call(mod, { model: 'claude-haiku-5-5' });
		const [url] = fetchMock.mock.calls[0] as unknown as [string];
		expect(url).toBe('https://api.anthropic.com/v1/messages');
		const body = sentBody(fetchMock);
		expect(body).not.toHaveProperty('provider');
		expect(body.tools).toEqual([tool]);
		expect(h.loadModelCatalog).not.toHaveBeenCalled();
		expect(budget.settleCall.mock.calls[0]![1].costUsd).toBe(
			pricing.priceUsage('claude-haiku-5-5', { input_tokens: 10, output_tokens: 5 })
		);
	});
});

describe('settlementFor', () => {
	test('names OpenRouter error kinds for an answered OpenRouter error', async () => {
		const { mod } = await load();
		const error = Anthropic.APIError.generate(
			402,
			{ type: 'error', error: { type: 'billing_error' } },
			undefined,
			new Headers({ 'x-generation-id': 'gen-5' })
		);
		expect(
			mod.settlementFor({ error, sent: true, reservedUsd: 0.4, provider: 'openrouter' })
		).toEqual({ status: 'failed', costUsd: 0, errorCode: 'credits_exhausted', requestId: 'gen-5' });
		expect(mod.settlementFor({ error, sent: true, reservedUsd: 0.4 })).toMatchObject({
			errorCode: 'credits_exhausted',
			requestId: null
		});
	});

	test('responseCostUsd only trusts a reported cost from OpenRouter', async () => {
		const { mod } = await load();
		const usage = { input_tokens: 1000, output_tokens: 100, cost: 5 };
		expect(mod.responseCostUsd({ model: MODEL, usage } as unknown as Anthropic.Message)).toBe(5);
		expect(
			mod.responseCostUsd({
				model: MODEL,
				usage: { ...usage, is_byok: true }
			} as unknown as Anthropic.Message)
		).toBe((1000 * 0.25 + 100 * 2) / 1e6);
		expect(
			mod.responseCostUsd({ model: 'claude-opus-5-5', usage } as unknown as Anthropic.Message)
		).toBe((1000 * 4 + 100 * 20) / 1e6);
	});
});
