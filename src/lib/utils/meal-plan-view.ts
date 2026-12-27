import { eatenServings, leftoverRest } from '$lib/meal-plan/plan';
import { orderBrand, knownCategory } from '$lib/meal-plan/food-match';
import { shoppingAmount, type CookingRow, type ShoppingGroup } from '$lib/meal-plan/shopping';
import type { PlannedMeal, PlanWeek, ShoppingItem, ShoppingUse } from '$lib/meal-plan/types';
import { appLocale } from '$lib/utils/ledger-dates';
import { orderMealTypes } from '$lib/utils/meals';
import { mealLabel } from '$lib/utils/meal-label';
import { formatNumber, formatServings } from '$lib/utils/number';
import * as m from '$lib/paraglide/messages';

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat(appLocale(), { ...options, timeZone: 'UTC' }).format(
		new Date(`${date}T00:00:00Z`)
	);

/** "Di" / "Tue". */
export const shortWeekday = (date: string): string =>
	format(date, { weekday: 'short' }).replace('.', '');

/** "Mo 28" / "Mon 28". */
export const weekdayDayLabel = (date: string): string =>
	`${shortWeekday(date)} ${format(date, { day: 'numeric' })}`;

const dayMonth = (date: string): string => format(date, { day: 'numeric', month: 'short' });

/** "Mo 28. Dez." / "Mon 28 Dec". */
export const planDayLabel = (date: string): string => `${shortWeekday(date)} ${dayMonth(date)}`;

export const rangeText = (from: string, to: string) => ({
	from: dayMonth(from),
	to: dayMonth(to)
});

export const weekEyebrow = (week: Pick<PlanWeek, 'isoWeek' | 'start' | 'end'>): string =>
	m.mealplan_week_eyebrow({ week: week.isoWeek, ...rangeText(week.start, week.end) });

/** The meal's name in a narrow column: "Mittag" rather than "Mittagessen". */
export function mealShortLabel(mealType: string): string {
	switch (mealType) {
		case 'Breakfast':
			return m.mealplan_meal_breakfast();
		case 'Lunch':
			return m.mealplan_meal_lunch();
		case 'Dinner':
			return m.mealplan_meal_dinner();
		case 'Snacks':
			return m.mealplan_meal_snacks();
		default:
			return mealLabel(mealType);
	}
}

/** The meals of a day every week view offers, filled or not. */
export const DEFAULT_SLOTS = ['Breakfast', 'Lunch', 'Dinner'];

/** The meal types to list, in the user's order: the default slots and whatever is planned. */
export const planMealTypes = (
	meals: Pick<PlannedMeal, 'mealType'>[],
	mealOrder: string[] | null | undefined,
	slots: readonly string[] = DEFAULT_SLOTS
): string[] => {
	const used = new Set(meals.map((meal) => meal.mealType));
	return orderMealTypes([...used], mealOrder).filter(
		(type) => used.has(type) || slots.includes(type)
	);
};

/** The kcal of the user's own servings; null when unknown. */
export const mealKcal = (meal: Pick<PlannedMeal, 'calories' | 'servings'>): number | null =>
	meal.calories === null ? null : meal.calories * meal.servings;

/** The second line of a planned meal; only what applies. */
export function mealCaption(meal: PlannedMeal, meals: PlannedMeal[]): string[] {
	const parts: string[] = [];
	if (meal.servings !== 1) {
		parts.push(m.mealplan_servings_n({ value: formatServings(meal.servings) }));
	}
	if (meal.people > 1) parts.push(m.mealplan_for_people({ value: meal.people }));
	if (meal.cookedServings !== null && meal.cookedServings > meal.servings) {
		parts.push(m.mealplan_cooks({ value: formatServings(meal.cookedServings) }));
	}
	const rest = leftoverRest(meals, meal);
	if (rest > 0) {
		parts.push(
			(rest === 1 ? m.mealplan_left_over_one : m.mealplan_left_over)({
				value: formatServings(rest)
			})
		);
	}
	if (meal.leftoverOfId !== null) {
		const cook = meals.find((other) => other.id === meal.leftoverOfId);
		if (cook) parts.push(m.mealplan_leftovers_from({ day: shortWeekday(cook.date) }));
	}
	if (meal.quickName !== null && meal.calories !== null) parts.push(m.mealplan_estimated());
	return parts;
}

