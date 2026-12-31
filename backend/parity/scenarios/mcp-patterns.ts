import { day, diary, preferences } from '../lib/diary';
import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

const todayIn = (t: Scenario, zone: string) =>
	new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date(t.now()));

const SERIES = [
	'get_food_diversity',
	'get_meal_timing',
	'get_sleep_food_correlation',
	'get_weight_food_series'
];

const filled = async (t: Scenario, zone: string, seed: number, days: number) => {
	const user = await t.user({ empty: true });
	await preferences(t, user, { time_zone: zone });
	const end = todayIn(t, zone);
	await diary(t, user, { seed, end, days });
	return { user, end, client: await connected(t, user) };
};

// Scenarios with a long diary run alone: rows without an order follow the plan.
scenario(
	'mcp patterns: the series of a range',
	async (t) => {
		const { end, client } = await filled(t, 'Asia/Kathmandu', 41, 60);
		const ranges = [
			[day(end, -45), end],
			[end, end],
			[end, day(end, -1)],
			[day(end, -367), end],
			['2030-01-01', '2030-01-31'],
			['2026-02-30', '2026-03-02']
		];
		for (const name of SERIES) {
			for (const [startDate, endDate] of ranges) await client.call(name, { startDate, endDate });
			await client.call(name, {});
		}
	},
	{ serial: true }
);

scenario(
	'mcp patterns: how somebody eats',
	async (t) => {
		const { user, end, client } = await filled(t, 'America/Los_Angeles', 42, 120);
		const call = (args?: Record<string, unknown>) => client.call('get_eating_patterns', args);
		await call({});
		await call();
		await call({ startDate: day(end, -10) });
		await call({ endDate: day(end, -50) });
		await call({ startDate: day(end, -200), endDate: end });
		await call({ startDate: end, endDate: day(end, -1) });
		await call({ startDate: day(end, -400), endDate: end });
		await call({ endDate: '2026-13-01' });
		await call({ startDate: '2026-02-30', endDate: '2026-03-02' });
		await call({ startDate: 'x' });
		await t.sql(`delete from weight_entries where user_id = $1`, [user.id]);
		await call({ startDate: day(end, -6) });
		await preferences(t, user, { time_zone: 'Mars/Olympus' });
		await call({ startDate: day(end, -6), endDate: end });
		await call({});
	},
	{ serial: true }
);

scenario('mcp patterns: an account without anything', async (t) => {
	const user = await t.user({ empty: true });
	const client = await connected(t, user);
	const end = todayIn(t, 'UTC');
	await client.call('get_eating_patterns', {});
	for (const name of SERIES) await client.call(name, { startDate: day(end, -6), endDate: end });
});
