import {
	budgetCandidates,
	suggestForRemainingBudget,
	type BudgetCandidate,
	type BudgetMacro,
	type BudgetSuggestion
} from '$lib/utils/budget-suggestions';
import { activityAdjustmentOptions } from '$lib/utils/activity-goals';
import { sumEntries } from '$lib/utils/nutrition';
import { formatGrams } from '$lib/utils/number';
import type { Goals } from '$lib/utils/insights';
import { amountLabel, type LogFoodItem } from './items';
import * as m from '$lib/paraglide/messages';

export type HistoryEntry = {
	id: string;
	foodId: string | null;
	recipeId: string | null;
	servings: number;
	date: string;
	createdAt: string | null;
};

type DayEntry = HistoryEntry & Parameters<typeof sumEntries>[0][number] & { mealType: string };

export type FitSuggestion = { item: LogFoodItem; suggestion: BudgetSuggestion };

const entryKey = (entry: Pick<HistoryEntry, 'foodId' | 'recipeId'>): string | null =>
	entry.foodId ? `food:${entry.foodId}` : entry.recipeId ? `recipe:${entry.recipeId}` : null;

/**
 * The foods and recipes the sheet already lists (favourites, recents and
 * whatever the diary holds) as suggestion candidates, by the shared
 * budgetCandidates rule; a recent food's last amount stands in when the
 * diary on this device has none.
 */
export function fitCandidates(
	today: string,
	items: LogFoodItem[],
	history: HistoryEntry[]
): BudgetCandidate[] {
	const pool = items.flatMap((item) =>
		(item.kind === 'food' || item.kind === 'recipe') && item.calories !== null
			? [
					{
						key: item.key,
						perServing: {
							calories: item.calories,
							protein: item.protein ?? 0,
							carbs: item.carbs ?? 0,
							fat: item.fat ?? 0,
							fiber: item.fiber ?? 0
						},
						lastServings: item.lastServings ?? null
					}
				]
			: []
	);
	const logged = history.flatMap((entry) => {
		const key = entryKey(entry);
		if (!key) return [];
		const loggedAt = entry.createdAt ? Date.parse(entry.createdAt) : NaN;
		return [
			{
				id: entry.id,
				key,
				servings: entry.servings,
				date: entry.date,
				loggedAt: Number.isNaN(loggedAt) ? null : loggedAt
			}
		];
	});
	return budgetCandidates(today, pool, logged);
}

/** What "Fits what's left" shows for the day and meal the sheet logs to. */
export function fitSuggestions(input: {
	date: string;
	today: string;
	goals: Goals | null | undefined;
	activityCalories: number | null | undefined;
	preferences: Parameters<typeof activityAdjustmentOptions>[0];
	dayEntries: DayEntry[];
	mealType: string;
	items: LogFoodItem[];
	history: HistoryEntry[];
}): FitSuggestion[] {
	const candidates = fitCandidates(input.today, input.items, input.history);
	const items = new Map(input.items.map((item) => [item.key, item]));
	const loggedToday = input.dayEntries.flatMap((entry) => {
		const key = entryKey(entry);
		return key ? [{ key, mealType: entry.mealType }] : [];
	});
	return suggestForRemainingBudget({
		date: input.date,
		today: input.today,
		goals: input.goals,
		activityCalories: input.activityCalories,
		activity: activityAdjustmentOptions(input.preferences),
		eaten: sumEntries(input.dayEntries),
		mealType: input.mealType,
		loggedToday,
		candidates
	}).flatMap((suggestion) => {
		const item = items.get(suggestion.key);
		return item ? [{ item, suggestion }] : [];
	});
}

/** A suggestion's own row: its key leaves the same food's recent row closed, its amount is the proposed one. */
export const fitItem = ({ item, suggestion }: FitSuggestion): LogFoodItem => ({
	...item,
	key: `fits:${item.key}`,
	lastServings: suggestion.servings
});

/** What "+" on a suggestion logs: its row at the proposed amount. */
export const fitAdd = (fit: FitSuggestion) => ({
	item: fitItem(fit),
	servings: fit.suggestion.servings
});

const HELPS: Record<BudgetMacro, (inputs: { value: string }) => string> = {
	protein: m.ledger_fits_protein,
	carbs: m.ledger_fits_carbs,
	fat: m.ledger_fits_fat,
	fiber: m.ledger_fits_fiber
};

/** "225 g · +31 g protein": the proposed amount and the gap it closes most. */
export function fitCaption({ item, suggestion }: FitSuggestion): string {
	const amount = amountLabel(item, suggestion.servings);
	if (!suggestion.helps) return amount;
	const helps = HELPS[suggestion.helps]({ value: formatGrams(suggestion[suggestion.helps]) });
	return `${amount} · ${helps}`;
}
