import {
	CLAUDE_PROFILE,
	claudeUser,
	conversations,
	done,
	results,
	runTask,
	settled,
	use,
	type ModelRequest,
	type Turn
} from '../lib/claude';
import { scenario, type Scenario, type User } from '../lib/scenario';

const claude = { serial: true, profile: CLAUDE_PROFILE };
const MISSING = '123e4567-e89b-12d3-a456-426614174000';

const log = (values: Record<string, unknown>) => ({
	foodId: null,
	recipeId: null,
	servings: 1,
	mealType: 'Lunch',
	eatenAt: null,
	quickName: null,
	quickCalories: null,
	quickProtein: null,
	quickCarbs: null,
	quickFat: null,
	quickFiber: null,
	quantityDescription: null,
	...values
});

const food = (values: Record<string, unknown> = {}) => ({
	name: 'Iced tea',
	brand: null,
	servingSize: 330,
	servingUnit: 'ml',
	calories: 62.7,
	protein: 0,
	carbs: 15,
	fat: 0,
	fiber: 0,
	nutrients: [{ nutrient: 'sugar', amount: 14 }],
	swissFoodId: 0,
	barcode: null,
	ingredientsText: 'water, sugar',
	...values
});

const at = (minute: number) => `2026-03-10T12:0${minute}:00+01:00`;

/** A meal of a created food, a seeded food, a recipe and two quick entries. */
const meal = (user: User): Turn[] => [
	[use('create_food', food())],
	(request) => [
		use(
			'log_food',
			log({ foodId: results(request)[0].foodId, quantityDescription: 'can', eatenAt: at(1) })
		),
		use('log_food', log({ foodId: user.ids.foodFull, servings: 2, eatenAt: at(2) })),
		use('log_food', log({ recipeId: user.ids.recipeFull, eatenAt: at(3) })),
		use('log_food', log({ quickName: 'Bread', quickCalories: 120, eatenAt: at(4) })),
		use('log_food', log({ quickName: 'Butter', quickCalories: 70, eatenAt: at(5) }))
	],
	done('Logged five things.')
];

const reply = async (t: Scenario, user: User, task: string, value: string, runs = 1) => {
	// The worker may have taken the correction up before the answer is read.
	await t.req(user, 'POST', `${task}/replies`, {
		body: { text: value },
		status: 201,
		replace: [[/"correctionState":"(queued|running)"/g, '"correctionState":"<in flight>"']]
	});
	await settled(t, user, runs);
	return t.req(user, 'GET', '/api/ai-tasks', { note: value.slice(0, 40) });
};

/** What get_task_entries or the first prompt told this server about the meal. */
const state = (request: ModelRequest) => {
	const text = request.messages[0].content.at(-1).text as string;
	return JSON.parse(text.slice(text.lastIndexOf('\n') + 1)) as {
		entries: { entryId: string; name: string; foodId: string | null }[];
		foods: { foodId: string; name: string }[];
	};
};

const entry = (request: ModelRequest, name: string) =>
	state(request).entries.find((e) => e.name === name)!;

const answer = (message: string) => [use('reply_to_user', { message })];

