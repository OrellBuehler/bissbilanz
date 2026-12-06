import {
	suggestForRemainingBudget,
	usualServings,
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

/** How far back the diary is read for what the user logs and how much of it. */
export const HISTORY_DAYS = 90;

export type HistoryEntry = {
	foodId: string | null;
	recipeId: string | null;
	servings: number;
	date: string;
	createdAt: string | null;
};

type DayEntry = HistoryEntry & Parameters<typeof sumEntries>[0][number] & { mealType: string };

export type FitSuggestion = { item: LogFoodItem; suggestion: BudgetSuggestion };

const entryKey = (entry: HistoryEntry): string | null =>
	entry.foodId ? `food:${entry.foodId}` : entry.recipeId ? `recipe:${entry.recipeId}` : null;

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const newestFirst = (a: HistoryEntry, b: HistoryEntry) =>
	compare(b.date, a.date) || compare(b.createdAt ?? '', a.createdAt ?? '');

/**
 * The foods and recipes the sheet already lists (favourites, recents and
 * whatever the diary holds) as suggestion candidates: each with the amount
 * the user usually logs of it and how often they did, read from `history`.
 * Without history the recents' last amount stands in, else one serving.
 */
export function budgetCandidates(items: LogFoodItem[], history: HistoryEntry[]): BudgetCandidate[] {
	const logged = new Map<string, HistoryEntry[]>();
	for (const entry of history) {
		const key = entryKey(entry);
		if (!key) continue;
		const entries = logged.get(key);
		if (entries) entries.push(entry);
		else logged.set(key, [entry]);
	}
	const seen = new Set<string>();
	const candidates: BudgetCandidate[] = [];
	for (const item of items) {
		if ((item.kind !== 'food' && item.kind !== 'recipe') || item.calories === null) continue;
		if (seen.has(item.key)) continue;
		seen.add(item.key);
		const entries = (logged.get(item.key) ?? []).sort(newestFirst);
		candidates.push({
			key: item.key,
			perServing: {
				calories: item.calories,
				protein: item.protein ?? 0,
				carbs: item.carbs ?? 0,
				fat: item.fat ?? 0,
				fiber: item.fiber ?? 0
			},
			usualServings:
				usualServings(entries.map((entry) => entry.servings)) ?? item.lastServings ?? 1,
			logCount: entries.length
		});
	}
	return candidates;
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
	const candidates = budgetCandidates(input.items, input.history);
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
