import { describe, expect, test } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import type { CatalogEntry } from '$lib/server/claude/catalog-cache';

const {
	OPENROUTER_PROVIDER_PREFERENCES,
	fromOpenRouterMessage,
	generationIdOf,
	mapOpenRouterError,
	maxPriceOf,
	portableToolUseId,
	reportedCostUsd,
	toOpenRouterRequest,
	withStreamedCost
} = await import('$lib/server/claude/openrouter');
const { ClaudeAbortedError, ClaudeApiError } = await import('$lib/server/claude/errors');

const entry = (overrides: Partial<CatalogEntry> = {}): CatalogEntry => ({
	id: 'openrouter:openai/gpt-5-mini',
	providerModel: 'openai/gpt-5-mini',
	label: 'OpenAI: GPT-5 Mini',
	pricing: { input: 0.25, output: 2, cacheRead: 0.025, cacheWrite: 0.25 },
	contextLength: 400_000,
	maxOutputTokens: 128_000,
	supportsTools: true,
	supportsImages: true,
	supportsReasoning: true,
	enabled: true,
	...overrides
});

const customTool: Anthropic.Tool = {
	name: 'log_food',
	description: 'Log a food',
	strict: true,
	input_schema: {
		type: 'object',
		properties: { foodId: { type: 'string' } },
		required: ['foodId'],
		additionalProperties: false
	}
};

const request = (
	overrides: Partial<Anthropic.MessageCreateParamsNonStreaming> = {}
): Anthropic.MessageCreateParamsNonStreaming => ({
	model: 'openrouter:openai/gpt-5-mini',
	max_tokens: 16_000,
	output_config: { effort: 'medium' },
	system: [{ type: 'text', text: 'system', cache_control: { type: 'ephemeral' } }],
	tools: [customTool],
	messages: [
		{
			role: 'user',
			content: [{ type: 'text', text: 'lunch', cache_control: { type: 'ephemeral' } }]
		}
	],
	...overrides
});

