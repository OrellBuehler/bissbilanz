import { config } from '$lib/server/env';
import { OPENROUTER_MODEL_PREFIX, type ModelProvider } from './model-ids';

export { modelProviderValues, type ModelProvider } from './model-ids';

export const providerOf = (model: string): ModelProvider =>
	model.startsWith(OPENROUTER_MODEL_PREFIX) ? 'openrouter' : 'anthropic';

/** The model name the provider's API takes: the OpenRouter slug without the prefix. */
export const providerModelOf = (model: string): string =>
	providerOf(model) === 'openrouter' ? model.slice(OPENROUTER_MODEL_PREFIX.length) : model;

export const openRouterModelId = (slug: string): string => `${OPENROUTER_MODEL_PREFIX}${slug}`;

export function openRouterApiKey(): string | undefined {
	return config.openrouter?.apiKey;
}

export function isOpenRouterConfigured(): boolean {
	return !!config.openrouter?.apiKey;
}
