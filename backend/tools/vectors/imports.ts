// Run from the repository root:
//   backend/tools/bun.sh --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/imports.ts
import * as csv from '../../../src/lib/import/csv';
import { zonedTimeToInstant } from '../../../src/lib/import/time';
import { randomizer, record, write } from './lib';

const r = randomizer(11);
const times = <T>(n: number, make: (i: number) => T) =>
	Array.from({ length: n }, (_, i) => make(i));
const some = <T>(min: number, max: number, make: (i: number) => T) =>
	times(min + r.int(max - min + 1), make);
const two = (n: number) => String(n).padStart(2, '0');

const dates = () =>
	r.pick([
		`${r.pick([2024, 2025, 2026])}-${two(1 + r.int(13))}-${two(1 + r.int(32))}`,
		`${1 + r.int(32)}.${1 + r.int(13)}.${r.pick([2024, 2026])}`,
		`${two(1 + r.int(31))}/${two(1 + r.int(12))}/2026`,
		'29.02.2024',
		'29.02.2025',
		'0000-01-01',
		'0099-12-31',
		'2026-1-2',
		' 2026-03-04 ',
		'1.2.26',
		'nope',
		'',
		'03-04-2026'
	]);
const numbers = () =>
	r.pick([
		String(r.int(600)),
		`${r.int(300)}.${r.int(100)}`,
		`${r.int(300)},${r.int(10)}`,
		'1,234.5',
		'1.234,5',
		'1,2,3',
		' 7 5 ',
		'75\u00a0',
		'',
		'abc',
		'-3',
		'+4',
		'0',
		'.5',
		'5.',
		'1e2',
		'0x1A',
		'0b11',
		'Infinity',
		'-Infinity',
		'NaN',
		'1_000',
		'500',
		'500.0001',
		'0,000',
		'80kg'
	]);
const clocks = () =>
	r.pick([
		`${r.int(26)}:${two(r.int(62))}`,
		`${two(r.int(24))}:${two(r.int(60))}:${two(r.int(60))}`,
		'7:5',
		'24:00',
		' 6:30 ',
		'',
		'7.30',
		'late'
	]);
const offsets = ['Z', '+02:00', '-05:30', '+0200', ''];
const instants = () => {
	const [y, mo, d, h, mi, s] = [
		2026,
		1 + r.int(12),
		1 + r.int(28),
		r.int(24),
		r.int(60),
		r.int(60)
	];
	const month = [
		'Jan',
		'Feb',
		'Mar',
		'Apr',
		'May',
		'Jun',
		'Jul',
		'Aug',
		'Sep',
		'Oct',
		'Nov',
		'Dec'
	][mo - 1];
	return r.pick([
		`${y}-${two(mo)}-${two(d)}T${two(h)}:${two(mi)}${r.pick(offsets)}`,
		`${y}-${two(mo)}-${two(d)}T${two(h)}:${two(mi)}:${two(s)}.${r.int(1000)}${r.pick(offsets)}`,
		`${y}-${two(mo)}-${two(d)} ${two(h)}:${two(mi)}:${two(s)}`,
		`${y}-${two(mo)}-${two(d)}`,
		`${y}/${mo}/${d} ${h}:${two(mi)}`,
		`${mo}/${d}/${y} ${h}:${two(mi)}`,
		`${mo}/${d}/${y % 100} ${1 + (h % 12)}:${two(mi)} ${r.pick(['am', 'PM'])}`,
		`${d} ${month} ${y} ${two(h)}:${two(mi)}`,
		`${month} ${d}, ${y} ${two(h)}:${two(mi)}:${two(s)} ${r.pick(['GMT', 'UTC', 'GMT+0200', 'Z'])}`,
		`${d}.${mo}.${y} ${two(h)}:${two(mi)}`,
		`${y}-13-01T10:00`,
		`${y}-02-30T10:00`,
		'T',
		'yesterday'
	]);
};
const cell = () => r.pick([dates, numbers, clocks, instants])();
const headers = [
	'date',
	'Datum',
	'Day',
	'entry_date',
	'Weight (kg)',
	'weight_kg',
	'kg',
	'Gewicht',
	'Gewicht.kg',
	'weight',
	'notes',
	'Note',
	'Notiz',
	'Notizen',
	'comment',
	'duration_minutes',
	'Minutes',
	'Dauer Minuten',
	'duration',
	'Dauer',
	'hours',
	'Stunden',
	'bedtime',
	'Sleep Start',
	'start',
	'Zubettzeit',
	'wake_time',
	'Wake Up',
	'wakeup time',
	'end',
	'Aufstehzeit',
	'quality',
	'Qualität',
	'Qualita\u0308t',
	'Bewertung',
	'other',
	''
];
const quote = (value: string, delimiter: string) =>
	r.chance(0.15) || value.includes(delimiter) || value.includes('\n')
		? `"${value.replace(/"/g, '""')}"`
		: value;
