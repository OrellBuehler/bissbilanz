import { z } from 'zod';
import { ApiError } from '../errors';
import { CHAT_FIRST_CALL_INPUT_TOKENS, CHAT_MAX_TOKENS } from './chat/constants';
import { openRouterApiKey } from './providers';

export const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const MODELS_PAGE_SIZE = 1000;
const MAX_MODEL_PAGES = 5;
const FETCH_TIMEOUT_MS = 20_000;

// A chat's first request is estimated at CHAT_FIRST_CALL_INPUT_TOKENS and may answer with up to
// CHAT_MAX_TOKENS; a model whose window holds less cannot even start a conversation.
export const MIN_CONTEXT_TOKENS = CHAT_FIRST_CALL_INPUT_TOKENS + CHAT_MAX_TOKENS;

const price = z.string().or(z.number()).nullish();

// https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties
const openRouterModelSchema = z.object({
	id: z.string(),
	canonical_slug: z.string().nullish(),
	name: z.string().nullish(),
	context_length: z.number().nullish(),
	architecture: z.object({ input_modalities: z.array(z.string()).nullish() }).nullish(),
	pricing: z.object({
		prompt: price,
		completion: price,
		input_cache_read: price,
		input_cache_write: price,
		request: price
	}),
	top_provider: z
		.object({ context_length: z.number().nullish(), max_completion_tokens: z.number().nullish() })
		.nullish(),
	supported_parameters: z.array(z.string()).nullish(),
	endpoints: z.array(z.string()).nullish()
});

export type OpenRouterModelRecord = z.infer<typeof openRouterModelSchema>;

/** What the catalog stores for a model, read off OpenRouter's record (prices in USD per 1M tokens). */
export type OpenRouterModelInfo = {
	label: string;
	inputUsdPerMtok: number;
	outputUsdPerMtok: number;
	cacheReadUsdPerMtok: number;
	cacheWriteUsdPerMtok: number;
	contextLength: number;
	maxOutputTokens: number | null;
	supportsTools: boolean;
	supportsImages: boolean;
	supportsReasoning: boolean;
};

const perMtok = (value: string | number | null | undefined): number | null => {
	if (value === null || value === undefined || value === '') return null;
	const parsed = Number(value);
	return Number.isFinite(parsed) ? Math.round(parsed * 1e6 * 1e6) / 1e6 : null;
};

/**
 * The catalog row of an OpenRouter record, or why the model cannot be used here: it must call
 * tools, be served on the Messages API, have a fixed per-token price (no router, no per-request
 * fee) and a context window that fits a chat.
 */
export function toModelInfo(record: OpenRouterModelRecord): OpenRouterModelInfo {
	const params = new Set(record.supported_parameters ?? []);
	const input = perMtok(record.pricing.prompt);
	const output = perMtok(record.pricing.completion);
	if (input === null || output === null || input < 0 || output < 0) {
		throw new ApiError(400, 'This model has no fixed price per token');
	}
	if ((perMtok(record.pricing.request) ?? 0) > 0) {
		throw new ApiError(400, 'This model charges per request, which the budget cannot price');
	}
	if (!params.has('tools')) throw new ApiError(400, 'This model does not support tool use');
	if (record.endpoints && !record.endpoints.includes('/api/v1/messages')) {
		throw new ApiError(400, 'OpenRouter does not serve this model on its Messages API');
	}
	const windows = [record.context_length, record.top_provider?.context_length].filter(
		(value): value is number => typeof value === 'number' && value > 0
	);
	const contextLength = windows.length > 0 ? Math.min(...windows) : 0;
	if (contextLength < MIN_CONTEXT_TOKENS) {
		throw new ApiError(
			400,
			`The context window of this model is below ${MIN_CONTEXT_TOKENS} tokens, too small for the assistant`
		);
	}
	const cacheRead = perMtok(record.pricing.input_cache_read);
	const cacheWrite = perMtok(record.pricing.input_cache_write);
	const maxOutput = record.top_provider?.max_completion_tokens;
	return {
		label: record.name?.trim() || record.id,
		inputUsdPerMtok: input,
		outputUsdPerMtok: output,
		cacheReadUsdPerMtok: cacheRead !== null && cacheRead >= 0 ? cacheRead : input,
		cacheWriteUsdPerMtok: cacheWrite !== null && cacheWrite >= 0 ? cacheWrite : input,
		contextLength,
		maxOutputTokens: typeof maxOutput === 'number' && maxOutput > 0 ? maxOutput : null,
		supportsTools: true,
		supportsImages: record.architecture?.input_modalities?.includes('image') ?? false,
		supportsReasoning: params.has('reasoning') || params.has('reasoning_effort')
	};
}

const pageSchema = z.object({ data: z.array(z.unknown()) });

const upstreamError = (message: string, cause?: unknown) =>
	Object.assign(new ApiError(502, message), cause === undefined ? {} : { cause });

async function fetchPage(offset: number, fetcher: typeof fetch): Promise<unknown[]> {
	const apiKey = openRouterApiKey();
	let body: unknown;
	try {
		const response = await fetcher(
			`${OPENROUTER_MODELS_URL}?limit=${MODELS_PAGE_SIZE}&offset=${offset}`,
			{
				headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
			}
		);
		if (!response.ok) throw upstreamError(`OpenRouter answered ${response.status}`);
		body = await response.json();
	} catch (error) {
		if (error instanceof ApiError) throw error;
		throw upstreamError('OpenRouter could not be reached', error);
	}
	const page = pageSchema.safeParse(body);
	if (!page.success) throw upstreamError('OpenRouter sent an unexpected model list');
	return page.data.data;
}

/** OpenRouter's record of one model (by its id or canonical slug), from the public models API. */
export async function fetchOpenRouterModel(
	slug: string,
	fetcher: typeof fetch = fetch
): Promise<OpenRouterModelRecord> {
	for (let page = 0; page < MAX_MODEL_PAGES; page++) {
		const models = await fetchPage(page * MODELS_PAGE_SIZE, fetcher);
		for (const item of models) {
			const id = (item as { id?: unknown })?.id;
			const canonical = (item as { canonical_slug?: unknown })?.canonical_slug;
			if (id !== slug && canonical !== slug) continue;
			const record = openRouterModelSchema.safeParse(item);
			if (!record.success) throw upstreamError('OpenRouter sent an unexpected model record');
			return record.data;
		}
		if (models.length < MODELS_PAGE_SIZE) break;
	}
	throw new ApiError(400, 'OpenRouter has no model with this id');
}
