import * as m from '$lib/paraglide/messages';
import {
	SCHEDULE_LAST_DAY,
	supplementScheduleRule,
	type ScheduledSupplement,
	type ScheduleRule
} from '$lib/utils/supplement-schedule';

const DAY_LABELS = [
	m.supplements_day_sun,
	m.supplements_day_mon,
	m.supplements_day_tue,
	m.supplements_day_wed,
	m.supplements_day_thu,
	m.supplements_day_fri,
	m.supplements_day_sat
];

const mondayFirst = (a: number, b: number) => ((a + 6) % 7) - ((b + 6) % 7);

/** "Mon, Thu": the weekdays, Monday first. */
function weekdayList(weekdays: number[]): string {
	return [...weekdays]
		.sort(mondayFirst)
		.map((d) => DAY_LABELS[d]?.() ?? '')
		.join(', ');
}

/** "1, 15, last day" / "1., 15., letzten Tag": the days of the month, the last day at the end. */
function monthDayList(monthDays: number[]): string {
	const lastDayLast = (d: number) => (d === SCHEDULE_LAST_DAY ? 32 : d);
	return [...monthDays]
		.sort((a, b) => lastDayLast(a) - lastDayLast(b))
		.map((d) =>
			d === SCHEDULE_LAST_DAY
				? m.ledger_day_schedule_month_day_last()
				: m.ledger_day_schedule_month_day({ day: String(d) })
		)
		.join(', ');
}

/**
 * A schedule in words, in the app language: "Daily", "Every other day", "Every 3 days",
 * "Mon, Thu", "Every other week: Mon, Thu", "Monthly on day 1, 15", "Every 3 months on the last day".
 * The mobile apps use the same wordings (keys `ledger_day_schedule_*` and `supplements_*`).
 */
export function scheduleRuleLabel(rule: ScheduleRule | null): string {
	if (!rule) return '';
	const n = String(rule.interval);
	switch (rule.freq) {
		case 'daily':
			if (rule.interval === 1) return m.supplements_schedule_daily();
			if (rule.interval === 2) return m.supplements_schedule_every_other_day();
			return m.ledger_day_schedule_every_n_days({ n });
		case 'weekly': {
			const days = weekdayList(rule.weekdays);
			if (rule.interval === 1) return days;
			if (rule.interval === 2) return m.ledger_day_schedule_every_other_week({ days });
			return m.ledger_day_schedule_every_n_weeks({ n, days });
		}
		case 'monthly': {
			const days = monthDayList(rule.monthDays);
			const lastOnly = rule.monthDays.length === 1 && rule.monthDays[0] === SCHEDULE_LAST_DAY;
			if (rule.interval === 1) {
				return lastOnly
					? m.ledger_day_schedule_monthly_last()
					: m.ledger_day_schedule_monthly({ days });
			}
			if (rule.interval === 2) {
				return lastOnly
					? m.ledger_day_schedule_every_other_month_last()
					: m.ledger_day_schedule_every_other_month({ days });
			}
			return lastOnly
				? m.ledger_day_schedule_every_n_months_last({ n })
				: m.ledger_day_schedule_every_n_months({ n, days });
		}
	}
}

/**
 * The label of a supplement's schedule: its recurrence rule when it has one, else the legacy
 * fields. A weekly schedule with no days (unreadable) says "Specific days"; anything else unknown is empty.
 */
export function scheduleLabel(supplement: ScheduledSupplement): string {
	const rule = supplementScheduleRule(supplement);
	if (rule) return scheduleRuleLabel(rule);
	return supplement.scheduleType === 'weekly' || supplement.scheduleType === 'specific_days'
		? m.supplements_schedule_specific_days()
		: '';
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
