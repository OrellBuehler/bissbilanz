import type { FillRules } from '$lib/meal-plan/types';

export const FILL_RULES_KEY = 'bissbilanz_fill_rules';

export const DEFAULT_FILL_RULES: FillRules = {
	mealTypes: ['Lunch', 'Dinner'],
	onlyRated: false,
	maxPerWeek: 2,
	useLeftovers: true
};

function readJson(raw: string | null): Partial<FillRules> {
	try {
		return (JSON.parse(raw ?? '{}') as Partial<FillRules> | null) ?? {};
	} catch {
		return {};
	}
}

/** The rules as stored on this device; what is missing or unreadable is the default. */
export function parseFillRules(raw: string | null): FillRules {
	const stored = readJson(raw);
	const mealTypes = Array.isArray(stored.mealTypes)
		? stored.mealTypes.filter((type) => typeof type === 'string')
		: [];
	const max = stored.maxPerWeek;
	return {
		mealTypes: mealTypes.length > 0 ? mealTypes : DEFAULT_FILL_RULES.mealTypes,
		onlyRated: stored.onlyRated === true,
		maxPerWeek:
			Number.isInteger(max) && max! >= 1 && max! <= 7 ? max! : DEFAULT_FILL_RULES.maxPerWeek,
		useLeftovers: stored.useLeftovers !== false
	};
}

/** The chosen meal types in the user's order; one that is gone counts as not chosen. */
export function chosenMealTypes(rules: FillRules, available: string[]): string[] {
	const chosen = available.filter((type) => rules.mealTypes.includes(type));
	return chosen.length > 0
		? chosen
		: available.filter((type) => DEFAULT_FILL_RULES.mealTypes.includes(type));
}

/** Ticks or unticks a meal type; the last one stays. */
export function toggleMealType(chosen: string[], type: string): string[] {
	if (!chosen.includes(type)) return [...chosen, type];
	return chosen.length > 1 ? chosen.filter((other) => other !== type) : chosen;
}
