import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { retryAfterMs } from './api-signals';
import type { CatalogEntry } from './catalog-cache';
import {
	ClaudeAbortedError,
	ClaudeApiError,
	apiErrorDetail,
	type ClaudeApiErrorKind,
	type ClaudeApiErrorTopic
} from './errors';
import type { TokenUsage } from './pricing';

// OpenRouter's Anthropic Messages endpoint; the SDK appends /v1/messages.
// https://openrouter.ai/docs/quickstart
export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api';

// Route only to providers that do not store or train on the data.
// https://openrouter.ai/docs/guides/routing/provider-selection
export const OPENROUTER_PROVIDER_PREFERENCES = { data_collection: 'deny' } as const;

// USD per 1M tokens, like the catalog: {"prompt": 1, "completion": 2} routes to providers at or
// below $1/M prompt and $2/M completion tokens, and fails when none is.
export type OpenRouterMaxPrice = { prompt: number; completion: number };

export type OpenRouterRequest = Anthropic.MessageCreateParamsNonStreaming & {
	provider: typeof OPENROUTER_PROVIDER_PREFERENCES & { max_price: OpenRouterMaxPrice };
};

// A hair above the stored price, rounded up to the 6 decimals it is stored with, so that a
// provider at exactly that price is never excluded by floating point.
const priceCeiling = (usdPerMtok: number) => Math.ceil(usdPerMtok * (1 + 1e-6) * 1e6) / 1e6;

/** The catalog's base prices as OpenRouter's max_price: the reservation is then an upper bound. */
export const maxPriceOf = (entry: CatalogEntry): OpenRouterMaxPrice => ({
	prompt: priceCeiling(entry.pricing.input),
	completion: priceCeiling(entry.pricing.output)
});

const isCustomTool = (tool: Anthropic.ToolUnion): tool is Anthropic.Tool =>
	!('type' in tool) || tool.type == null || tool.type === 'custom';

function openRouterTool(tool: Anthropic.Tool): Anthropic.Tool {
	const copy = { ...tool };
	delete copy.strict;
	delete copy.cache_control;
	return copy;
}

// Blocks any model on the Messages API takes. The rest (server tool calls and results, code
// execution output) can only come from a Claude model earlier in a conversation.
const PORTABLE_BLOCKS = new Set([
	'text',
	'image',
	'document',
	'tool_use',
	'tool_result',
	'thinking',
	'redacted_thinking'
]);

function portableBlock(block: Anthropic.ContentBlockParam): Anthropic.ContentBlockParam | null {
	if (!PORTABLE_BLOCKS.has(block.type)) return null;
	if (block.type !== 'text' || !('citations' in block)) return block;
	const copy = { ...block };
	delete copy.citations;
	return copy;
}

function openRouterMessages(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
	return messages.flatMap((message): Anthropic.MessageParam[] => {
		if (typeof message.content === 'string') return [message];
		const content = message.content
			.map(portableBlock)
			.filter((block): block is Anthropic.ContentBlockParam => block !== null);
		return content.length > 0 ? [{ ...message, content } as Anthropic.MessageParam] : [];
	});
}

/**
 * The one place an Anthropic request becomes an OpenRouter request:
 * - model: the OpenRouter slug instead of our namespaced id;
 * - max_tokens: within the model's output limit;
 * - output_config.effort: only for a model that reasons (OpenRouter maps it to its reasoning effort);
 * - tools: custom tools only, so no Anthropic server tool (OpenRouter would turn web_search into
 *   its own search, billed past the budget), without strict (undocumented for other models; the
 *   server validates every tool input anyway) and without cache_control (documented for content
 *   blocks, which keep theirs);
 * - container: dropped (code execution is Anthropic's);
 * - messages: without the blocks of Anthropic's server tools and without web citations, which a
 *   conversation that moved from a Claude model still holds;
 * - provider: the privacy routing, and max_price at the catalog's prices, so a request fails
 *   rather than reaching a provider that costs more than the budget reserved for.
 * Thinking blocks stay: OpenRouter wants assistant turns back as returned, and a conversation
 * only replays those of its current model.
 */
