import { randomizer, record, write } from './lib';

const { checkAgainstOff, offHintOf, parseMeasure } =
	await import('$lib/server/claude/tasks/serving');

const r = randomizer(7);
const numbers = ['1', '6', '33', '330', '500', '501', '0,5', '1.5', '2.345', '100', '95', '105'];
const units = ['ml', 'cl', 'dl', 'l', 'g', 'kg', 'ML', 'Liter', 'litres', 'oz', 'gr', 'mlx', 'lé'];
const gaps = ['', ' ', '  ', '\u00a0', '\n'];
const measureText = () => r.pick(numbers) + r.pick(gaps) + r.pick(units);
const packText = () =>
	r.pick([
		measureText,
		() => `${r.pick(numbers)}${r.pick(gaps)}${r.pick(['x', 'X', '×'])} ${measureText()}`,
		() => `1 can (${measureText()})`,
		() => `${measureText()} (${measureText()})`,
		() => `about () ${measureText()}.`,
		() => r.pick(['', 'one bottle', '12', 'ml 5'])
	])();

const texts = Array.from({ length: 600 }, () => [packText()] as [string]);
const maybe = <T>(value: () => T) => (r.chance(0.7) ? value() : undefined);
const value = () => maybe(() => r.pick([0, 1, 10.6, 42, 250, 884]));
const product = () => ({
	name: maybe(() => 'Cola'),
	quantity: maybe(packText),
	servingDescription: maybe(packText),
	calories: value(),
	protein: value(),
	carbs: value(),
	fat: value(),
	fiber: value()
});

const checks = Array.from(
	{ length: 800 },
	() =>
		[
			{
				servingSize: r.pick([1, 30, 100, 250, 330, 2.5]),
				servingUnit: r.pick(['g', 'ml', 'kg', 'l', 'oz', 'lb', 'fl_oz', 'cup', 'tsp']),
				calories: r.pick([0, 42, 105, 138.6]),
				protein: r.pick([0, 1, 33]),
				carbs: r.pick([0, 10.6, 35]),
				fat: r.pick([0, 3, 9.9])
			},
			product(),
			{ realServings: r.chance(0.5), checkValues: r.chance(0.7) }
		] as const
);

write('tasks', {
	measure: record(parseMeasure, texts),
	check: record(
		(...[food, of, options]: (typeof checks)[number]) =>
			checkAgainstOff(food, offHintOf(of), options),
		checks as unknown as (typeof checks)[number][]
	)
});
