import { CLAUDE_HOST, CLAUDE_PROFILE, claudeUser, type ModelRequest } from '../lib/claude';
import { scenario, type Scenario, type User } from '../lib/scenario';
import type { UpstreamReply } from '../lib/upstream';

const MISSING = '123e4567-e89b-42d3-a456-426614174000';
const claude = { serial: true, profile: CLAUDE_PROFILE };

type Call = [string, Record<string, unknown>];

/** What happens to the card of a call: confirmed, refused, or none is expected. */
type Decision = 'approve' | 'reject' | 'none';

type Step = {
	call: Call;
	decide?: Decision;
	/** Runs while the card waits, so it is stale when it is confirmed. */
	meanwhile?: (t: Scenario, user: User) => Promise<unknown>;
};

const idle = (t: Scenario, user: User) =>
	t.until(
		'the run pauses or ends',
		`SELECT 1 WHERE EXISTS (SELECT 1 FROM chat_runs WHERE user_id = $1)
		 AND NOT EXISTS (SELECT 1 FROM chat_runs WHERE user_id = $1 AND status IN ('queued', 'running'))`,
		[user.id]
	);

/** One message the model answers with all the calls at once; every card is decided in turn. */
async function confirmations(
	t: Scenario,
	user: User,
	name: string,
	steps: Step[],
	locale: 'en' | 'de' = 'en'
) {
	const conversation = t.id(`conversation-${name}`);
	await t.req(user, 'POST', '/api/chat/conversations', {
		body: { id: conversation },
		status: 201,
		note: name
	});
	await t.req(user, 'POST', `/api/chat/conversations/${conversation}/messages`, {
		body: { id: t.id(`message-${name}`), text: `case:${name}`, context: { locale } },
		status: 202,
		note: name
	});
	await idle(t, user);
	for (const [i, step] of steps.entries()) {
		if ((step.decide ?? 'approve') === 'none') continue;
		const note = `${name} ${i} ${step.call[0]}`;
		const detail = await t.req(user, 'GET', `/api/chat/conversations/${conversation}`, { note });
		await step.meanwhile?.(t, user);
		await t.req(user, 'POST', `/api/chat/actions/${detail.ref('pendingActions.0.id')}`, {
			body: { decision: step.decide ?? 'approve' },
			note
		});
		await idle(t, user);
	}
	await t.req(user, 'GET', `/api/chat/conversations/${conversation}`, { note: `${name} end` });
}

type Block = { type: 'text'; text: string } | { type: 'tool_use'; name: string; input: unknown };

/** A response of the Messages API as the chat reads it: a stream of server-sent events. */
const streamed = (turn: number, content: Block[]): UpstreamReply => {
	const events: Record<string, unknown>[] = [
		{
			type: 'message_start',
			message: {
				id: `msg_${turn}`,
				type: 'message',
				role: 'assistant',
				model: 'claude-opus-5-5',
				content: [],
				stop_reason: null,
				stop_sequence: null,
				usage: { input_tokens: 1000, output_tokens: 1 }
			}
		}
	];
	for (const [index, block] of content.entries()) {
		const tool = block.type === 'tool_use';
		events.push(
			{
				type: 'content_block_start',
				index,
				content_block: tool
					? { type: 'tool_use', id: `toolu_${turn}_${index}`, name: block.name, input: {} }
					: { type: 'text', text: '' }
			},
			{
				type: 'content_block_delta',
				index,
				delta: tool
					? { type: 'input_json_delta', partial_json: JSON.stringify(block.input) }
					: { type: 'text_delta', text: block.text }
			},
			{ type: 'content_block_stop', index }
		);
	}
	const usedTool = content.some((block) => block.type === 'tool_use');
	events.push(
		{
			type: 'message_delta',
			delta: { stop_reason: usedTool ? 'tool_use' : 'end_turn', stop_sequence: null },
			usage: { output_tokens: 200 }
		},
		{ type: 'message_stop' }
	);
	return {
		headers: { 'content-type': 'text/event-stream' },
		body: events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')
	};
};

/**
 * The model: it answers the first request of a conversation with all its calls, the
 * one with their results with a word. Which is which shows in the request alone.
 */
const model = (t: Scenario, scripts: Record<string, Step[]>) =>
	t.mock(CLAUDE_HOST, (call) => {
		const request = JSON.parse(Buffer.from(call.body, 'latin1').toString('utf8')) as ModelRequest;
		const first = JSON.stringify(request.messages[0]);
		const [, steps] = Object.entries(scripts).find(([name]) => first.includes(`case:${name}`))!;
		const reply =
			request.messages.length === 1
				? streamed(
						1,
						steps.map((step) => ({ type: 'tool_use', name: step.call[0], input: step.call[1] }))
					)
				: streamed(2, [{ type: 'text', text: 'Done.' }]);
		return reply;
	});

