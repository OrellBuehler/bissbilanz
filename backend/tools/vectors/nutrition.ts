// Run from the repository root:
//   backend/tools/bun.sh --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/nutrition.ts
import * as barcode from '../../../src/lib/utils/barcode';
import * as dates from '../../../src/lib/utils/dates';
import * as labels from '../../../src/lib/labels';
import * as scaling from '../../../src/lib/utils/recipe-scaling';
import * as units from '../../../src/lib/units';
import { roundNutrition } from '../../../src/lib/utils/round-nutrition';
import { randomizer, record, write } from './lib';

const r = randomizer();
const unit = () => r.pick(units.servingUnitValues);
const amount = () =>
	r.pick([0, -1, 0.05, 0.5, 1, 1.05, 2.45, 3.333, 100, 150.25, 1e6, r.next() * 300]);
const times = <T>(n: number, make: () => T) => Array.from({ length: n }, make);
const code = () =>
	r.pick(['', ' ', '2', '02', '0', 'ABC-1', '7610000000017', '0610000000017', '00000001']) +
	times(r.int(14), () => r.pick([...'0123456789 -'])).join('');

write('nutrition', {
	factor: record(
		units.unitConversionFactor,
		times(120, () => [unit(), unit()] as never)
	),
	per100: record(
		units.per100Scale,
		times(
			200,
			() => [amount(), unit(), r.pick([['mass'], ['volume'], ['mass', 'volume']])] as never
		)
	),
	convert: record(
		units.convertQuantityForMacros,
		times(120, () => [amount(), unit(), unit()] as never)
	),
	valid: record(
		barcode.isValidBarcode,
		times(200, () => [code()])
	),
	canonical: record(
		barcode.canonicalBarcode,
		times(300, () => [code()])
	),
	product: record(
		barcode.productBarcode,
		times(300, () => [code()])
	),
	scale: record(
		scaling.recipeScaleFactor,
		times(100, () => [
			{ totalServings: amount(), cookedWeight: r.pick([null, amount()]) },
			amount(),
			r.pick(['servings', 'grams'] as const)
		])
	),
	round: record(
		roundNutrition,
		times(300, () => [
			{
				calories: amount(),
				protein: -amount(),
				servings: amount(),
				quickCalories: amount(),
				sodium: r.pick([null, amount()]),
				items: r.list(3, () => ({
					fat: amount(),
					name: 'x',
					foods: [{ omega3: amount(), n: amount() }]
				})),
				food: r.pick([null, { fiber: amount(), servingSize: amount() }]),
				list: [amount()]
			}
		])
	)
});

const words =
	`apples Äpfel pürée shepherd's crème-brûlée boxes dishes glasses cookies tomatoes ties is bus hummus
grüß Борщ 寿司 7up M&M's coca-cola half-and-half a the ice cream bar ’n`.split(/\s+/);
write('labels', {
	normalize: record(
		labels.normalizeLabel,
		times(600, () => [
			times(1 + r.int(4), () => r.pick(words)).join(r.pick([' ', '-', '  ', '/', ''])) +
				r.pick(['', 's', ' ', '!'])
		])
	),
	all: record(
		labels.normalizeLabels,
		times(60, () => [r.list(30, () => r.pick(words))])
	)
});

const day = () =>
	new Date(Date.UTC(1999 + r.int(40), r.int(12), 1 + r.int(31))).toISOString().slice(0, 10);
write('dates', {
	shift: record(
		dates.shiftDate,
		times(300, () => [day(), r.int(2000) - 1000])
	),
	between: record(
		dates.daysBetween,
		times(200, () => [day(), day()])
	),
	weekday: record(
		dates.getDayOfWeek,
		times(100, () => [day()])
	),
	valid: record(
		(s: string) => {
			try {
				return dates.isValidIsoDate(s);
			} catch (err) {
				if (err instanceof RangeError) return 'throws';
				throw err;
			}
		},
		[
			'2026-02-29',
			'2024-02-29',
			'2026-13-01',
			'2026-00-10',
			'26-01-01',
			'2026-1-1',
			'',
			'2026-04-31',
			'0000-01-01',
			'9999-12-31',
			'2026-01-01T00:00'
		].map((s) => [s] as [string])
	),
	month: record(
		(y: number, m: number) => dates.getMonthDays(y, m).days,
		times(40, () => [1999 + r.int(40), r.int(12)])
	)
});
