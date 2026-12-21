import { afterEach, describe, expect, test, vi } from 'vitest';
import { inkShade, CHART_COLORS } from '$lib/colors';
import { NOVA_CLASS, NUTRI_SCORE_CLASS } from '$lib/utils/colors';
import {
	chartLocale,
	goalLine,
	shortDateTick,
	sparseTicks,
	weekdayName
} from '$lib/components/charts/ledger-chart';
import {
	clockFromMinutes,
	correlationStrength,
	correlationTone,
	minutesFromClock,
	scoreBand,
	scoreTone,
	signed,
	STATUS_TEXT
} from '$lib/components/insights/ledger-insights';
import { duplicateReasonLabel } from '$lib/components/foods/duplicates';
import {
	dosageSummary,
	ingredientList,
	scheduleLabel,
	timeOfDayLabel
} from '$lib/components/supplements/schedule-label';
import { perServing } from '$lib/utils/recipe-serving';

const app = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('$lib/paraglide/runtime', async (importOriginal) => ({
	...(await importOriginal<object>()),
	getLocale: () => app.locale
}));

afterEach(() => {
	app.locale = 'en';
});

describe('colours', () => {
	test('ink shades step from solid ink to lighter opaque mixes', () => {
		expect(inkShade(0)).toBe('var(--ink)');
		expect(inkShade(1)).toBe('color-mix(in srgb, var(--ink) 62%, var(--ground))');
		expect(inkShade(3)).toContain('18%');
		expect(inkShade(6)).toContain('9%');
		expect(inkShade(20)).toContain(' 8%');
		expect(CHART_COLORS.water).toBe('var(--water)');
	});

	test('Nutri-Score and NOVA marks fill with their official colour and readable text', () => {
		expect(NUTRI_SCORE_CLASS.a).toBe('bg-nutri-a text-on-nutri-a');
		expect(NUTRI_SCORE_CLASS.e).toBe('bg-nutri-e text-on-nutri-e');
		expect(NOVA_CLASS[1]).toBe('bg-nova-1 text-on-nova-1');
		expect(NOVA_CLASS[4]).toBe('bg-nova-4 text-on-nova-4');
	});
});

describe('chart helpers', () => {
	test('dates and weekdays follow the app language', () => {
		expect(chartLocale()).toBe('en-GB');
		expect(shortDateTick('2026-11-30')).toBe('30 Nov');
		expect(shortDateTick('2026-11-30', true)).toMatch(/Mon\s*30/);
		expect(weekdayName(0)).toBe('Monday');
		expect(weekdayName(6, 'short')).toBe('Sun');
	});

	test('sparse ticks keep at most the requested number of labels', () => {
		expect(sparseTicks([1, 2, 3])).toEqual([1, 2, 3]);
		expect(sparseTicks([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5)).toEqual([1, 3, 5, 7, 9]);
	});

	test('a goal line is a dashed annotation at its value', () => {
		const line = goalLine(2200);
		expect(line).toMatchObject({ type: 'line', y: 2200 });
		expect(line.props.line.class).toContain('stroke-ink-secondary');
	});
});

describe('insight helpers', () => {
	test('signed numbers carry an explicit sign and a true minus', () => {
		expect(signed(-1.7)).toBe('−1.70');
		expect(signed(0.031)).toBe('+0.03');
		expect(signed(0)).toBe('0.00');
		expect(signed(-0.24, 1)).toBe('−0.2');
	});

	test('signed numbers take a decimal comma in German', () => {
		app.locale = 'de';
		expect(signed(-1.7)).toBe('−1,70');
		expect(signed(0.25, 1)).toBe('+0,3');
	});

	test('correlations read as weak, moderate or strong', () => {
		expect(correlationStrength(0.1)).toBe('Weak');
		expect(correlationStrength(-0.4)).toBe('Moderate');
		expect(correlationStrength(0.6)).toBe('Strong');
		expect(correlationTone(-0.55)).toBe('ink');
		expect(correlationTone(0.2)).toBe('secondary');
	});

	test('scores fall into the bands the phone apps use', () => {
		expect(scoreBand(85)).toBe('good');
		expect(scoreBand(70)).toBe('good');
		expect(scoreBand(55)).toBe('fair');
		expect(scoreBand(10)).toBe('poor');
		expect(scoreTone(90)).toBe('positive');
		expect(scoreTone(40)).toBe('warning');
		expect(scoreTone(39)).toBe('destructive');
		expect(STATUS_TEXT.positive).toBe('text-positive');
	});

	test('clock helpers convert both ways and wrap around midnight', () => {
		expect(clockFromMinutes(425)).toBe('07:05');
		expect(clockFromMinutes(1440 + 30)).toBe('00:30');
		expect(clockFromMinutes(-30)).toBe('23:30');
		expect(minutesFromClock('07:05')).toBe(425);
		expect(minutesFromClock('')).toBe(0);
	});
});

describe('labels', () => {
	test('duplicate reasons', () => {
		expect(duplicateReasonLabel('barcode')).toMatch(/barcode/i);
		expect(duplicateReasonLabel('name_brand')).not.toBe(duplicateReasonLabel('barcode'));
		expect(duplicateReasonLabel('similar')).not.toBe(duplicateReasonLabel('name_brand'));
	});

	test('supplement schedules list the days Monday first', () => {
		const label = (scheduleType: string, scheduleDays: number[] | null) =>
			scheduleLabel({ scheduleType, scheduleDays });
		expect(label('daily', null)).toBe('Daily');
		expect(label('every_other_day', null)).not.toBe('');
		expect(label('specific_days', [0, 1, 3])).toMatch(/^Mon, Wed, Sun$/);
		expect(label('weekly', [])).not.toBe('');
		expect(label('unknown', null)).toBe('');
	});

	test('supplement time of day, dosage and ingredients', () => {
		expect(timeOfDayLabel('morning')).toBe('Morning');
		expect(timeOfDayLabel('noon')).not.toBeNull();
		expect(timeOfDayLabel('evening')).not.toBeNull();
		expect(timeOfDayLabel(null)).toBeNull();
		expect(dosageSummary(null)).toBe('');
		expect(dosageSummary([{ food: { ingredientsText: '300 mg' } }])).toBe('300 mg');
		expect(dosageSummary([{ food: {} }, { food: {} }])).toMatch(/2/);
		expect(ingredientList([{ food: { name: 'EPA', ingredientsText: '500 mg' } }])).toBe('');
		expect(
			ingredientList([
				{ food: { name: 'EPA', ingredientsText: '500 mg' } },
				{ food: { name: 'DHA', ingredientsText: '250 mg' } }
			])
		).toBe('EPA 500 mg, DHA 250 mg');
	});
});

describe('perServing', () => {
	test('divides whole-recipe totals by the servings', () => {
		expect(
			perServing({ totalServings: 4, calories: 800, protein: 40, carbs: 100, fat: 20, fiber: 8 })
		).toEqual({ calories: 200, protein: 10, carbs: 25, fat: 5, fiber: 2 });
		expect(
			perServing({ totalServings: 0, calories: null, protein: 1, carbs: 2, fat: 3, fiber: null })
		).toEqual({ calories: 0, protein: 1, carbs: 2, fat: 3, fiber: 0 });
	});
});