/** Runs one batch of calls for a new user, in the given language and time zone. */
async function batch(
	t: Scenario,
	name: string,
	steps: (user: User) => Step[] | Promise<Step[]>,
	options: { locale?: 'en' | 'de'; zone?: string } = {}
) {
	const user = await claudeUser(t, { locale: options.locale });
	await t.sql(`UPDATE user_preferences SET time_zone = $2 WHERE user_id = $1`, [
		user.id,
		options.zone ?? 'Europe/Zurich'
	]);
	const list = await steps(user);
	model(t, { [name]: list });
	await confirmations(t, user, name, list, options.locale);
}

const call = (name: string, input: Record<string, unknown>, decide?: Decision): Step => ({
	call: [name, input],
	decide
});

const deletes = (user: User): Step[] => {
	const id = user.ids;
	return [
		call('delete_entry', { entryId: id.entryFood }),
		call('delete_entry', { entryId: id.entryRecipe }, 'reject'),
		call('delete_entry', { entryId: MISSING }, 'none'),
		call('copy_entries', { fromDate: '2026-03-02', toDate: '2026-03-09' }),
		call('copy_entries', { fromDate: '2026-03-02' }, 'reject'),
		call('copy_entries', { fromDate: '2000-01-01' }, 'none'),
		call('delete_food', { foodId: id.foodFull }),
		call('delete_food', { foodId: id.foodUnicode, force: true }, 'reject'),
		call('delete_recipe', { recipeId: id.recipeFull, force: true }),
		call('delete_supplement', { supplementId: id.supplementInactive }),
		call('unlog_supplement', { supplementId: id.supplementDaily, date: '2026-03-02' }),
		call('unlog_supplement', { supplementId: id.supplementDaily }, 'reject'),
		call('delete_weight', { weightId: id.weightMax }),
		call('delete_sleep', { id: id.sleepFull }),
		call('delete_day_properties', { date: '2026-03-02' }),
		call('delete_fast', { fastId: id.fastShort }),
		call('delete_reminder', { reminderId: id.reminderMeal }),
		call('delete_reminder', { reminderId: id.reminderSleep }, 'reject'),
		call('delete_meal_type', { mealTypeId: id.mealBrunch }, 'none'),
		call('delete_meal_type', { mealTypeId: id.mealUnicode })
	];
};

const changes = (user: User): Step[] => {
	const id = user.ids;
	return [
		call('update_food', {
			foodId: id.foodFull,
			calories: '1234567.5',
			protein: 0,
			brand: null,
			sugar: 12.3456789,
			imageUrl: null,
			isFavorite: 'false'
		}),
		call('update_food', { foodId: id.foodUnicode, name: 'Neu', isFavorite: true }, 'none'),
		call('update_recipe', {
			recipeId: id.recipeFull,
			totalServings: 3,
			ingredients: [
				{ foodId: id.foodFull, quantity: 1234.5, servingUnit: 'g' },
				{ foodId: id.foodUnicode, quantity: 0.5, servingUnit: 'cup' }
			],
			includeRecipes: [{ recipeId: id.recipeHalf, servings: 0.25 }],
			steps: [{ text: 'Rühren 🥄' }]
		}),
		call('update_recipe', { recipeId: id.recipeFull, steps: [] }, 'reject'),
		call('update_supplement', {
			supplementId: id.supplementDaily,
			name: 'Neu',
			scheduleRule: 'FREQ=WEEKLY;BYDAY=MO,TH',
			ingredients: [
				{ foodId: id.foodVitaminD, servings: 2 },
				{
					food: {
						name: 'Zink',
						servingSize: 1,
						servingUnit: 'g',
						calories: 0,
						protein: 0,
						carbs: 0,
						fat: 0,
						fiber: 0,
						zinc: 10
					}
				}
			]
		}),
		call('set_day_properties', { date: '2026-03-02', notes: null, waterMl: 0 }),
		call('set_day_properties', { date: '2026-03-02', notes: 'x' }, 'none'),
		call('set_food_labels', { foodId: id.foodFull, labels: [] }),
		call('set_food_labels', { foodId: id.foodUnicode, labels: [] }, 'none'),
		call('update_preferences', {
			visibleNutrients: ['sodium'],
			waterGoalMl: null,
			mealOrder: ['dinner', 'brunch', 'Lunch', 'lunch'],
			timeZone: 'Asia/Tokyo'
		}),
		call('update_preferences', {
			favoriteMealTimeframes: [
				{ mealType: 'breakfast', startTime: '06:00', endTime: '09:00' },
				{ mealType: 'Brunch', startTime: '10:00', endTime: '11:30' }
			]
		}),
		call('update_preferences', { favoriteMealTimeframes: [] }, 'reject'),
		call(
			'update_preferences',
			{ favoriteMealTimeframes: [{ mealType: 'nope', startTime: '06:00', endTime: '09:00' }] },
			'none'
		)
	];
};