const valueFor = (header: string) => {
	const h = header.toLowerCase();
	if (/dat|day/.test(h) && !/wake/.test(h))
		return r.chance(0.85)
			? r.pick(['2026-01-01', '2026-01-02', '3.1.2026', '2026-01-04', '2026-01-05'])
			: dates();
	if (/minute/.test(h)) return r.pick([String(r.int(1500)), '7:30', '', numbers()]);
	if (/dur|dauer|hours|stunden/.test(h))
		return r.pick([String(r.int(25)), '7,5', '7:45', '0', '', numbers()]);
	if (/bed|start|bett|wake|end|aufsteh/.test(h))
		return r.pick([clocks(), clocks(), instants(), '']);
	if (/qual|bewert/.test(h)) return r.pick(['', '7', '1', '10', '11', '0', '8,5', 'good', ' 9 ']);
	if (/not|comment/.test(h))
		return r.pick(['', 'fine', 'a, b; c', 'say "hi"', 'two\nlines', ' x ', 'Zürich']);
	return r.pick([String(40 + r.int(60)), '80,5', numbers()]);
};
const file = (needed: string[][]) => {
	const delimiter = r.pick([',', ';', '\t']);
	const names = [
		...needed.filter(() => r.chance(0.93)).map((group) => r.pick(group)),
		...some(0, 3, () => r.pick(headers))
	].sort(() => r.next() - 0.5);
	const eol = r.pick(['\n', '\r\n']);
	const lines = [
		names.map((n) => quote(n, delimiter)).join(delimiter),
		...some(0, 8, () =>
			r.chance(0.05)
				? ''
				: names
						.slice(0, r.chance(0.1) ? r.int(names.length + 1) : names.length)
						.map((n) => quote(valueFor(n), delimiter))
						.join(delimiter)
		)
	];
	return r.pick(['', '', '\uFEFF']) + lines.join(eol) + r.pick([eol, '']);
};
const junk = () =>
	some(0, 60, () => r.pick(['a', ',', ';', '\t', '"', '\n', '\r', ' ', 'é', '\uFEFF'])).join('');
const weightColumns = [
	['date', 'Datum', 'Day', 'entry_date'],
	['Weight (kg)', 'weight_kg', 'kg', 'Gewicht', 'Gewicht.kg', 'weight']
];
const sleepColumns = [
	['date', 'Datum'],
	['duration_minutes', 'Minutes', 'Dauer Minuten'],
	['duration', 'Dauer', 'hours', 'Stunden'],
	['bedtime', 'Sleep Start', 'Zubettzeit'],
	['wake_time', 'Wake Up', 'end', 'Aufstehzeit'],
	['quality', 'Qualität', 'Qualita\u0308t', 'Bewertung'],
	['notes', 'Notiz']
];
const zones = [
	'UTC',
	'Europe/Zurich',
	'America/New_York',
	'Asia/Kathmandu',
	'Pacific/Chatham',
	'Australia/Lord_Howe',
	'America/Santiago'
];
const changes = [
	'2026-03-29',
	'2026-10-25',
	'2026-03-08',
	'2026-11-01',
	'2026-04-05',
	'2026-10-04',
	'2026-09-06',
	'2026-06-15'
];

