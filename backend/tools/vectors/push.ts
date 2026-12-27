import {
	dueGeneralReminders,
	dueReminders,
	localClock,
	type GeneralReminder,
	type ReminderSupplement
} from '$lib/server/push/reminders';
import { buildGeneralReminderPayload, buildReminderPayload } from '$lib/server/push/dispatch';
import { randomizer, record, write } from './lib';

const r = randomizer(13);

const zones = [
	'UTC',
	'Europe/Zurich',
	'America/New_York',
	'Australia/Lord_Howe',
	'Asia/Kathmandu',
	'Pacific/Chatham',
	'America/Santiago',
	'+05:30',
	'Not/AZone',
	''
];
// Around the changes of the clock, midnight and a leap day.
const moments = [
	'2026-03-29T00:59:59.999Z',
	'2026-03-29T01:00:00.000Z',
	'2026-10-25T00:30:00.000Z',
	'2026-10-25T01:30:00.000Z',
	'2026-11-01T05:30:12.345Z',
	'2026-11-01T06:30:12.345Z',
	'2026-04-04T15:00:00.000Z',
	'2026-03-08T07:00:00.000Z',
	'2024-02-28T23:30:00.000Z',
	'2026-12-31T23:59:59.000Z',
	'2026-01-01T00:00:00.000Z',
	'1969-12-31T23:59:30.500Z'
];
const instant = () =>
	r.chance(0.6)
		? r.pick(moments)
		: new Date(
				Date.UTC(2026, r.int(12), 1 + r.int(28), r.int(24), r.int(60), r.int(60))
			).toISOString();

const clocks = zones.flatMap((zone) => moments.map((now) => [now, zone] as [string, string]));

/** A time of day near the instant in the zone, so that reminders do come due. */
const near = (now: string, zone: string) =>
	Intl.supportedValuesOf('timeZone').includes(zone) || zone === 'UTC' || zone.startsWith('+')
		? localClock(new Date(now), zone).time
		: '08:00';
const last = (now: string) => {
	const offsets = [0, -1000, -59_000, -60_000, -3_600_000, -86_400_000, 30_000, -3_599_000];
	return r.chance(0.5) ? null : new Date(Date.parse(now) + r.pick(offsets)).toISOString();
};

const supplementCalls = Array.from({ length: 500 }, () => {
	const now = instant();
	const zone = r.pick(zones);
	const supplements = Array.from({ length: 1 + r.int(5) }, (_, i) => ({
		id: `s${i}`,
		name: `S${i}`,
		reminderTimes: r.chance(0.1) ? null : r.chance(0.8) ? [near(now, zone), '23:59'] : ['07:13'],
		scheduleRule: r.pick([
			null,
			'FREQ=DAILY',
			'FREQ=DAILY;INTERVAL=2',
			'FREQ=WEEKLY;BYDAY=SU,MO,TU',
			'FREQ=MONTHLY;BYMONTHDAY=-1,1,29',
			'nonsense'
		]),
		scheduleType: r.pick(['daily', 'every_other_day', 'weekly', 'specific_days']),
		scheduleDays: r.pick([null, [], [0, 6], [1, 2, 3, 4, 5]]),
		scheduleStartDate: r.pick([null, '2026-01-01', '2026-03-28', '2027-01-01']),
		lastRemindedAt: last(now)
	}));
	const logged = r.chance(0.3) ? ['s1'] : [];
	return [{ now, timeZone: zone, supplements, loggedSupplementIds: logged }] as [any];
});

const generalCalls = Array.from({ length: 500 }, () => {
	const now = instant();
	const zone = r.pick(zones);
	const reminders = Array.from({ length: 1 + r.int(5) }, (_, i) => ({
		id: `r${i}`,
		kind: r.pick(['weight', 'sleep', 'meal']),
		mealType: null,
		time: r.chance(0.8) ? near(now, zone) : '07:13',
		weekdays: r.pick([[0, 1, 2, 3, 4, 5, 6], [1, 2, 3], [0, 6], [4]]),
		enabled: r.chance(0.9),
		lastRemindedAt: last(now)
	}));
	const logged = r.chance(0.3) ? ['r1'] : [];
	return [{ now, timeZone: zone, reminders, loggedReminderIds: logged }] as [any];
});

const dated = <T extends { lastRemindedAt: string | null }>(items: T[]) =>
	items.map((i) => ({
		...i,
		lastRemindedAt: i.lastRemindedAt ? new Date(i.lastRemindedAt) : null
	}));

const names = ['Zink', 'Vitamin D3 🍮', '{names}', 'a, b', ''];
const payloads = [1, 2, 3, 11].flatMap((n) =>
	['en', 'de'].map(
		(locale) =>
			[Array.from({ length: n }, (_, i) => ({ id: `id${i}`, name: names[i % 5] })), locale] as [
				{ id: string; name: string }[],
				'en' | 'de'
			]
	)
);
const general = ['weight', 'sleep', 'meal'].flatMap((kind) =>
	['en', 'de'].flatMap((locale) =>
		[null, 'Lunch', 'Zvieri {mealType}'].map(
			(mealType) => [{ id: 'r1', kind, mealType }, locale] as [any, 'en' | 'de']
		)
	)
);

const keys = [
	'',
	'AAAA',
	'AAA',
	'AA',
	'A',
	'AAAAA',
	'ab+/-_==',
	'ab=cd',
	'=abc',
	'a b\nc!d*e',
	'éAAAA',
	'ŁAAAA',
	'🍮AAAA',
	'_-_-_-_-'
];
const chars = 'ABab01+/-_= \n*é☃Ł';
for (let i = 0; i < 300; i++) keys.push(r.list(20, () => r.pick([...chars])).join(''));

write('push', {
	clock: record((now: string, zone: string) => {
		const clock = localClock(new Date(now), zone);
		return [clock.date, clock.time, clock.minuteStart.toISOString()];
	}, clocks),
	due: record((c: any) => {
		const supplements = dated(c.supplements) as unknown as ReminderSupplement[];
		return dueReminders({ ...c, now: new Date(c.now), supplements }).map((s) => s.id);
	}, supplementCalls),
	general: record((c: any) => {
		const reminders = dated(c.reminders) as unknown as GeneralReminder[];
		return dueGeneralReminders({ ...c, now: new Date(c.now), reminders }).map((s) => s.id);
	}, generalCalls),
	payload: record(buildReminderPayload, payloads),
	generalPayload: record(buildGeneralReminderPayload, general),
	decodeKey: record(
		(text: string) => Buffer.from(text, 'base64url').toString('hex'),
		keys.map((k) => [k])
	)
});