/** Labels the assistant wrote, which clearing asks about. */
const labelled = async (t: Scenario, user: User): Promise<Step[]> => {
	const id = user.ids;
	for (const [table, column, record] of [
		['food_labels', 'food_id', id.foodFull],
		['recipe_labels', 'recipe_id', id.recipeFull]
	]) {
		await t.sql(
			`INSERT INTO ${table} (id, user_id, ${column}, label, source) VALUES ($1, $3, $4, 'zebra', 'llm'), ($2, $3, $4, 'apple', 'llm')`,
			[t.id(`${table}-1-${user.id}`), t.id(`${table}-2-${user.id}`), user.id, record]
		);
	}
	return [
		call('set_food_labels', { foodId: id.foodFull, labels: [] }),
		call('set_recipe_labels', { recipeId: id.recipeFull, labels: [] }, 'reject')
	];
};

/** The rows a card was built from change or vanish before it is confirmed. */
const stale = (user: User): Step[] => {
	const id = user.ids;
	const then =
		(sql: string, ...params: unknown[]) =>
		(t: Scenario) =>
			t.sql(sql, params);
	return [
		{
			call: ['delete_entry', { entryId: id.entryQuick }],
			meanwhile: then(`DELETE FROM food_entries WHERE id = $1`, id.entryQuick)
		},
		{
			call: ['delete_weight', { weightId: id.weightPrev }],
			meanwhile: then(`UPDATE weight_entries SET weight_kg = 1 WHERE id = $1`, id.weightPrev)
		},
		{
			call: ['copy_entries', { fromDate: '2026-03-01' }],
			meanwhile: then(
				`DELETE FROM food_entries WHERE user_id = $1 AND date = '2026-03-01'`,
				user.id
			)
		},
		{
			call: ['delete_food', { foodId: id.foodMin }],
			meanwhile: async (t) => {
				await t.sql(`DELETE FROM food_entries WHERE food_id = $1`, [id.foodMin]);
				await t.sql(`DELETE FROM recipe_ingredients WHERE food_id = $1`, [id.foodMin]);
				await t.sql(`DELETE FROM foods WHERE id = $1`, [id.foodMin]);
			}
		},
		{
			call: [
				'update_recipe',
				{
					recipeId: id.recipeHalf,
					ingredients: [{ foodId: id.foodFull, quantity: 1, servingUnit: 'g' }]
				}
			],
			meanwhile: then(`DELETE FROM recipes WHERE id = $1`, id.recipeHalf)
		}
	];
};

/** Ids of another user, of nobody, and arguments the tool or its card refuses. */
const refused = async (t: Scenario): Promise<Step[]> => {
	const other = await t.user();
	const id = other.ids;
	const none = (name: string, input: Record<string, unknown>) => call(name, input, 'none');
	return [
		none('delete_entry', { entryId: id.entryFood }),
		none('delete_food', { foodId: id.foodFull, force: true }),
		none('delete_recipe', { recipeId: MISSING }),
		none('merge_foods', { keeperId: id.foodFull, sourceIds: [id.foodMin] }),
		none('delete_supplement', { supplementId: id.supplementDaily }),
		none('delete_weight', { weightId: id.weightPrev }),
		none('delete_sleep', { id: id.sleepFull }),
		none('delete_fast', { fastId: id.fastShort }),
		none('delete_reminder', { reminderId: id.reminderMeal }),
		none('delete_meal_type', { mealTypeId: id.mealBrunch }),
		none('update_recipe', { recipeId: id.recipeFull, steps: [] }),
		none('update_supplement', { supplementId: id.supplementDaily, ingredients: [] }),
		none('delete_entry', { entryId: 'nope' }),
		none('delete_entry', {}),
		none('copy_entries', { fromDate: 'yesterday' }),
		none('copy_entries', { fromDate: '2026-13-45' }),
		none('merge_foods', { keeperId: id.foodFull, sourceIds: [] }),
		none('delete_day_properties', { date: '2026-03-02', extra: 1 }),
		none('unlog_supplement', { supplementId: MISSING, date: '2026-03-02' })
	];
};

const merges = (user: User): Step[] => {
	const id = user.ids;
	return [
		call('merge_foods', {
			keeperId: id.foodFull,
			sourceIds: [id.foodUnicode, id.foodUnicode],
			overrides: { name: 'Zusammen 🍮', calories: 1234.5678, brand: null }
		}),
		call('merge_foods', { keeperId: id.foodMax, sourceIds: [id.foodMin, id.foodMax] }, 'reject')
	];
};

