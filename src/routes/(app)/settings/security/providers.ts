import * as m from '$lib/paraglide/messages';

const LABELS: Record<string, () => string> = {
	infomaniak: m.provider_infomaniak,
	google: m.provider_google,
	apple: m.provider_apple
};

export const providerLabel = (provider: string): string => LABELS[provider]?.() ?? provider;
