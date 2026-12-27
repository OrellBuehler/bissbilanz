import { mcp } from '../lib/mcp';
import { scenario, type Scenario } from '../lib/scenario';

const connected = async (t: Scenario) => {
	const client = mcp(t, await t.user({ empty: true }));
	await client.initialize();
	return client;
};

scenario('every prompt', async (t) => {
	const client = await connected(t);
	const full = {
		log_meal: {
			description: 'two eggs "and" toast\nwith $& and {x}',
			mealType: 'breakfast',
			date: '2026-03-01'
		},
		daily_review: { date: '2026-03-01' },
		label_foods: { limit: '25', minLabels: '3' },
		process_ai_tasks: {},
		weekly_review: { endDate: '2026-03-07' },
		meal_plan: { startDate: '2026-03-01', days: '3', focus: 'vegetarian' }
	};
	for (const [name, args] of Object.entries(full)) {
		await client.prompt(name, args);
		await client.prompt(name, {});
		await client.prompt(name);
		const empty = Object.fromEntries(Object.keys(args).map((key) => [key, '']));
		await client.prompt(name, empty);
		for (const key of Object.keys(args)) {
			await client.prompt(name, { [key]: (args as Record<string, string>)[key] });
		}
	}
	for (const [name, args] of [
		['log_meal', { description: 'x', mealType: 'My own meal' }],
		['log_meal', { description: 5 }],
		['daily_review', { date: null, other: 'x' }],
		['label_foods', { limit: 'many', minLabels: 'x' }],
		['label_foods', { limit: '500', minLabels: '99' }],
		['label_foods', { minLabels: '0' }],
		['meal_plan', { days: '99' }],
		['meal_plan', { days: 'x' }],
		['weekly_review', 'x'],
		['weekly_review', []],
		['nope', {}],
		['toString', {}],
		['__proto__', {}]
	] as const) {
		await client.prompt(name, args);
	}
	await client.request('prompts/get', { name: 1 });
});

scenario('completion', async (t) => {
	const client = await connected(t);
	const complete = (ref: unknown, name: string, value: string) =>
		client.request('completion/complete', { ref, argument: { name, value } });
	const prompt = (name: string) => ({ type: 'ref/prompt', name });
	for (const value of ['', 'b', 'BR', 'Din', 'S', 'x']) {
		await complete(prompt('log_meal'), 'mealType', value);
	}
	await complete(prompt('log_meal'), 'description', 'a');
	await complete(prompt('log_meal'), 'nope', 'a');
	await complete(prompt('daily_review'), 'date', '');
	await complete(prompt('process_ai_tasks'), 'x', '');
	await complete(prompt('nope'), 'x', '');
	await complete(prompt('toString'), 'x', '');
	for (const uri of ['diary://{date}', 'diary://2026-01-01', 'nope', 'constructor']) {
		await complete({ type: 'ref/resource', uri }, 'date', '');
	}
});
