import type Anthropic from '@anthropic-ai/sdk';
import type { AdminDbOrTx } from '../admin/audit';
import { catalogEntry } from './catalog-cache';
import { loadModelCatalog } from './catalog';
import { claudeConfig } from './config';
import { getDefaultModels } from './default-models';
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

// Models in one list: the first choice and its fallbacks.
export const MAX_LISTED_MODELS = 5;

export type ModelFeature = 'task' | 'chat';

/** The lists claude_access stores: a first model and the ones tried after it, for the chat and for AI tasks. */
export type ModelChoice = {
	model: string | null;
	fallbackModels?: string[] | null;
	taskModel?: string | null;
	taskFallbackModels?: string[] | null;
};

const NO_CHOICE: ModelChoice = { model: null };

// A Claude model that is no longer offered runs as the server default, so a release that
// retires one locks nobody out. Only a Claude default stands in: a list never gains a provider.
const currentModel = (id: string): string => {
	const { model } = claudeConfig();
	return providerOf(id) === 'anthropic' &&
		!isSelectableModel(id) &&
		providerOf(model) === 'anthropic'
		? model
		: id;
};

/** The models of a feature in the admin's order, after prepareModels: the user's own list, else defaults. */
export function modelList(
	access: ModelChoice | null | undefined,
	feature: ModelFeature,
	defaults: string[]
): string[] {
	const { model, fallbackModels, taskModel, taskFallbackModels } = access ?? NO_CHOICE;
	const chat = model ? [model, ...(fallbackModels ?? [])] : defaults;
	const list = feature === 'task' && taskModel ? [taskModel, ...(taskFallbackModels ?? [])] : chat;
	return [...new Set(list.map(currentModel))];
}

/** The models of a list that can run now: offered, and with the key of their provider set. */
export const usableModels = (list: string[]): string[] => {
	const { model, configured } = claudeConfig();
	return list.filter(
		(id) =>
			isModelUsable(id, configured) &&
			(providerOf(id) !== 'anthropic' || isSelectableModel(id) || id === model)
	);
};

/** The model a list starts with: its first usable one, else (nothing can run) its first. */
export const leadingModel = (list: string[]): string => usableModels(list)[0] ?? list[0]!;

/** Loads the catalog when one of these ids is an OpenRouter model. */
export async function prepareModels(ids: (string | null | undefined)[]): Promise<void> {
	if (ids.some((id) => !!id && providerOf(id) === 'openrouter')) await loadModelCatalog();
}

export const listedIds = (access: ModelChoice | null | undefined): (string | null | undefined)[] =>
	access
		? [
				access.model,
				...(access.fallbackModels ?? []),
				access.taskModel,
				...(access.taskFallbackModels ?? [])
			]
		: [];

/** modelList with what it needs loaded: the default list (only without an own one) and the catalog. */
export async function loadModelList(
	db: AdminDbOrTx,
	access: ModelChoice | null | undefined,
	feature: ModelFeature
): Promise<string[]> {
	const own = access?.model || (feature === 'task' && access?.taskModel);
	const defaults = own ? [] : await getDefaultModels(db);
	await prepareModels([...listedIds(access), ...defaults]);
	return modelList(access, feature, defaults);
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

// Since these versions web search and fetch run inside code the API executes for them.
const WEB_TOOLS_WITH_CODE = 20260209;
const CODE_EXECUTION_CALLS = [
	'code_execution',
	'bash_code_execution',
	'text_editor_code_execution'
];

const runsCode = (tool: Anthropic.ToolUnion): boolean => {
	const version = 'type' in tool && /^web_(?:search|fetch)_(\d{8})$/.exec(tool.type ?? '');
	return !!version && Number(version[1]) >= WEB_TOOLS_WITH_CODE;
};

/**
 * The names the tool calls of an answer to these tools can have: the declared ones, and the
 * code execution that newer web tools bring along without a declaration.
 */
export function callableToolNames(tools: Anthropic.ToolUnion[]): Set<string> {
	const declared = tools.flatMap((tool) => ('name' in tool ? [tool.name] : []));
	return new Set([...declared, ...(tools.some(runsCode) ? CODE_EXECUTION_CALLS : [])]);
}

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