describe('toOpenRouterRequest', () => {
	test('sends the slug, the privacy routing and the catalog prices as the most to pay', () => {
		const sent = toOpenRouterRequest(request(), entry());
		expect(sent.model).toBe('openai/gpt-5-mini');
		expect(sent.provider).toEqual({
			data_collection: 'deny',
			max_price: maxPriceOf(entry())
		});
		expect(OPENROUTER_PROVIDER_PREFERENCES).toEqual({ data_collection: 'deny' });
	});

	test.each([0.25, 2, 0.3, 0.075, 1.25, 15, 0])(
		'max_price of %s per million tokens never falls below it and adds at most a hair',
		(price) => {
			const { prompt, completion } = maxPriceOf(
				entry({ pricing: { input: price, output: price, cacheRead: 0, cacheWrite: 0 } })
			);
			for (const ceiling of [prompt, completion]) {
				if (price > 0) expect(ceiling).toBeGreaterThan(price);
				expect(ceiling / 1e6).toBeGreaterThanOrEqual(price / 1e6);
				expect(ceiling - price).toBeLessThanOrEqual(price * 1e-6 + 1e-6);
				expect(Number(ceiling.toFixed(6))).toBe(ceiling);
			}
		}
	);

	test('keeps max_tokens within the output limit of the model', () => {
		expect(toOpenRouterRequest(request(), entry()).max_tokens).toBe(16_000);
		expect(toOpenRouterRequest(request(), entry({ maxOutputTokens: 8192 })).max_tokens).toBe(8192);
		expect(toOpenRouterRequest(request(), entry({ maxOutputTokens: null })).max_tokens).toBe(
			16_000
		);
	});

	test('passes effort only to a model that reasons', () => {
		expect(toOpenRouterRequest(request(), entry()).output_config).toEqual({ effort: 'medium' });
		expect(toOpenRouterRequest(request(), entry({ supportsReasoning: false }))).not.toHaveProperty(
			'output_config'
		);
		expect(toOpenRouterRequest(request({ output_config: undefined }), entry())).not.toHaveProperty(
			'output_config'
		);
	});

	test('sends tools without strict and without cache_control', () => {
		const tools = toOpenRouterRequest(
			request({ tools: [{ ...customTool, cache_control: { type: 'ephemeral' } }] }),
			entry()
		).tools!;
		expect(tools).toEqual([
			{
				name: 'log_food',
				description: 'Log a food',
				input_schema: customTool.input_schema
			}
		]);
		expect(customTool.strict).toBe(true);
	});

	test('never declares an Anthropic server tool', () => {
		const tools = toOpenRouterRequest(
			request({
				tools: [
					{ type: 'web_search_20260209', name: 'web_search', max_uses: 3 },
					{ type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 3 },
					{ ...customTool, type: 'custom' },
					customTool
				] as Anthropic.ToolUnion[]
			}),
			entry()
		).tools!;
		expect(tools.map((tool) => ('name' in tool ? tool.name : null))).toEqual([
			'log_food',
			'log_food'
		]);
	});

	test('drops the container', () => {
		expect(toOpenRouterRequest(request({ container: 'container_1' }), entry())).not.toHaveProperty(
			'container'
		);
	});

	test('keeps cache breakpoints on content blocks and the transcript as it is', () => {
		const thinking: Anthropic.MessageParam = {
			role: 'assistant',
			content: [
				{ type: 'thinking', thinking: 'plan', signature: '' },
				{ type: 'tool_use', id: 'call_1', name: 'log_food', input: {} }
			]
		};
		const original = request({ messages: [...request().messages, thinking] });
		const sent = toOpenRouterRequest(original, entry());
		expect(sent.system).toEqual(original.system);
		expect(sent.messages).toEqual(original.messages);
		expect(original).toHaveProperty('output_config');
	});

	test('drops the server tool blocks and web citations a conversation from a Claude model holds', () => {
		const history = [
			{ role: 'user', content: 'Find the calories of a Big Mac' },
			{
				role: 'assistant',
				content: [
					{
						type: 'server_tool_use',
						id: 'srvtoolu_1',
						name: 'web_search',
						input: { query: 'big mac' }
					},
					{ type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] },
					{
						type: 'text',
						text: '550 kcal',
						citations: [{ type: 'web_search_result_location', url: 'https://example.com' }]
					},
					{ type: 'tool_use', id: 'toolu_1', name: 'log_food', input: {} }
				]
			},
			{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' }] },
			{
				role: 'assistant',
				content: [{ type: 'bash_code_execution_tool_result', tool_use_id: 'x', content: {} }]
			},
			{ role: 'user', content: [{ type: 'text', text: 'thanks' }] }
		] as unknown as Anthropic.MessageParam[];
		expect(toOpenRouterRequest(request({ messages: history }), entry()).messages).toEqual([
			{ role: 'user', content: 'Find the calories of a Big Mac' },
			{
				role: 'assistant',
				content: [
					{ type: 'text', text: '550 kcal' },
					{ type: 'tool_use', id: 'toolu_1', name: 'log_food', input: {} }
				]
			},
			{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' }] },
			{ role: 'user', content: [{ type: 'text', text: 'thanks' }] }
		]);
	});

	test('leaves a request without tools without tools', () => {
		expect(toOpenRouterRequest(request({ tools: undefined }), entry()).tools).toBeUndefined();
	});
});

const answer = (overrides: Record<string, unknown> = {}) =>
	({
		id: 'msg_1',
		type: 'message',
		role: 'assistant',
		model: 'openai/gpt-5-mini-2025-08-07',
		content: [{ type: 'text', text: 'Logged.' }],
		stop_reason: 'end_turn',
		stop_sequence: null,
		usage: {
			input_tokens: 1200,
			output_tokens: 300,
			cache_read_input_tokens: null,
			cache_creation_input_tokens: null,
			cost: 0.0009,
			is_byok: false
		},
		...overrides
	}) as unknown as Anthropic.Message;

describe('fromOpenRouterMessage', () => {
	test('names our model id and counts missing usage as zero', () => {
		const message = fromOpenRouterMessage(answer(), 'openrouter:openai/gpt-5-mini');
		expect(message.model).toBe('openrouter:openai/gpt-5-mini');
		expect(message.usage).toMatchObject({
			input_tokens: 1200,
			output_tokens: 300,
			cache_read_input_tokens: 0,
			cache_creation_input_tokens: 0,
			cost: 0.0009
		});
		expect(
			fromOpenRouterMessage(answer({ usage: undefined }), 'openrouter:x/y').usage
		).toMatchObject({ input_tokens: 0, output_tokens: 0 });
	});

	test('keeps text, several tool calls and the stop reason', () => {
		const content = [
			{ type: 'text', text: 'Logging both.' },
			{ type: 'tool_use', id: 'call_a', name: 'log_food', input: { foodId: 'a' } },
			{ type: 'tool_use', id: 'call_b', name: 'log_food', input: { foodId: 'b' } }
		];
		const message = fromOpenRouterMessage(
			answer({ content, stop_reason: 'tool_use' }),
			'openrouter:x/y'
		);
		expect(message.content).toEqual(content);
		expect(message.stop_reason).toBe('tool_use');
	});

	test.each(['max_tokens', 'refusal', 'model_context_window_exceeded', 'pause_turn'])(
		'passes the %s stop reason on',
		(stop_reason) => {
			expect(fromOpenRouterMessage(answer({ stop_reason }), 'openrouter:x/y').stop_reason).toBe(
				stop_reason
			);
		}
	);

	test('gives every thinking block a signature so it can be replayed', () => {
		const message = fromOpenRouterMessage(
			answer({
				content: [
					{ type: 'thinking', thinking: 'unsigned' },
					{ type: 'thinking', thinking: 'signed', signature: 'sig' },
					{ type: 'redacted_thinking', data: 'opaque' }
				]
			}),
			'openrouter:x/y'
		);
		expect(message.content).toEqual([
			{ type: 'thinking', thinking: 'unsigned', signature: '' },
			{ type: 'thinking', thinking: 'signed', signature: 'sig' },
			{ type: 'redacted_thinking', data: 'opaque' }
		]);
	});

	test('keeps the request id the client attached', () => {
		const raw = Object.assign(answer(), { _request_id: 'gen-1' });
		expect(
			(fromOpenRouterMessage(raw, 'openrouter:x/y') as { _request_id?: string })._request_id
		).toBe('gen-1');
	});

	test('an error sent after the 200 throws without the message text', () => {
		const raw = Object.assign(
			{
				type: 'error',
				error: {
					type: 'overloaded_error',
					message: 'secret prompt text',
					error_type: 'provider_overloaded'
				}
			},
			{ _request_id: 'gen-2' }
		) as unknown as Anthropic.Message;
		const error = (() => {
			try {
				fromOpenRouterMessage(raw, 'openrouter:x/y');
			} catch (caught) {
				return caught;
			}
		})();
		expect(error).toBeInstanceOf(ClaudeApiError);
		expect(error).toMatchObject({ kind: 'server', retryable: true, requestId: 'gen-2' });
		expect((error as { status?: number }).status).toBeUndefined();
		expect(JSON.stringify(error)).not.toContain('secret');
	});

	test('a message without a stop reason (a broken stream) throws', () => {
		expect(() => fromOpenRouterMessage(answer({ stop_reason: null }), 'openrouter:x/y')).toThrow(
			expect.objectContaining({ kind: 'connection', retryable: true })
		);
	});
});

describe('reportedCostUsd', () => {
	test('reads the cost OpenRouter charged, rounded to six decimals', () => {
		expect(reportedCostUsd({ cost: 0.0012345678 })).toBe(0.001235);
		expect(reportedCostUsd({ cost: 0 })).toBe(0);
	});

	test('has no figure for missing, invalid or bring-your-own-key costs', () => {
		expect(reportedCostUsd({})).toBeNull();
		expect(reportedCostUsd(undefined)).toBeNull();
		expect(reportedCostUsd({ cost: null })).toBeNull();
		expect(reportedCostUsd({ cost: -1 })).toBeNull();
		expect(reportedCostUsd({ cost: Number.NaN })).toBeNull();
		expect(reportedCostUsd({ cost: 0.5, is_byok: true })).toBeNull();
	});
});

describe('generationIdOf', () => {
	test('reads the generation id header', () => {
		expect(generationIdOf(new Headers({ 'x-generation-id': 'gen-9' }))).toBe('gen-9');
		expect(generationIdOf(new Headers())).toBeNull();
		expect(generationIdOf(undefined)).toBeNull();
	});
});

describe('mapOpenRouterError', () => {
	const headers = (extra: Record<string, string> = {}) =>
		new Headers({ 'x-generation-id': 'gen-err', ...extra });
	const apiError = (status: number | undefined, error: Record<string, unknown>, extra = {}) =>
		Anthropic.APIError.generate(
			status,
			{ type: 'error', error: { message: 'secret', ...error }, request_id: 'gen-body' },
			'secret',
			headers(extra)
		);

	test.each([
		[402, { type: 'billing_error', error_type: 'payment_required' }, 'credits_exhausted', false],
		[
			403,
			{ type: 'permission_error', metadata: { limit_source: 'openrouter_key_limit' } },
			'credits_exhausted',
			false
		],
		[429, { type: 'rate_limit_error', error_type: 'rate_limit_exceeded' }, 'rate_limited', true],
		[401, { type: 'authentication_error', error_type: 'authentication' }, 'auth', false],
		[403, { type: 'permission_error', error_type: 'permission_denied' }, 'auth', false],
		[
			403,
			{ type: 'invalid_request_error', error_type: 'content_policy_violation' },
			'invalid_request',
			false
		],
		[408, { type: 'timeout_error', error_type: 'timeout' }, 'timeout', true],
		[
			400,
			{ type: 'invalid_request_error', error_type: 'invalid_request' },
			'invalid_request',
			false
		],
		[404, { type: 'not_found_error', error_type: 'not_found' }, 'no_provider', false],
		[503, { type: 'api_error' }, 'no_provider', false],
		[503, { type: 'api_error', error_type: 'provider_overloaded' }, 'server', true],
		[500, { type: 'api_error', error_type: 'server' }, 'server', true],
		[502, { type: 'api_error', error_type: 'provider_unavailable' }, 'server', true],
		[503, { type: 'overloaded_error', error_type: 'provider_overloaded' }, 'server', true],
		[529, { type: 'overloaded_error' }, 'server', true],
		[409, {}, 'invalid_request', false]
	])('maps %i %j to %s', (status, error, kind, retryable) => {
		const mapped = mapOpenRouterError(apiError(status, error));
		expect(mapped).toMatchObject({ kind, status, retryable, requestId: 'gen-err' });
		expect(JSON.stringify(mapped)).not.toContain('secret');
	});

	test('a full context window is a prompt that is too long', () => {
		expect(
			mapOpenRouterError(
				apiError(400, { type: 'invalid_request_error', error_type: 'context_length_exceeded' })
			)
		).toMatchObject({ kind: 'invalid_request', topic: 'prompt_too_long' });
	});

	test('the in-flight budget is a wait, not an empty account', () => {
		const mapped = mapOpenRouterError(
			apiError(
				402,
				{ type: 'billing_error', metadata: { limit_source: 'openrouter_in_flight_budget' } },
				{ 'retry-after': '3' }
			)
		);
		expect(mapped).toMatchObject({ kind: 'rate_limited', retryable: true, retryAfterMs: 3000 });
	});

	test('reads a limit source from the top-level metadata too', () => {
		const error = Anthropic.APIError.generate(
			403,
			{
				type: 'error',
				error: { type: 'permission_error' },
				metadata: { limit_source: 'openrouter_credits' }
			},
			undefined,
			new Headers()
		);
		expect(mapOpenRouterError(error)).toMatchObject({ kind: 'credits_exhausted' });
	});

	test('asks for the retry-after of a rate limit only', () => {
		expect(
			mapOpenRouterError(apiError(429, { type: 'rate_limit_error' }, { 'retry-after': '7' }))
		).toMatchObject({ retryAfterMs: 7000 });
		expect(
			(
				mapOpenRouterError(
					apiError(400, { type: 'invalid_request_error' }, { 'retry-after': '7' })
				) as { retryAfterMs?: number }
			).retryAfterMs
		).toBeUndefined();
	});

	test('a mid-stream error event has no status and maps by its type', () => {
		const midStream = new Anthropic.APIError(
			undefined,
			{
				type: 'error',
				error: { type: 'overloaded_error', message: 'x', error_type: 'provider_overloaded' }
			},
			undefined,
			new Headers()
		);
		const mapped = mapOpenRouterError(midStream);
		expect(mapped).toMatchObject({ kind: 'server', retryable: true });
		expect((mapped as { status?: number }).status).toBeUndefined();
		expect(
			mapOpenRouterError(
				new Anthropic.APIError(undefined, { type: 'error', error: {} }, undefined, new Headers())
			)
		).toMatchObject({ kind: 'other', retryable: false });
	});

	test('falls back to the request id in the body', () => {
		const error = Anthropic.APIError.generate(
			400,
			{ type: 'error', error: { type: 'invalid_request_error' }, request_id: 'gen-body' },
			undefined,
			new Headers()
		);
		expect(mapOpenRouterError(error)).toMatchObject({ requestId: 'gen-body' });
	});

	test('maps the transport errors like the Anthropic client', () => {
		expect(mapOpenRouterError(new Anthropic.APIUserAbortError())).toBeInstanceOf(
			ClaudeAbortedError
		);
		expect(
			mapOpenRouterError(new Anthropic.APIConnectionTimeoutError({ message: 'x' }))
		).toMatchObject({ kind: 'timeout', retryable: true });
		expect(mapOpenRouterError(new Anthropic.APIConnectionError({ message: 'x' }))).toMatchObject({
			kind: 'connection',
			retryable: true
		});
		expect(mapOpenRouterError(new Anthropic.AnthropicError('x'))).toMatchObject({
			kind: 'other',
			retryable: false
		});
		const own = new ClaudeApiError({ kind: 'server', retryable: true });
		expect(mapOpenRouterError(own)).toBe(own);
		const aborted = new ClaudeAbortedError();
		expect(mapOpenRouterError(aborted)).toBe(aborted);
		expect(mapOpenRouterError(new TypeError('boom'))).toBeNull();
	});
});

describe('provider refusals arriving as errors', () => {
	test.each(['refusal', 'content_policy_violation'])('%s is a refusal, not retried', (type) => {
		const error = Anthropic.APIError.generate(
			403,
			{ type: 'error', error: { type: 'invalid_request_error', error_type: type, message: 'x' } },
			undefined,
			new Headers()
		);
		expect(mapOpenRouterError(error)).toMatchObject({
			kind: 'invalid_request',
			topic: 'refusal',
			retryable: false,
			status: 403
		});
	});

	test('a moderation block mid-stream is a refusal too', () => {
		const error = new Anthropic.APIError(
			undefined,
			{ type: 'error', error: { type: 'invalid_request_error', error_type: 'refusal' } },
			undefined,
			new Headers()
		);
		expect(mapOpenRouterError(error)).toMatchObject({ topic: 'refusal', retryable: false });
	});
});

describe('withStreamedCost', () => {
	const streamed = (usage: Record<string, unknown>) =>
		({ ...answer(), usage }) as unknown as Anthropic.Message;

	test('takes the cost from message_delta', () => {
		const message = withStreamedCost(streamed({ input_tokens: 10, output_tokens: 5 }), {
			output_tokens: 5,
			cost: 0.0042,
			is_byok: false
		});
		expect(message.usage).toEqual({
			input_tokens: 10,
			output_tokens: 5,
			cost: 0.0042,
			is_byok: false
		});
		expect(reportedCostUsd(message.usage)).toBe(0.0042);
	});

	test('never keeps a cost from message_start', () => {
		const message = withStreamedCost(
			streamed({ input_tokens: 10, output_tokens: 1, cost: 0, cost_details: {}, is_byok: true }),
			{ output_tokens: 5, cost: 0.0042 }
		);
		expect(message.usage).toEqual({ input_tokens: 10, output_tokens: 1, cost: 0.0042 });
		const none = withStreamedCost(streamed({ input_tokens: 10, output_tokens: 1, cost: 0 }), {
			output_tokens: 5
		});
		expect(none.usage).toEqual({ input_tokens: 10, output_tokens: 1 });
		expect(reportedCostUsd(none.usage)).toBeNull();
	});

	test('leaves a stream without a delta without a cost', () => {
		expect(
			withStreamedCost(streamed({ input_tokens: 3, output_tokens: 2, cost: 0 }), undefined).usage
		).toEqual({ input_tokens: 3, output_tokens: 2 });
		expect(
			withStreamedCost(streamed({ input_tokens: 3, output_tokens: 2 }), { cost: null }).usage
		).toEqual({ input_tokens: 3, output_tokens: 2 });
	});
});

describe('tool_use ids', () => {
	test('keeps ids a Claude model accepts and maps others to a stable valid id', () => {
		expect(portableToolUseId('call_bPQO3MRISnlDU09qwfs1xkZv')).toBe(
			'call_bPQO3MRISnlDU09qwfs1xkZv'
		);
		expect(portableToolUseId('toolu_01A-b_c')).toBe('toolu_01A-b_c');
		const mapped = portableToolUseId('functions.log_food:0');
		expect(mapped).toMatch(/^toolu_or_[0-9a-f]{24}$/);
		expect(portableToolUseId('functions.log_food:0')).toBe(mapped);
		expect(portableToolUseId('functions.log_food:1')).not.toBe(mapped);
	});

	test('the normalized answer carries the mapped ids, so tool results reference them', () => {
		const message = fromOpenRouterMessage(
			answer({
				content: [
					{ type: 'tool_use', id: 'functions.log_food:0', name: 'log_food', input: {} },
					{ type: 'tool_use', id: 'call_ok', name: 'log_food', input: {} }
				],
				stop_reason: 'tool_use'
			}),
			'openrouter:x/y'
		);
		const ids = message.content.map((block) => (block.type === 'tool_use' ? block.id : null));
		expect(ids[0]).toMatch(/^toolu_or_[0-9a-f]{24}$/);
		expect(ids[1]).toBe('call_ok');
		for (const id of ids) expect(id).toMatch(/^[a-zA-Z0-9_-]+$/);
	});
});
