import * as m from '$lib/paraglide/messages';
import { appLocale } from '$lib/utils/ledger-dates';

export const MAX_BUDGET_USD = 1000;

// The answer lengths offered for the chat, within the range the API takes.
export const CHAT_ANSWER_TOKENS = [16_000, 32_000, 64_000, 128_000];

export function formatUsd(value: number, locale: string = appLocale()): string {
	return new Intl.NumberFormat(locale, {
		style: 'currency',
		currency: 'USD',
		minimumFractionDigits: 2,
		maximumFractionDigits: 2
	}).format(value);
}

// Prices per 1M tokens of cheap models need more than cents (0.075).
export function formatPrice(value: number, locale: string = appLocale()): string {
	return new Intl.NumberFormat(locale, {
		style: 'currency',
		currency: 'USD',
		minimumFractionDigits: 2,
		maximumFractionDigits: 4
	}).format(value);
}

export function formatTokens(value: number, locale: string = appLocale()): string {
	return new Intl.NumberFormat(locale).format(value);
}

// A price in USD per 1M tokens: 0 or more, a comma as the decimal separator works too.
export function parsePriceInput(text: string): number | null {
	const trimmed = text.trim();
	if (!/^\d+([.,]\d{1,6})?$/.test(trimmed)) return null;
	const value = Number(trimmed.replace(',', '.'));
	return Number.isFinite(value) && value <= 10_000 ? value : null;
}

export type ModelGroup<T> = { provider: string; models: T[] };

/** Models grouped by provider in the order they come, Anthropic's first. */
export function groupByProvider<T extends { provider?: string }>(models: T[]): ModelGroup<T>[] {
	const groups: ModelGroup<T>[] = [];
	for (const model of models) {
		const provider = model.provider ?? 'anthropic';
		const group = groups.find((entry) => entry.provider === provider);
		if (group) group.models.push(model);
		else groups.push({ provider, models: [model] });
	}
	return groups;
}

const MODEL_PROVIDER_LABELS: Record<string, string> = {
	anthropic: 'Anthropic',
	openrouter: 'OpenRouter'
};

export const modelProviderLabel = (provider: string): string =>
	MODEL_PROVIDER_LABELS[provider] ?? provider;

export function formatDateTime(value: string, locale: string = appLocale()): string {
	return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
		new Date(value)
	);
}

export function formatDate(value: string, locale: string = appLocale()): string {
	return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(value));
}

export function formatDayLabel(isoDay: string, locale: string = appLocale()): string {
	return new Intl.DateTimeFormat(locale, {
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC'
	}).format(new Date(`${isoDay}T00:00:00Z`));
}

export type BudgetInput = { ok: true; value: number | null } | { ok: false };

// Empty means "use the default budget". Accepts a comma as the decimal separator.
export function parseBudgetInput(text: string): BudgetInput {
	const trimmed = text.trim();
	if (trimmed === '') return { ok: true, value: null };
	if (!/^\d+([.,]\d{1,2})?$/.test(trimmed)) return { ok: false };
	const value = Number(trimmed.replace(',', '.'));
	if (!Number.isFinite(value) || value > MAX_BUDGET_USD) return { ok: false };
	return { ok: true, value };
}

export function budgetToInput(value: number | null): string {
	return value === null ? '' : String(value);
}

const PROVIDER_LABELS: Record<string, string> = {
	infomaniak: 'Infomaniak',
	google: 'Google',
	apple: 'Apple'
};

export function providerLabel(provider: string): string {
	return provider === 'local' ? m.signin_password() : (PROVIDER_LABELS[provider] ?? provider);
}

export const signInText = (providers: string[]): string => providers.map(providerLabel).join(' · ');

export type ModelLabel = { id: string; label: string };

// Models in one list, as the API allows.
export const MAX_LISTED_MODELS = 5;

/** The stored list of a feature in order; empty when it uses another list. */
export const listOf = (first: string | null | undefined, fallbacks?: string[]): string[] =>
	first ? [first, ...(fallbacks ?? [])] : [];

export const modelListText = (models: ModelLabel[], ids: string[]): string =>
	ids.map((id) => modelLabel(models, id)).join(', ');

/** The list with the item at index moved one place up (-1) or down (1). */
export function moveItem<T>(list: T[], index: number, by: -1 | 1): T[] {
	const target = index + by;
	if (target < 0 || target >= list.length) return list;
	const next = [...list];
	[next[index], next[target]] = [next[target]!, next[index]!];
	return next;
}

export function modelLabel(models: ModelLabel[], id: string): string {
	return models.find((model) => model.id === id)?.label ?? id;
}

export function initialOf(user: { name: string | null; email: string | null }): string {
	return (user.name || user.email || '?').charAt(0).toUpperCase();
}
