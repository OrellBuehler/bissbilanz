// Free of imports, so the response schemas can name the providers without loading the runtime.
export const modelProviderValues = ['anthropic', 'openrouter'] as const;
export type ModelProvider = (typeof modelProviderValues)[number];

export const OPENROUTER_MODEL_PREFIX = 'openrouter:';

// An OpenRouter slug: author/model, optionally :variant. ':online' turns on OpenRouter's
// billed web search behind the budget's back, so it is never accepted.
const OPENROUTER_SLUG = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*(:[a-z0-9-]+)?$/;

export const isOpenRouterSlug = (slug: string): boolean =>
	slug.length <= 200 && OPENROUTER_SLUG.test(slug) && !slug.endsWith(':online');

export const isOpenRouterModelId = (id: string): boolean =>
	id.startsWith(OPENROUTER_MODEL_PREFIX) &&
	isOpenRouterSlug(id.slice(OPENROUTER_MODEL_PREFIX.length));