export function toOpenRouterRequest(
	request: Anthropic.MessageCreateParamsNonStreaming,
	entry: CatalogEntry
): OpenRouterRequest {
	const next = { ...request };
	delete next.container;
	delete next.output_config;
	return {
		...next,
		model: entry.providerModel,
		max_tokens: entry.maxOutputTokens
			? Math.min(request.max_tokens, entry.maxOutputTokens)
			: request.max_tokens,
		...(request.output_config && entry.supportsReasoning
			? { output_config: request.output_config }
			: {}),
		...(request.tools ? { tools: request.tools.filter(isCustomTool).map(openRouterTool) } : {}),
		messages: openRouterMessages(request.messages),
		provider: { ...OPENROUTER_PROVIDER_PREFERENCES, max_price: maxPriceOf(entry) }
	};
}

export type OpenRouterUsage = TokenUsage & { cost?: number | null; is_byok?: boolean | null };

const count = (value: unknown): number =>
	typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;

export const generationIdOf = (headers: Headers | null | undefined): string | null =>
	headers?.get('x-generation-id') ?? null;

const requestIdOf = (message: unknown): string | undefined =>
	(message as { _request_id?: string | null })._request_id ?? undefined;

const BILLING_FIELDS = ['cost', 'cost_details', 'is_byok'] as const;

/**
 * A streamed message with OpenRouter's billing from its message_delta event. The SDK builds the
 * final message from message_start and copies only Anthropic's usage counters from the delta, so
 * a cost in message_start (a placeholder before any output) would survive and one in the delta
 * would be lost. Without a cost in the delta there is none, and the catalog prices apply.
 */
export function withStreamedCost(message: Anthropic.Message, delta: unknown): Anthropic.Message {
	const usage: Record<string, unknown> = { ...message.usage };
	for (const field of BILLING_FIELDS) delete usage[field];
	const billed = (delta ?? {}) as Record<string, unknown>;
	for (const field of BILLING_FIELDS) {
		if (billed[field] !== undefined && billed[field] !== null) usage[field] = billed[field];
	}
	return { ...message, usage: usage as unknown as Anthropic.Usage };
}

// Anthropic only takes tool_use ids like this; another provider may send ids such as
// "functions.log_food:0", which would break a conversation that moves to a Claude model.
const TOOL_USE_ID = /^[a-zA-Z0-9_-]+$/;

export const portableToolUseId = (id: string): string =>
	TOOL_USE_ID.test(id)
		? id
		: `toolu_or_${createHash('sha256').update(id).digest('hex').slice(0, 24)}`;

/**
 * An OpenRouter answer in the shape the pipeline expects: our model id (so it is priced and
 * logged as the model that was asked for), numeric usage and a signature on every thinking
 * block. An error body (OpenRouter answers errors after the 200 in the body) or a message
 * without a stop reason (a stream that broke off) throws: that call may have been billed.
 */
export function fromOpenRouterMessage(raw: Anthropic.Message, model: string): Anthropic.Message {
	const body = raw as unknown as { type?: unknown; content?: unknown };
	if (body.type === 'error' || !Array.isArray(body.content)) {
		throw errorFromBody(raw, undefined, requestIdOf(raw));
	}
	if (raw.stop_reason == null) {
		throw new ClaudeApiError({ kind: 'connection', retryable: true, requestId: requestIdOf(raw) });
	}
	const usage = (raw.usage ?? {}) as Partial<OpenRouterUsage>;
	return {
		...raw,
		model,
		content: raw.content.map((block) =>
			block.type === 'thinking'
				? { ...block, signature: block.signature ?? '' }
				: block.type === 'tool_use'
					? { ...block, id: portableToolUseId(block.id) }
					: block
		),
		usage: {
			...usage,
			input_tokens: count(usage.input_tokens),
			output_tokens: count(usage.output_tokens),
			cache_creation_input_tokens: count(usage.cache_creation_input_tokens),
			cache_read_input_tokens: count(usage.cache_read_input_tokens)
		} as Anthropic.Usage
	};
}

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

/** What OpenRouter charged for the call (USD), when it said; not for bring-your-own-key calls. */
export function reportedCostUsd(usage: unknown): number | null {
	const { cost, is_byok: byok } = (usage ?? {}) as OpenRouterUsage;
	if (byok === true || typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0) return null;
	return round6(cost);
}

type ErrorBody = {
	error?: {
		type?: unknown;
		error_type?: unknown;
		metadata?: { limit_source?: unknown } | null;
	} | null;
	metadata?: { limit_source?: unknown } | null;
	request_id?: unknown;
};

