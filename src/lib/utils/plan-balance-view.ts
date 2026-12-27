import { planBalance } from '$lib/meal-plan/balance';
import { planWeek } from '$lib/meal-plan/plan';
import type {
	BalanceGroup,
	BalanceRow,
	FillPick,
	PlanFood,
	PlannedMeal,
	PlanRecipe
} from '$lib/meal-plan/types';
import type { MacroKey } from '$lib/utils/colors';
import { formatKcal, formatNumber } from '$lib/utils/number';
import * as m from '$lib/paraglide/messages';

const GROUPS: Record<BalanceGroup, { label: () => string; hint: () => string }> = {
	produce: { label: m.mealplan_group_produce, hint: m.mealplan_group_produce_hint },
	legumes: { label: m.mealplan_group_legumes, hint: m.mealplan_group_legumes_hint },
	meat: { label: m.mealplan_group_meat, hint: m.mealplan_group_meat_hint },
	fish: { label: m.mealplan_group_fish, hint: m.mealplan_group_fish_hint },
	nuts: { label: m.mealplan_group_nuts, hint: m.mealplan_group_nuts_hint },
	sweets: { label: m.mealplan_group_sweets, hint: m.mealplan_group_sweets_hint }
};

function valueText(row: BalanceRow, days: number): string {
	const value = formatNumber(row.value);
	switch (row.group) {
		case 'produce':
		case 'sweets':
			return value;
		case 'nuts':
			return days === 1
				? m.mealplan_days_of_one({ value })
				: m.mealplan_days_of({ value, total: days });
		default:
			return m.mealplan_times({ value });
	}
}

function verdictWord({ group, verdict }: BalanceRow): string {
	if (verdict === 'below') return m.mealplan_verdict_below();
	if (verdict === 'above') return m.mealplan_verdict_above();
	return group === 'meat' || group === 'sweets'
		? m.mealplan_verdict_within()
		: m.mealplan_verdict_met();
}

export const groupView = (row: BalanceRow, days: number) => ({
	group: row.group,
	label: GROUPS[row.group].label(),
	hint: GROUPS[row.group].hint(),
	value: valueText(row, days),
	verdict: row.verdict,
	word: verdictWord(row)
});

export type GoalRow = {
	key: MacroKey;
	label: string;
	value: number;
	goal: number;
	unit: string;
};

type Goals = {
	calorieGoal: number;
	proteinGoal: number;
	carbGoal: number;
	fatGoal: number;
	fiberGoal: number;
};

/** The average planned day against the base goals; macros without a goal are left out. */
export function goalRows(
	average: ReturnType<typeof planWeek>['average'],
	goals: Partial<Goals> | null | undefined
): GoalRow[] {
	if (!average) return [];
	const rows: [MacroKey, string, number | undefined, string][] = [
		['calories', m.macro_calories(), goals?.calorieGoal, ''],
		['protein', m.macro_protein(), goals?.proteinGoal, ' g'],
		['carbs', m.macro_carbs(), goals?.carbGoal, ' g'],
		['fat', m.macro_fat(), goals?.fatGoal, ' g'],
		['fiber', m.macro_fiber(), goals?.fiberGoal, ' g']
	];
	return rows.flatMap(([key, label, goal, unit]) =>
		goal && goal > 0
			? [{ key, label, value: Math.round(average[key]), goal: Math.round(goal), unit }]
			: []
	);
}

/** The picks as planned meals, with the protein of their dish. */
export const picksAsMeals = (picks: FillPick[], protein: Map<string, number>): PlannedMeal[] =>
	picks.map((pick) => ({
		id: pick.id,
		date: pick.date,
		mealType: pick.mealType,
		foodId: pick.foodId,
		recipeId: pick.recipeId,
		servings: pick.servings,
		people: 1,
		cookedServings: pick.cookedServings,
		leftoverOfId: pick.leftoverOfId,
		quickName: null,
		quickCalories: null,
		quickProtein: null,
		quickCarbs: null,
		quickFat: null,
		quickFiber: null,
		name: pick.name,
		calories: pick.calories,
		protein: protein.get(pick.recipeId ? `recipe:${pick.recipeId}` : `food:${pick.foodId}`) ?? null,
		carbs: null,
		fat: null,
		fiber: null,
		logged: false
	}));

export type AfterRow = {
	key: string;
	label: string;
	value: string;
	verdict?: BalanceRow['verdict'];
	word?: string;
};

/** What the week looks like with the picks: the day's figures and every group that changes. */
export function afterRows(input: {
	meals: PlannedMeal[];
	added: PlannedMeal[];
	date: string;
	foods: PlanFood[];
	recipes: PlanRecipe[];
	goals: Partial<Goals> | null | undefined;
}): AfterRow[] {
	const { date, foods, recipes, goals } = input;
	const after = [...input.meals, ...input.added];
	const average = planWeek(after, date).average;
	const before = planBalance({ meals: input.meals, date, foods, recipes });
	const balance = planBalance({ meals: after, date, foods, recipes });
	const day: AfterRow[] = [];
	if (average) {
		const calories = formatKcal(average.calories);
		const protein = formatNumber(Math.round(average.protein));
		day.push({
			key: 'calories',
			label: m.mealplan_after_calories(),
			value: goals?.calorieGoal ? `${calories} / ${formatKcal(goals.calorieGoal)}` : calories
		});
		day.push({
			key: 'protein',
			label: m.mealplan_after_protein(),
			value: goals?.proteinGoal
				? `${protein} / ${formatNumber(Math.round(goals.proteinGoal))} g`
				: `${protein} g`
		});
	}
	const changed = balance.groups.flatMap((row) => {
		const old = before.groups.find((other) => other.group === row.group);
		if (old && old.value === row.value && old.verdict === row.verdict) return [];
		const view = groupView(row, balance.days);
		return [
			{
				key: row.group,
				label: view.label,
				value: view.value,
				verdict: row.verdict,
				word: view.word
			}
		];
	});
	return [...day, ...changed];
}