/** Servings cooked in all for a meal as edited; stored only when more than is eaten. */
export function storedCookedServings(
	meals: PlannedMeal[],
	meal: PlannedMeal,
	cooked: number
): number | null {
	const eaten = eatenServings(
		meals.map((other) => (other.id === meal.id ? meal : other)),
		meal
	);
	return cooked > eaten ? cooked : null;
}

/** "Di Abend 2, Mi Mittag 2, 2 bleiben übrig": who eats what of a cooked recipe. */
export function cookingCaption(row: CookingRow, cooked: number): string {
	const eaten = row.eaten.reduce((total, part) => total + part.servings, 0);
	const rest = Math.round((cooked - eaten) * 100) / 100;
	return [
		...row.eaten.map(
			(part) =>
				`${shortWeekday(part.date)} ${mealShortLabel(part.mealType)} ${formatServings(part.servings)}`
		),
		...(rest > 0
			? [
					(rest === 1 ? m.mealplan_left_over_one : m.mealplan_left_over)({
						value: formatServings(rest)
					})
				]
			: [])
	].join(', ');
}

const MAX_USES = 3;

/** What an item is for: the recipes and meals that need it, the first three. */
export function usesCaption(item: Pick<ShoppingItem, 'fromPlan' | 'uses'>): string {
	if (!item.fromPlan) return m.shopping_added_by_you();
	const label = (use: ShoppingUse) =>
		use.name ?? `${shortWeekday(use.date)} ${mealShortLabel(use.mealType)}`;
	const parts = [...new Set(item.uses.map(label))];
	return parts.length > MAX_USES ? `${parts.slice(0, MAX_USES).join(', ')} …` : parts.join(', ');
}

/** "2 × 450 g", "700 g", "1.2 kg", "3 ×". */
export function amountText(item: Pick<ShoppingItem, 'amount' | 'unit' | 'count'>): string {
	const { count, value, unit } = shoppingAmount(item);
	const times = count ? `${formatNumber(count)} ×` : '';
	const size = value === null ? '' : `${formatNumber(value)} ${unit}`;
	return [times, size].filter(Boolean).join(' ');
}

const CATEGORY_TITLES: Record<string, () => string> = {
	produce: m.shopping_category_produce,
	bakery: m.shopping_category_bakery,
	chilled: m.shopping_category_chilled,
	frozen: m.shopping_category_frozen,
	pantry: m.shopping_category_pantry,
	drinks: m.shopping_category_drinks,
	snacks: m.shopping_category_snacks,
	household: m.shopping_category_household,
	other: m.shopping_category_other
};

export function categoryTitle(category: string): string {
	const brand = orderBrand(category);
	return brand ? m.shopping_order_from({ brand }) : CATEGORY_TITLES[knownCategory(category)]();
}

/** The open items as plain text, by department. */
export function shareText(groups: ShoppingGroup[]): string {
	const sections = groups.flatMap((group) => {
		const open = group.items.filter((item) => !item.checked);
		if (open.length === 0) return [];
		const rows = open.map((item) =>
			['- ' + item.name, amountText(item)].filter(Boolean).join(', ')
		);
		return [[categoryTitle(group.category), ...rows].join('\n')];
	});
	return [m.shopping_nav(), ...sections].join('\n\n');
}

/** The first and last day the open items of the plan are needed on. */
export function openUseRange(items: ShoppingItem[]): { from: string; to: string } | null {
	const dates = items
		.filter((item) => !item.checked)
		.flatMap((item) => item.uses.map((use) => use.date))
		.sort();
	return dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null;
}