// Spending limits of the OpenRouter account or key: nothing to retry until an admin acts.
// https://openrouter.ai/docs/api_reference/limits
const ACCOUNT_LIMITS = new Set([
	'openrouter_credits',
	'openrouter_key_limit',
	'openrouter_guardrail_budget',
	'openrouter_workspace_budget'
]);

type Classified = { kind: ClaudeApiErrorKind; retryable: boolean; topic?: ClaudeApiErrorTopic };

function classify(status: number | undefined, body: ErrorBody): Classified {
	const type = body.error?.error_type;
	const native = body.error?.type;
	const limit = body.error?.metadata?.limit_source ?? body.metadata?.limit_source;
	if (limit === 'openrouter_in_flight_budget') return { kind: 'rate_limited', retryable: true };
	if (
		status === 402 ||
		type === 'payment_required' ||
		native === 'billing_error' ||
		ACCOUNT_LIMITS.has(limit as string)
	) {
		return { kind: 'credits_exhausted', retryable: false };
	}
	if (status === 429 || type === 'rate_limit_exceeded' || native === 'rate_limit_error') {
		return { kind: 'rate_limited', retryable: true };
	}
	if (type === 'context_length_exceeded') {
		return { kind: 'invalid_request', retryable: false, topic: 'prompt_too_long' };
	}
	if (status === 401 || type === 'authentication' || native === 'authentication_error') {
		return { kind: 'auth', retryable: false };
	}
	if (status === 408 || type === 'timeout' || native === 'timeout_error') {
		return { kind: 'timeout', retryable: true };
	}
	if (type === 'refusal' || type === 'content_policy_violation') {
		return { kind: 'invalid_request', retryable: false, topic: 'refusal' };
	}
	if (
		status === 404 ||
		(status === 503 && type !== 'provider_overloaded' && native !== 'overloaded_error')
	) {
		return { kind: 'no_provider', retryable: false };
	}
	if (status === 403 || native === 'permission_error') {
		return { kind: type === 'permission_denied' ? 'auth' : 'invalid_request', retryable: false };
	}
	if (
		(status !== undefined && status >= 500) ||
		native === 'overloaded_error' ||
		native === 'api_error'
	) {
		return { kind: 'server', retryable: true };
	}
	if (
		(status !== undefined && status >= 400) ||
		native === 'invalid_request_error' ||
		native === 'not_found_error'
	) {
		return { kind: 'invalid_request', retryable: false };
	}
	return { kind: 'other', retryable: false };
}

// Only the classification is kept: OpenRouter's messages can echo request content.
function errorFromBody(
	body: unknown,
	status: number | undefined,
	requestId: string | undefined,
	headers?: Headers
): ClaudeApiError {
	const parsed = (body && typeof body === 'object' ? body : {}) as ErrorBody;
	const { kind, retryable, topic } = classify(status, parsed);
	return new ClaudeApiError({
		kind,
		status,
		requestId: requestId ?? (typeof parsed.request_id === 'string' ? parsed.request_id : undefined),
		retryable,
		topic,
		retryAfterMs: retryable ? retryAfterMs(headers) : undefined,
		detail: apiErrorDetail(parsed)
	});
}

/** mapSdkError for an OpenRouter call: its status codes and error types, Anthropic's error classes. */
export function mapOpenRouterError(error: unknown): ClaudeApiError | ClaudeAbortedError | null {
	if (error instanceof ClaudeAbortedError || error instanceof ClaudeApiError) return error;
	if (error instanceof Anthropic.APIUserAbortError) return new ClaudeAbortedError();
	if (error instanceof Anthropic.APIConnectionTimeoutError) {
		return new ClaudeApiError({ kind: 'timeout', retryable: true });
	}
	if (error instanceof Anthropic.APIConnectionError) {
		return new ClaudeApiError({ kind: 'connection', retryable: true });
	}
	if (error instanceof Anthropic.APIError) {
		return errorFromBody(
			error.error,
			error.status,
			generationIdOf(error.headers) ?? error.requestID ?? undefined,
			error.headers
		);
	}
	if (error instanceof Anthropic.AnthropicError) {
		return new ClaudeApiError({ kind: 'other', retryable: false });
	}
	return null;
}
