import type { Goals } from '$lib/utils/insights';
import { adjustGoalsForActivity, type ActivityAdjustmentOptions } from '$lib/utils/activity-goals';
import { shiftDate } from '$lib/utils/dates';

export type BudgetMacros = {
	calories: number;
	protein: number;
	carbs: number;
	fat: number;
	fiber: number;
};

export type BudgetMacro = 'protein' | 'carbs' | 'fat' | 'fiber';

export type BudgetCandidate = {
	key: string;
	perServing: BudgetMacros;
	usualServings: number;
	logCount: number;
};

export type BudgetSuggestion = BudgetMacros & {
	key: string;
	servings: number;
	helps: BudgetMacro | null;
};

/** A food or recipe Log food lists; `lastServings` is the amount last logged, where known. */
export type BudgetPoolItem = {
	key: string;
	perServing: BudgetMacros;
	lastServings: number | null;
};

/** One diary entry; `loggedAt` is when it was logged, in epoch milliseconds. */
export type BudgetHistoryEntry = {
	id: string;
	key: string;
	servings: number;
	date: string;
	loggedAt: number | null;
};

export type BudgetSuggestionInput = {
	date: string;
	today: string;
	goals: Goals | null | undefined;
	activityCalories: number | null | undefined;
	activity: ActivityAdjustmentOptions;
	eaten: BudgetMacros;
	mealType: string;
	loggedToday: { key: string; mealType: string }[];
	candidates: BudgetCandidate[];
	limit?: number;
};

export const MIN_REMAINING_KCAL = 100;
export const BUDGET_SUGGESTION_LIMIT = 3;
/** How many days of the diary, today included, say what the user logs and how much of it. */
export const BUDGET_HISTORY_DAYS = 90;

const PORTIONS = [1, 0.75, 0.5];
const PROTEIN_BEHIND_WEIGHT = 2;
const MACROS = [
	['protein', 'proteinGoal'],
	['carbs', 'carbGoal'],
	['fat', 'fatGoal'],
	['fiber', 'fiberGoal']
] as const;

const mealKey = (mealType: string) => {
	const lower = mealType.toLowerCase();
	return lower === 'snack' ? 'snacks' : lower;
};

/**
 * The amount logged most often; a tie goes to the one logged last. `newestFirst`
 * lists every logged amount, the latest first. Null when nothing was logged.
 */
export function usualServings(newestFirst: number[]): number | null {
	const counts = new Map<number, number>();
	for (const servings of newestFirst) {
		if (servings > 0) counts.set(servings, (counts.get(servings) ?? 0) + 1);
	}
	let usual: number | null = null;
	let usualCount = 0;
	for (const servings of newestFirst) {
		const count = counts.get(servings) ?? 0;
		if (count > usualCount) {
			usual = servings;
			usualCount = count;
		}
	}
	return usual;
}

const compareKeys = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The first day of the history window that ends on `today`. */
export const budgetHistoryStart = (today: string) => shiftDate(today, 1 - BUDGET_HISTORY_DAYS);

const newestFirst = (a: BudgetHistoryEntry, b: BudgetHistoryEntry) =>
	compareKeys(b.date, a.date) ||
	(b.loggedAt ?? -Infinity) - (a.loggedAt ?? -Infinity) ||
	compareKeys(b.id, a.id);

/**
 * The suggestion candidates: each item once, the first time it is listed,
 * with the amount the user logs most often in the history window and how many
 * times they logged it there. Without history in the window the item's last
 * amount stands in, else one serving.
 */
export function budgetCandidates(
	today: string,
	items: BudgetPoolItem[],
	history: BudgetHistoryEntry[]
): BudgetCandidate[] {
	const start = budgetHistoryStart(today);
	const logged = new Map<string, BudgetHistoryEntry[]>();
	for (const entry of history) {
		if (entry.date < start || entry.date > today) continue;
		const entries = logged.get(entry.key);
		if (entries) entries.push(entry);
		else logged.set(entry.key, [entry]);
	}
	const seen = new Set<string>();
	const candidates: BudgetCandidate[] = [];
	for (const item of items) {
		if (seen.has(item.key)) continue;
		seen.add(item.key);
		const entries = (logged.get(item.key) ?? []).sort(newestFirst);
		const last = item.lastServings !== null && item.lastServings > 0 ? item.lastServings : null;
		candidates.push({
			key: item.key,
			perServing: item.perServing,
			usualServings: usualServings(entries.map((entry) => entry.servings)) ?? last ?? 1,
			logCount: entries.length
		});
	}
	return candidates;
}