/** After ten writes that ran at once, every further one waits, whatever it is. */
const budget = (user: User): Step[] => {
	const id = user.ids;
	const water = (i: number) =>
		call('set_day_properties', { date: `2026-05-1${i}`, waterMl: 100 + i }, 'none');
	return [
		...Array.from({ length: 10 }, (_, i) => water(i)),
		call('log_food', { foodId: id.foodFull, mealType: 'Lunch', servings: 1.5 }),
		call('update_meal_type', { mealTypeId: id.mealBrunch, name: '  Znüni  ', sortOrder: 7 }),
		call('update_meal_type', { mealTypeId: id.mealUnicode, sortOrder: 0 }, 'reject'),
		call('update_goals', {
			calorieGoal: 2000,
			proteinGoal: 100,
			carbGoal: 200,
			fatGoal: 70,
			fiberGoal: 30
		}),
		call('log_weight', { weightKg: 80.5, date: '2026-03-10' }),
		call('update_entry', { entryId: id.entryFood, servings: 2, notes: null }),
		call('log_supplement', { supplementId: id.supplementSpecificDays }, 'reject'),
		call('update_recipe', { recipeId: id.recipeFull, name: 'Nur der Name' }),
		call('update_food', { foodId: id.foodMagnesium, name: 'Mg', ratingNote: '' }),
		call('set_day_properties', { date: '2026-03-03', waterMl: '750' })
	];
};

const cards = (name: string, run: (t: Scenario) => Promise<void>) => scenario(name, run, claude);

cards('chat cards: every delete, in english', (t) => batch(t, 'delete-en', deletes));

cards('chat cards: every delete, in german', (t) =>
	batch(t, 'delete-de', deletes, { locale: 'de', zone: 'Pacific/Chatham' })
);

cards('chat cards: overwrites, in english', (t) =>
	batch(t, 'change-en', changes, { zone: 'America/New_York' })
);

cards('chat cards: overwrites, in german', (t) =>
	batch(t, 'change-de', changes, { locale: 'de', zone: 'Asia/Kathmandu' })
);

cards('chat cards: cleared labels', async (t) => {
	await batch(t, 'labels-en', (user) => labelled(t, user));
	await batch(t, 'labels-de', (user) => labelled(t, user), { locale: 'de' });
});

cards('chat cards: merged foods', async (t) => {
	await batch(t, 'merge-en', merges);
	await batch(t, 'merge-de', merges, { locale: 'de' });
});

cards('chat cards: stale when confirmed', (t) => batch(t, 'stale', stale));

cards('chat cards: missing, foreign and bad arguments', (t) =>
	batch(t, 'refused', () => refused(t))
);

cards('chat cards: writes past the limit', async (t) => {
	await batch(t, 'budget-en', budget);
	await batch(t, 'budget-de', budget, { locale: 'de', zone: 'Pacific/Kiritimati' });
});

cards('chat cards: too many lines, long values', (t) =>
	batch(t, 'huge', (user) => [
		call(
			'update_recipe',
			{
				recipeId: user.ids.recipeFull,
				ingredients: Array.from({ length: 100 }, () => ({
					foodId: user.ids.foodFull,
					quantity: 1,
					servingUnit: 'g'
				})),
				steps: Array.from({ length: 100 }, (_, i) => ({ text: `step ${i}` }))
			},
			'none'
		),
		call('update_recipe', {
			recipeId: user.ids.recipeFull,
			name: 'x'.repeat(100),
			steps: Array.from({ length: 50 }, (_, i) => ({ text: `${i} ${'long 🍮 '.repeat(20)}` }))
		})
	])
);

cards('chat cards: expired and answered twice', async (t) => {
	const user = await claudeUser(t, {});
	const list = [call('delete_weight', { weightId: user.ids.weightPrev })];
	model(t, { expired: list });
	const conversation = t.id('conversation-expired');
	await t.req(user, 'POST', '/api/chat/conversations', { body: { id: conversation }, status: 201 });
	await t.req(user, 'POST', `/api/chat/conversations/${conversation}/messages`, {
		body: { id: t.id('message-expired'), text: 'case:expired' },
		status: 202
	});
	await idle(t, user);
	const detail = await t.req(user, 'GET', `/api/chat/conversations/${conversation}`);
	const action = `/api/chat/actions/${detail.ref('pendingActions.0.id')}`;
	await t.sql(`UPDATE chat_tool_calls SET expires_at = '2026-01-01T00:00:00Z' WHERE user_id = $1`, [
		user.id
	]);
	await t.req(user, 'POST', action, {
		body: { decision: 'approve' },
		status: 409,
		note: 'expired'
	});
	await t.req(user, 'POST', action, { body: { decision: 'approve' }, status: 409, note: 'again' });
	await t.req(user, 'GET', `/api/chat/conversations/${conversation}`, { note: 'end' });
});
