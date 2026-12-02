import { afterEach, describe, expect, test, vi } from 'vitest';
import { INSIGHT_GROUPS } from '$lib/insights/groups';
import type { AnalyticsBundle } from '$lib/insights/sources';

const app = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('$lib/paraglide/runtime', async (importOriginal) => ({
	...(await importOriginal<object>()),
	getLocale: () => app.locale
}));

afterEach(() => {
	app.locale = 'en';
});

const bundle = (parts: Partial<AnalyticsBundle>) =>
	({ mealTiming30: [], weightFood90: [], ...parts }) as unknown as AnalyticsBundle;

const day = (offset: number) => {
	const d = new Date(Date.UTC(2026, 10, 1 + offset));
	return d.toISOString().slice(0, 10);
};

describe('insight group teasers', () => {
	test('the eating window teaser uses the card’s own analysis', () => {
		const meals = Array.from({ length: 3 }, (_, i) => [
			{
				date: day(i),
				mealType: 'Breakfast',
				eatenAt: `${day(i)}T08:00:00Z`,
				calories: 400,
				foodName: 'Oats'
			},
			{
				date: day(i),
				mealType: 'Dinner',
				eatenAt: `${day(i)}T19:00:00Z`,
				calories: 700,
				foodName: 'Bowl'
			}
		]).flat();
		const teaser = INSIGHT_GROUPS['nutrition-correlations'].teaser(
			bundle({ mealTiming30: meals as never })
		);
		expect(teaser).toMatch(/11 h/);
		expect(INSIGHT_GROUPS['nutrition-correlations'].teaser(bundle({}))).toBeNull();
	});

	test('the weight teaser signs the weekly rate with a true minus', () => {
		const rows = [
			{ date: day(0), movingAvg: 80, weightKg: 80, calories: 2000 },
			{ date: day(14), movingAvg: 79, weightKg: 79, calories: 1900 }
		];
		const teaser = INSIGHT_GROUPS['weight-insights'].teaser(
			bundle({ weightFood90: rows as never })
		);
		expect(teaser).toContain('−0.5');
		expect(
			INSIGHT_GROUPS['weight-insights'].teaser(bundle({ weightFood90: rows.slice(0, 1) as never }))
		).toBeNull();
	});

	test('the sleep teaser prints the average hours in the app language', () => {
		const nights = bundle({
			sleepFood60: [{ sleepDurationMinutes: 450 }, { sleepDurationMinutes: 420 }] as never
		});
		expect(INSIGHT_GROUPS['sleep-insights'].teaser(nights)).toBe('7.3 h average sleep');
		app.locale = 'de';
		expect(INSIGHT_GROUPS['sleep-insights'].teaser(nights)).toBe('7,3 h Schlaf im Durchschnitt');
		expect(
			INSIGHT_GROUPS['sleep-insights'].teaser(bundle({ sleepFood60: [] as never }))
		).toBeNull();
	});
});
