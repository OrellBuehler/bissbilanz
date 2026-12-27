import { resolveScheduleWrite } from '$lib/server/supplements';
import {
	isSameIngredient,
	statesNutrition,
	supplementNutrientKey,
	supplementNutrients
} from '$lib/utils/supplement-nutrients';
import { randomizer, record, write } from './lib';

const r = randomizer(11);

const names = [
	'Magnesium',
	'magnesium (citrate)',
	'Magnesium citrate',
	'Vitamin D3',
	'vitamin-d 3',
	'VITAMIN  B 12',
	'B12',
	'Omega-3',
	'Omega 3 (EPA/DHA)',
	'EPA + DHA',
	'Vitamin K2 MK-7',
	'Vitamin E',
	'Vitamin A',
	'Folsäure',
	'MOLYBDÄN',
	'Ascorbinsäure',
	'Zink',
	'Selen',
	'Jod',
	'Koffein',
	'Iron (as\nbisglycinate)',
	'Iron (a)(b) ',
	'İron',
	'ΜAGNESIUM',
	'Magnesium２',
	'Fish oil',
	'2 capsules',
	'',
	'  ',
	'(Magnesium)'
];

const numbers = [
	'0',
	'1',
	'400',
	'1.5',
	'1,5',
	'0.400',
	'1.000',
	'1,000',
	"1'000",
	'1’000',
	'10.000.000',
	'1.000,5',
	'450.0',
	'4000',
	'25',
	'2.',
	'3,,',
	'0.0000001',
	'100000.5',
	'1000005',
	'123456.5',
	'1234567',
	'9'.repeat(40),
	'9'.repeat(400),
	'1.2.3'
];
const spaces = ['', ' ', '  ', '\n', ' ', ' ', '\t', '-', '/'];
const unitList = [
	'mg',
	'MG',
	'mcg',
	'ug',
	'µg',
	'μg',
	'Μg',
	'µG',
	'g',
	'G',
	'iu',
	'IU',
	'ie',
	'IE',
	'i.u.',
	'I. U.',
	'i.\nE.',
	'i.e.',
	'mg.',
	'mgs',
	'gr',
	'ml',
	'capsules',
	'mg2',
	'mgé',
	'%',
	''
];
const amount = () => r.pick(numbers) + r.pick(spaces) + r.pick(unitList);
const extras = [
	'',
	' (375 %)',
	' x 2',
	'2 x ',
	' × 3',
	' * 4',
	'X5 ',
	', ',
	' oder ',
	'ca. ',
	' = '
];
const dose = () => {
	let out = r.chance(0.2) ? r.pick(extras) : '';
	out += amount();
	for (let i = r.int(3); i > 0; i--) out += r.pick(extras) + amount();
	return out;
};
const doses = [
	null,
	'',
	'400 mg',
	'5000 IU, sunflower oil',
	'25 µg (1000 IU)',
	'25 µg (1200 IU)',
	'400 mg = 400 mg',
	'2x 200 mg',
	'i.i.u. 5 i.u.',
	'12 i. 5 mg',
	'mg',
	'400mg'.padEnd(200, ' '),
	'400mg'.padEnd(201, ' '),
	...Array.from({ length: 700 }, dose)
];

const nutrientCalls: [string, string | null][] = [
	...names.flatMap((name) =>
		['400 mg', '1000 IU', null].map((d) => [name, d] as [string, string | null])
	),
	...doses.map(
		(d) =>
			[
				r.pick(['Magnesium', 'Vitamin D', 'Vitamin A', 'Omega-3', 'Selen', 'Calcium', 'Vitamin E']),
				d
			] as [string, string | null]
	)
];

const texts = [
	null,
	'',
	'450 mg',
	'450.0 mg',
	'450,0mg',
	' 450 MG ',
	'450 mg',
	'450\nmg',
	'450',
	'0 mg',
	'0.0mg',
	'. mg',
	'1.2.3 mg',
	'5. mg',
	'.5 mg',
	'0.5 mg',
	'0,5,0 mg',
	'9'.repeat(30) + ' mg',
	'9'.repeat(190) + ' mg',
	'450 mg daily',
	'2 Kapseln',
	'2.0 kapseln',
	'x'.repeat(199),
	'450.0 ' + 'm'.repeat(200)
];
const same: [
	{ name: string; ingredientsText: string | null },
	{ name: string; ingredientsText: string | null }
][] = [];
for (const a of texts) {
	for (const b of texts)
		same.push([
			{ name: 'Zink', ingredientsText: a },
			{ name: ' zink ', ingredientsText: b }
		]);
}
same.push([
	{ name: 'Zink', ingredientsText: null },
	{ name: 'Zinc', ingredientsText: null }
]);

const schedules: Record<string, unknown>[] = [];
const rules = [
	'FREQ=DAILY',
	'FREQ=DAILY;INTERVAL=2',
	'FREQ=DAILY;INTERVAL=3',
	'FREQ=WEEKLY;BYDAY=MO',
	'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
	'FREQ=MONTHLY;BYMONTHDAY=1,15',
	'rrule:freq=weekly;byday=su,mo',
	'FREQ=YEARLY',
	''
];
const types = ['daily', 'every_other_day', 'weekly', 'specific_days'];
const dayLists = [null, [], [1], [4, 1], [0, 1, 1], [6, 0]];
const input = () => {
	const out: Record<string, unknown> = {};
	if (r.chance(0.35)) out.scheduleRule = r.chance(0.3) ? null : r.pick(rules);
	if (r.chance(0.6)) out.scheduleType = r.pick(types);
	if (r.chance(0.6)) out.scheduleDays = r.pick(dayLists);
	return out;
};
const stored = () => ({
	scheduleRule: r.chance(0.3) ? null : r.pick(rules),
	scheduleType: r.pick(types),
	scheduleDays: r.pick(dayLists)
});
for (let i = 0; i < 1500; i++)
	schedules.push({ input: input(), stored: r.chance(0.7) ? stored() : null });

write('supplements', {
	key: record(
		supplementNutrientKey,
		names.map((n) => [n])
	),
	nutrients: record(supplementNutrients, nutrientCalls),
	same: record(isSameIngredient, same),
	states: record(
		statesNutrition,
		[
			{},
			{ calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 },
			{ calories: 1 },
			{ fiber: 0.5 },
			{ fat: -1 },
			{ sodium: 0 },
			{ sodium: null },
			{ vitaminD: 25 },
			{ name: 'x' }
		].map((f) => [f] as [Record<string, unknown>])
	),
	schedule: record(
		(c: { input: any; stored: any }) =>
			c.stored ? resolveScheduleWrite(c.input, c.stored) : resolveScheduleWrite(c.input),
		schedules.map((s) => [s as { input: any; stored: any }])
	)
});
