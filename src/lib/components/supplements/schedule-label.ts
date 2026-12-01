import * as m from '$lib/paraglide/messages';

const DAY_LABELS = [
	m.supplements_day_sun,
	m.supplements_day_mon,
	m.supplements_day_tue,
	m.supplements_day_wed,
	m.supplements_day_thu,
	m.supplements_day_fri,
	m.supplements_day_sat
];

/** "Daily", "Every other day", "Mon, Thu" in the app language. */
export function scheduleLabel(scheduleType: string, scheduleDays: number[] | null): string {
	switch (scheduleType) {
		case 'daily':
			return m.supplements_schedule_daily();
		case 'every_other_day':
			return m.supplements_schedule_every_other_day();
		case 'weekly':
		case 'specific_days':
			if (!scheduleDays || scheduleDays.length === 0) return m.supplements_schedule_specific_days();
			// Monday first, as the week is shown everywhere else.
			return [...scheduleDays]
				.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
				.map((d) => DAY_LABELS[d]?.() ?? '')
				.join(', ');
		default:
			return '';
	}
}

/** "Morning", "Noon", "Evening"; null for anytime. */
export function timeOfDayLabel(timeOfDay: string | null | undefined): string | null {
	switch (timeOfDay) {
		case 'morning':
			return m.supplements_time_morning();
		case 'noon':
			return m.supplements_time_noon();
		case 'evening':
			return m.supplements_time_evening();
		default:
			return null;
	}
}

type Ingredient = { food?: { name?: string | null; ingredientsText?: string | null } | null };

/** The dosage shown after the name: "300 mg" for one ingredient, "2 ingredients" for more. */
export function dosageSummary(ingredients: Ingredient[] | null | undefined): string {
	if (!ingredients || ingredients.length === 0) return '';
	if (ingredients.length === 1) return ingredients[0].food?.ingredientsText ?? '';
	return m.supplements_ingredient_count({ count: String(ingredients.length) });
}

/** "EPA 500 mg, DHA 250 mg": what a multi-ingredient supplement contains. */
export function ingredientList(ingredients: Ingredient[] | null | undefined): string {
	if (!ingredients || ingredients.length < 2) return '';
	return ingredients
		.map((ing) => [ing.food?.name, ing.food?.ingredientsText].filter(Boolean).join(' '))
		.join(', ');
}