/**
 * Foods and recipes from the user's own history that fit what is left of
 * today's budget, best first. Only for today, with a calorie goal and at least
 * MIN_REMAINING_KCAL left of it (activity credited as everywhere else). Each
 * candidate is proposed at its usual amount, or three quarters or half of it,
 * whichever is the largest that stays within the calories left; one that does
 * not fit even at half is dropped. Candidates are ranked by how much of the
 * open protein, carb, fat and fiber gaps they close, each gap weighted by how
 * much of its goal is still open, protein's twice while it lags behind the
 * calories; then by how often they were logged, then by key. Something
 * already logged to this meal today is only suggested when nothing else fits.
 * Pinned by tests/fixtures/shared/budget-suggestions.json for web, Kotlin
 * and Swift.
 */
export function suggestForRemainingBudget(input: BudgetSuggestionInput): BudgetSuggestion[] {
	const limit = input.limit ?? BUDGET_SUGGESTION_LIMIT;
	if (input.date !== input.today || limit <= 0) return [];
	if (!input.goals || !(input.goals.calorieGoal > 0)) return [];

	const goals = adjustGoalsForActivity(input.goals, input.activityCalories, input.activity)!;
	const remaining = goals.calorieGoal - input.eaten.calories;
	if (!(remaining >= MIN_REMAINING_KCAL)) return [];

	const calorieShare = remaining / goals.calorieGoal;
	const gaps = MACROS.map(([macro, goalKey]) => {
		const goal = goals[goalKey];
		const open = goal > 0 ? Math.max(0, goal - input.eaten[macro]) : 0;
		const share = goal > 0 ? open / goal : 0;
		const weight =
			macro === 'protein' && share > calorieShare ? share * PROTEIN_BEHIND_WEIGHT : share;
		return { macro, goal, open, weight };
	});

	const meal = mealKey(input.mealType);
	const inMeal = new Set(
		input.loggedToday.filter((entry) => mealKey(entry.mealType) === meal).map((entry) => entry.key)
	);

	const seen = new Set<string>();
	const ranked: (BudgetSuggestion & { score: number; logCount: number; repeat: boolean })[] = [];
	for (const candidate of input.candidates) {
		if (seen.has(candidate.key)) continue;
		seen.add(candidate.key);

		const per = candidate.perServing;
		if (!(per.calories > 0)) continue;
		const usual = candidate.usualServings > 0 ? candidate.usualServings : 1;
		const portion = PORTIONS.find((p) => per.calories * (p * usual) <= remaining);
		if (portion === undefined) continue;
		const servings = portion * usual;

		const amounts: BudgetMacros = {
			calories: per.calories * servings,
			protein: per.protein * servings,
			carbs: per.carbs * servings,
			fat: per.fat * servings,
			fiber: per.fiber * servings
		};
		let score = 0;
		let helps: BudgetMacro | null = null;
		let best = 0;
		for (const gap of gaps) {
			if (!(gap.goal > 0)) continue;
			const contribution = gap.weight * (Math.min(amounts[gap.macro], gap.open) / gap.goal);
			score += contribution;
			if (contribution > best) {
				best = contribution;
				helps = gap.macro;
			}
		}

		ranked.push({
			key: candidate.key,
			servings,
			...amounts,
			helps,
			score,
			logCount: candidate.logCount,
			repeat: inMeal.has(candidate.key)
		});
	}

	ranked.sort((a, b) => b.score - a.score || b.logCount - a.logCount || compareKeys(a.key, b.key));
	const fresh = ranked.filter((suggestion) => !suggestion.repeat);
	return (fresh.length > 0 ? fresh : ranked)
		.slice(0, limit)
		.map(({ score: _score, logCount: _logCount, repeat: _repeat, ...suggestion }) => suggestion);
}
