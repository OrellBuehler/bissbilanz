import { decodeFoodCursor, encodeFoodCursor } from '$lib/server/food-cursor';
import { randomizer, record, write } from './lib';

const r = randomizer(7);
const id = '0123abcd-4567-89ef-0123-456789ABCDEF';
const raw = [
	`2026-03-02T09:00:00.123456Z|${id}`,
	`2026-13-02T09:00:00.123456Z|${id}`,
	`2026-02-31T09:00:00.123456Z|${id}`,
	`2026-03-02T24:00:00.000000Z|${id}`,
	`2026-03-02T24:00:01.000000Z|${id}`,
	`2026-03-02T23:59:60.000000Z|${id}`,
	`2026-03-00T09:00:00.000000Z|${id}`,
	`0000-01-01T00:00:00.000000Z|${id}`,
	`2026-03-02T09:00:00.123Z|${id}`,
	`2026-03-02t09:00:00.123456z|${id}`,
	`2026-03-02T09:00:00.123456Z|${id}\n`,
	`2026-03-02T09:00:00.123456Z|nope`,
	''
];
const good = Buffer.from(raw[0]).toString('base64url');
const extra = ['=', '*', ' ', '\n', '+', '/', '-', '_', 'é', '☃', 'Ł', 'Ľ', 'ĭ', '🍮', 'A', 'z'];
const mutate = () => {
	let s = r.chance(0.8) ? good : Buffer.from(r.pick(raw)).toString('base64');
	for (let i = r.int(4); i >= 0; i--) {
		const at = r.int(s.length + 1);
		s = s.slice(0, at) + r.pick(extra) + s.slice(at + r.int(2));
	}
	return s;
};
const cursors = [
	...raw.map((text) => Buffer.from(text).toString('base64url')),
	...raw.map((text) => Buffer.from(text).toString('base64')),
	good,
	...Array.from({ length: 400 }, mutate)
];

write('foods', {
	decodeFoodCursor: record(
		decodeFoodCursor,
		cursors.map((cursor) => [cursor] as [string])
	),
	encodeFoodCursor: record(
		encodeFoodCursor,
		raw.map(
			(text) => [{ timestamp: text.split('|')[0], id }] as [{ timestamp: string; id: string }]
		)
	)
});