scenario(
	'ai task replies: every change',
	async (t) => {
		const user = await claudeUser(t, { autoLog: true });
		const added: Record<string, string> = {};
		const scripts: Record<string, Turn[]> = {
			'reply-again': [[use('get_task_entries', {})], answer('Nothing else to change.')],
			'reply-refused': [],
			'reply-changes': [
				[
					use('get_task_entries', {}),
					use('search_foods', { query: 'Skyr', limit: 1 }),
					use('create_food', food({ name: 'Lemonade', calories: 130, carbs: 32 }))
				],
				(request, side) => {
					added[side] = results(request)[2].foodId;
					const can = entry(request, 'Iced tea');
					const bread = entry(request, 'Bread');
					return [
						use('update_entry', { entryId: can.entryId, servings: 2.5, mealType: 'dinner' }),
						use('update_entry', { entryId: can.entryId, foodId: added[side] }),
						use('update_entry', {
							entryId: bread.entryId,
							quickName: 'Rye bread',
							quickCalories: 140,
							eatenAt: '2026-03-10T23:10:00+01:00'
						}),
						use('delete_entry', { entryId: entry(request, 'Butter').entryId }),
						use('log_food', {
							...log({ quickName: 'Jam', quickCalories: 50, eatenAt: at(6) }),
							quantityDescription: undefined
						}),
						use('update_food', {
							foodId: can.foodId,
							name: 'Iced tea zero',
							calories: 0,
							carbs: 0,
							brand: null,
							nutrients: [
								{ nutrient: 'sugar', amount: null },
								{ nutrient: 'vitaminC', amount: 0 },
								{ nutrient: 'sodium', amount: 5 }
							]
						}),
						use('update_food', { foodId: added[side], servingSize: 250, calories: 100 })
					];
				},
				(request, side) => {
					const results1 = results(request);
					return [
						use('delete_entry', { entryId: results1[4].entryId }),
						use('log_food', {
							...log({ foodId: added[side], servings: 0.5, eatenAt: at(7) }),
							quantityDescription: undefined
						}),
						use('get_task_entries', {})
					];
				},
				answer('Changed it all.')
			]
		};
		scripts['reply-meal'] = meal(user);
		scripts['reply-refused'] = [
			(request) => {
				const can = entry(request, 'Lemonade');
				const bread = entry(request, 'Rye bread');
				const own = state(request).entries.find((e) => e.name === 'Skyr Natur')!;
				const oats = state(request).entries.find((e) => e.name.startsWith('Overnight'))!;
				return [
					use('update_entry', { entryId: MISSING, servings: 1 }),
					use('delete_entry', { entryId: user.ids.entryQuick }),
					use('update_entry', { entryId: can.entryId }),
					use('update_entry', { entryId: can.entryId, servings: 1 }),
					use('update_entry', { entryId: can.entryId, quickCalories: 1 }),
					use('update_entry', { entryId: can.entryId, foodId: MISSING }),
					use('update_entry', { entryId: can.entryId, mealType: 'Nope' }),
					use('update_entry', { entryId: can.entryId, eatenAt: 'noon' }),
					use('update_entry', { entryId: can.entryId, amount: 3 }),
					use('update_entry', { entryId: bread.entryId, servings: -2 }),
					use('update_entry', { entryId: oats.entryId, foodId: user.ids.foodFull }),
					use('update_food', { foodId: own.foodId, calories: 1 }),
					use('update_food', {
						foodId: state(request).foods.find((f) => f.name === 'Iced tea zero')!.foodId,
						calories: 1
					}),
					use('update_food', { foodId: can.foodId }),
					use('update_food', { foodId: can.foodId, nutrients: [{ nutrient: 'iron', amount: 0 }] }),
					use('update_food', { foodId: can.foodId, servingSize: -1 }),
					use('update_food', { foodId: can.foodId, servingUnit: 'cup?' }),
					use('log_food', log({ quickName: 'x', quickCalories: 1 })),
					use('get_task_entries', []),
					use('reply_to_user', { message: '  ' }),
					use('complete_ai_task', { resultSummary: 'x' })
				];
			},
			answer('I changed nothing.')
		];
		conversations(t, scripts);

		const made = await runTask(t, user, 'reply-meal');
		const task = `/api/ai-tasks/${made.ref('task.id')}`;
		await reply(t, user, task, 'reply-changes: please');
		await t.req(user, 'GET', '/api/entries', { query: { date: '2026-03-10' } });
		await t.sql(
			`INSERT INTO food_entries (id, user_id, food_id, date, meal_type, servings, eaten_at)
			 SELECT $2, user_id, id, '2026-03-12', 'Lunch', 1, '2026-03-12T11:00:00Z'
			 FROM foods WHERE user_id = $1 AND name = 'Iced tea zero'`,
			[user.id, t.id('outside')]
		);
		await reply(t, user, task, 'reply-refused: things');
		const listed = await reply(t, user, task, 'reply-again: and?');
		const message = (n: number) => listed.ref(`tasks.0.claudeThread.messages.${n}.id`);
		await t.req(user, 'POST', '/api/ai-tasks/acknowledge', {
			body: { replyIds: [message(1), message(3), message(0)] }
		});
		await t.req(user, 'GET', '/api/ai-tasks');
		t.upstreamCalls();
		// Keys of calls that created a food hash its random id.
		await t.sql(`DELETE FROM claude_task_ledger WHERE summary ~ '(Iced tea|Lemonade)'`);
	},
	claude
);