write('imports', {
	rows: record(csv.parseCsvRows, [
		[''],
		['\uFEFF'],
		['a,"b'],
		['a,"b""'],
		['x"y,z'],
		...times(300, () => [junk()] as [string])
	]),
	day: record(
		csv.parseDate,
		times(300, () => [dates()] as [string])
	),
	calendar: record(
		csv.isCalendarDate,
		times(150, () => [dates()] as [string])
	),
	number: record(
		csv.parseNumber,
		times(300, () => [numbers()] as [string])
	),
	time: record(
		csv.parseTimeCell,
		times(700, () => [r.pick([clocks, instants, instants])()] as [string])
	),
	time2: record(
		csv.parseTimeCell,
		[
			'7',
			'12',
			'13',
			'22',
			'32',
			'50',
			'99',
			'730',
			'0',
			'00',
			'7.30',
			'7.5',
			'13.5',
			'22.45',
			'7/30',
			'30/7',
			'7-30',
			'7 30',
			'2/30',
			'1/0',
			'0.5',
			'7,30',
			'7.30 10:00',
			'5.',
			'-5',
			'Jul 30',
			'30 Jul',
			'July',
			'Jul 2026',
			'7.30.45',
			'24 Jul',
			'Jul 32',
			'Jul 0',
			'32 Jul',
			'32.1',
			'50.6',
			'2026.13',
			'7 - 30',
			'7,30,2026',
			'1:30.5',
			'7h30',
			'1/2/2026 10:00 am',
			'1/2/2026 13:00 am',
			'1/2/2026 10:00 EST',
			'1/2/2026 10:00 +2500',
			'1/2/2026 10:00 XDT',
			'1/2/2026 25:00',
			'Foo 3, 2026',
			'3 Foo 2026',
			'2026-01-01T24:00:00',
			'1/2/2026 10:00:00.5 -0130',
			'Mon, 5 Jan 2026 08:00',
			'1/2/2026 (x)',
			'2026-Mar-05 22:45',
			'2026/Mar/05',
			'45-Mar-05',
			'31-Mar-05',
			'Monday 05.03.2026',
			'275760-09-13',
			'275760-12',
			'Nov 275760 7:05',
			'275760 Sep 13 00:01'
		].map((s) => [s] as [string])
	),
	duration: record(
		csv.parseDuration,
		times(300, () => [r.pick([clocks, numbers])(), r.chance(0.5)] as [string, boolean])
	),
	between: record(csv.durationBetween, [
		['soon', '07:00'],
		['07:00', 'soon'],
		['07:00', '07:00'],
		...times(300, () => {
			const make = r.chance(0.5)
				? () => csv.parseTimeCell(instants()) ?? '23:00'
				: () => csv.parseTimeCell(clocks()) ?? '06:15';
			return [make(), r.chance(0.9) ? make() : cell()] as [string, string];
		})
	]),
	weight: record(csv.parseWeightCsv, [
		[''],
		['date\n'],
		['kg\n80'],
		...times(250, () => [file(weightColumns)] as [string])
	]),
	sleep: record(csv.parseSleepCsv, [
		[''],
		['minutes\n80'],
		['date,bedtime\n2026-01-01,22:00'],
		...times(400, () => [file(sleepColumns)] as [string])
	]),
	zoned: record(zonedTimeToInstant, [
		['x-01-01', '10:00', 'UTC'],
		['2026-01-01', '10', 'UTC'],
		...times(
			500,
			() =>
				[
					r.pick([...changes, dates().trim()]),
					r.pick([`${two(r.int(5))}:${two(r.int(60))}`, clocks().trim(), 'x:1']),
					r.pick(zones)
				] as [string, string, string]
		)
	])
});
