import type Anthropic from '@anthropic-ai/sdk';
import { catalogEntry } from './catalog-cache';
import { loadModelCatalog } from './catalog';
import { claudeConfig } from './config';
import { CLAUDE_PRICING_USD_PER_MTOK, WEB_FETCH_MAX_CONTENT_TOKENS } from './pricing';
import { isOpenRouterConfigured, providerOf } from './providers';

export type ClaudeModelOption = {
	id: string;
	label: string;
	inputUsdPerMtok: number;
	outputUsdPerMtok: number;
};

export const CLAUDE_MODELS: ClaudeModelOption[] = Object.entries(CLAUDE_PRICING_USD_PER_MTOK)
	.filter(([, row]) => row.selectable)
	.map(([id, row]) => ({
		id,
		label: row.label,
		inputUsdPerMtok: row.input,
		outputUsdPerMtok: row.output
	}));

// An admin's OpenRouter model counts once the catalog is loaded (resolveModel) and while it is enabled.
export const isSelectableModel = (id: string): boolean =>
	CLAUDE_MODELS.some((model) => model.id === id) ||
	(providerOf(id) === 'openrouter' && catalogEntry(id)?.enabled === true);

export const claudeModelLabel = (id: string): string =>
	CLAUDE_PRICING_USD_PER_MTOK[id]?.label ?? catalogEntry(id)?.label ?? id;

export const resolveClaudeModel = (stored: string | null | undefined): string =>
	stored && isSelectableModel(stored) ? stored : claudeConfig().model;

/** Loads the catalog when one of these ids or the server default is an OpenRouter model. */
export async function prepareModels(ids: (string | null | undefined)[]): Promise<void> {
	if ([...ids, claudeConfig().model].some((id) => !!id && providerOf(id) === 'openrouter')) {
		await loadModelCatalog();
	}
}

export type ModelChoice = { model: string | null; taskModel?: string | null };

/** The model of AI tasks and their replies, after prepareModels: taskModel when usable, else the chat model. */
export const resolvePreparedTaskModel = (access: ModelChoice | null | undefined): string =>
	access?.taskModel && isSelectableModel(access.taskModel)
		? access.taskModel
		: resolveClaudeModel(access?.model);

/** resolveClaudeModel after loading the catalog, which only an OpenRouter id needs. */
export async function resolveModel(stored: string | null | undefined): Promise<string> {
	await prepareModels([stored]);
	return resolveClaudeModel(stored);
}

export async function resolveTaskModel(access: ModelChoice | null | undefined): Promise<string> {
	await prepareModels([access?.taskModel, access?.model]);
	return resolvePreparedTaskModel(access);
}

export type ModelSupport = { images: boolean; tools: boolean; contextLength: number | null };

/**
 * What a resolved model can take. Every Anthropic model reads photos; an OpenRouter
 * model says so in the catalog. A model the catalog does not know supports nothing.
 */
export function modelSupport(model: string): ModelSupport {
	if (providerOf(model) === 'anthropic') return { images: true, tools: true, contextLength: null };
	const entry = catalogEntry(model);
	return {
		images: entry?.supportsImages ?? false,
		tools: entry?.supportsTools ?? false,
		contextLength: entry?.contextLength ?? null
	};
}

/**
 * Whether a resolved model can run: an Anthropic one when the caller's config has the key
 * (passed in, so the gates read it from their own config), an OpenRouter one with its key
 * while the catalog has it enabled.
 */
export const isModelUsable = (model: string, anthropicConfigured: boolean): boolean =>
	providerOf(model) === 'anthropic'
		? anthropicConfigured
		: isOpenRouterConfigured() && catalogEntry(model)?.enabled === true;

export function webSearchTool(model: string, maxUses: number): Anthropic.ToolUnion {
	const type = CLAUDE_PRICING_USD_PER_MTOK[model]?.webSearch ?? 'web_search_20260209';
	return { type, name: 'web_search', max_uses: maxUses };
}

export function webFetchTool(model: string, maxUses: number): Anthropic.ToolUnion | null {
	const row = CLAUDE_PRICING_USD_PER_MTOK[model];
	const type = row ? row.webFetch : 'web_fetch_20260209';
	if (!type) return null;
	return {
		type,
		name: 'web_fetch',
		max_uses: maxUses,
		max_content_tokens: WEB_FETCH_MAX_CONTENT_TOKENS,
		url_sources: { client_tool_results: { type: 'none' } }
	};
}

export const isWebFetchTool = (tool: Anthropic.ToolUnion): boolean =>
	'type' in tool && typeof tool.type === 'string' && tool.type.startsWith('web_fetch');

export function serverTools(
	model: string,
	limits: { webSearches: number; webFetches: number }
): Anthropic.ToolUnion[] {
	const fetch = limits.webFetches > 0 ? webFetchTool(model, limits.webFetches) : null;
	return [
		...(limits.webSearches > 0 ? [webSearchTool(model, limits.webSearches)] : []),
		...(fetch ? [fetch] : [])
	];
}

let webFetchRejected = false;
let webFetchAccepted = false;

export const isWebFetchRejected = () => webFetchRejected;

export const isWebFetchAccepted = () => webFetchAccepted;

export function acceptWebFetch() {
	webFetchAccepted = true;
}

export function rejectWebFetch(): boolean {
	if (webFetchRejected) return false;
	webFetchRejected = true;
	return true;
}

export function resetWebFetchForTests() {
	webFetchRejected = false;
	webFetchAccepted = false;
}

// Web search and fetch are Anthropic server tools: an OpenRouter model gets neither,
// and the prompts, built from the declared tools, never mention them.
export function taskServerTools(model: string, webResearch = true): Anthropic.ToolUnion[] {
	if (!webResearch || providerOf(model) !== 'anthropic') return [];
	const { maxWebSearches, maxWebFetches } = claudeConfig();
	return serverTools(model, {
		webSearches: maxWebSearches,
		webFetches: webFetchRejected ? 0 : maxWebFetches
	});
}
