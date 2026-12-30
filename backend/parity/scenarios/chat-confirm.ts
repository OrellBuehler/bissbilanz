import { chat, chats, conversation, held, idle } from '../lib/chat';
import { asked, claudeUser, text, use, type Turn } from '../lib/claude';
import { scenario, type Scenario, type User } from '../lib/scenario';

const MISSING = '123e4567-e89b-42d3-a456-426614174000';

type Call = [string, Record<string, unknown>];

/** What happens to the card of a call: confirmed, refused, or none is expected. */
type Decision = 'approve' | 'reject' | 'none';

type Step = {
	call: Call;
	decide?: Decision;
	/** Runs while the card waits, so it is stale when it is confirmed. */
	meanwhile?: (t: Scenario, user: User) => Promise<unknown>;
};

/** One message the model answers with all the calls at once; every card is decided in turn. */
async function confirmations(
	t: Scenario,
	user: User,
	name: string,
	steps: Step[],
	locale: 'en' | 'de' = 'en'
) {
	const c = await conversation(t, user, name);
	await c.send(name, `case:${name}`, { context: { locale } });
	await idle(t, user);
	for (const [i, step] of steps.entries()) {
		if ((step.decide ?? 'approve') === 'none') continue;
		const note = `${name} ${i} ${step.call[0]}`;
		const detail = await c.detail(note);
		await step.meanwhile?.(t, user);
		await t.req(user, 'POST', `/api/chat/actions/${detail.ref('pendingActions.0.id')}`, {
			body: { decision: step.decide ?? 'approve' },
			note
		});
		await idle(t, user);
	}
	await c.detail(`${name} end`);
}

const script = (steps: Step[]): Turn[] => [
	steps.map((step) => use(step.call[0], step.call[1])),
	[text('Done.')]
];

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
	// A day's status adds its entries up in whatever order the rows come, which shows next to a
	// value as large as this one's.
	await t.sql(`UPDATE food_entries SET date = '2026-03-05' WHERE id = $1`, [user.ids.entryMax]);
	const list = await steps(user);
	chats(t, { [`case:${name}`]: script(list) });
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
const budget = async (t: Scenario, user: User): Promise<Step[]> => {
	const id = user.ids;
	// The result of an update lists the entry's day in no fixed order, so it has the day to itself.
	const alone = t.id(`alone-${user.id}`);
	await t.sql(
		`INSERT INTO food_entries (id, user_id, date, meal_type, servings, quick_name, quick_calories)
		 VALUES ($1, $2, '2026-05-21', 'Lunch', 1, 'Alone', 100)`,
		[alone, user.id]
	);
	const water = (i: number) =>
		call('set_day_properties', { date: `2026-05-1${i}`, waterMl: 100 + i }, 'none');
	return [
		...Array.from({ length: 10 }, (_, i) => water(i)),
		call('log_food', { foodId: id.foodFull, mealType: 'Lunch', servings: 1.5, date: '2026-05-20' }),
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
		call('update_entry', { entryId: alone, servings: 2, notes: null }),
		call('log_supplement', { supplementId: id.supplementSpecificDays }, 'reject'),
		call('update_recipe', { recipeId: id.recipeFull, name: 'Nur der Name' }),
		call('update_food', { foodId: id.foodMagnesium, name: 'Mg', ratingNote: '' }),
		call('set_day_properties', { date: '2026-03-03', waterMl: '750' })
	];
};

/** Photos, steps and recipes folded into another, set up as they are needed. */
const extras = async (t: Scenario, user: User): Promise<Step[]> => {
	const id = user.ids;
	await t.sql(`UPDATE foods SET image_url = '/uploads/old.webp' WHERE id = $1`, [id.foodFull]);
	await t.sql(`UPDATE foods SET image_url = NULL WHERE id = $1`, [id.foodUnicode]);
	await t.sql(`UPDATE recipes SET cooked_weight = 900 WHERE id = $1`, [id.recipeHalf]);
	return [
		call('update_food', { foodId: id.foodFull, imageUrl: '/uploads/old.webp' }, 'reject'),
		call('update_food', { foodId: id.foodFull, imageUrl: 'https://example.com/new.webp' }),
		call('update_food', { foodId: id.foodUnicode, imageUrl: '/uploads/first.webp' }),
		call('update_recipe', {
			recipeId: id.recipeFull,
			imageUrl: '/uploads/dish.webp',
			includeRecipes: [
				{ recipeId: id.recipeHalf, grams: 450.5 },
				{ recipeId: id.recipeHalf, servings: '2' }
			],
			steps: [
				{ text: 'Mix', imageUrl: '/uploads/step.webp' },
				{ text: 'Bake', imageUrl: null }
			]
		}),
		call('unlog_supplement', { supplementId: MISSING }, 'none')
	];
};

const reminded = async (t: Scenario, user: User): Promise<Step[]> => {
	const id = user.ids;
	await t.sql(
		`UPDATE reminders SET meal_type = (SELECT name FROM custom_meal_types WHERE id = $2) WHERE id = $1`,
		[id.reminderMeal, id.mealUnicode]
	);
	return [call('delete_meal_type', { mealTypeId: id.mealUnicode })];
};

/** A day with more entries than one card holds, and one with exactly as many. */
const copies = async (t: Scenario, user: User): Promise<Step[]> => {
	for (const [date, count] of [
		['2026-06-01', 201],
		['2026-06-02', 200]
	]) {
		await t.sql(
			`INSERT INTO food_entries (id, user_id, date, meal_type, servings, quick_name, quick_calories, eaten_at)
			 SELECT gen_random_uuid(), $1, $2::date, 'Lunch', 1, 'item ' || n, n, $2::date + n * interval '1 minute'
			 FROM generate_series(1, $3::int) n`,
			[user.id, date, count]
		);
	}
	return [
		call('copy_entries', { fromDate: '2026-06-01', toDate: '2026-06-03' }, 'none'),
		call('copy_entries', { fromDate: '2026-06-02', toDate: '2026-06-04' }, 'reject')
	];
};

const cards = (name: string, run: (t: Scenario) => Promise<void>) => scenario(name, run, chat);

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
	await batch(t, 'budget-en', (user) => budget(t, user));
	await batch(t, 'budget-de', (user) => budget(t, user), {
		locale: 'de',
		zone: 'Pacific/Kiritimati'
	});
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

cards('chat cards: photos, reminders and included recipes', async (t) => {
	await batch(t, 'extras-en', (user) => extras(t, user));
	await batch(t, 'extras-de', (user) => extras(t, user), { locale: 'de' });
	await batch(t, 'reminded', (user) => reminded(t, user));
});

cards('chat cards: as many lines as a card holds', (t) =>
	batch(t, 'copies', (user) => copies(t, user))
);

cards('chat cards: expired and answered twice', async (t) => {
	const user = await claudeUser(t);
	chats(t, {
		'case:expired': script([call('delete_weight', { weightId: user.ids.weightPrev })])
	});
	const c = await conversation(t, user, 'expired');
	await c.send('expired', 'case:expired');
	await idle(t, user);
	const detail = await c.detail('paused');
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
	await c.detail('end');
});

/** The ten writes a run makes at once, then calls that all wait for a card. */
async function pastLimit(
	t: Scenario,
	name: string,
	steps: (user: User) => Step[] | Promise<Step[]>,
	options: { locale?: 'en' | 'de' } = {}
) {
	const user = await claudeUser(t, { locale: options.locale });
	await t.sql(`UPDATE user_preferences SET time_zone = 'Europe/Zurich' WHERE user_id = $1`, [
		user.id
	]);
	await t.sql(`UPDATE food_entries SET date = '2026-03-05' WHERE id = $1`, [user.ids.entryMax]);
	const water = Array.from({ length: 10 }, (_, i) =>
		call('set_day_properties', { date: `2026-05-1${i}`, waterMl: 100 + i }, 'none')
	);
	const list = await steps(user);
	chats(t, {
		[`case:${name}`]: [...script(water).slice(0, 1), ...script(list)]
	});
	await confirmations(t, user, name, [...water, ...list], options.locale);
}

const food = {
	servingSize: 1,
	servingUnit: 'g',
	calories: 1,
	protein: 0,
	carbs: 0,
	fat: 0,
	fiber: 0
};

// Two batches: the ids a call creates and the seeded ones an update names sort by chance.
const creations = (user: User): Step[] => {
	const id = user.ids;
	return [
		call('create_food', { name: 'Neu', ...food, labels: [] }),
		call('create_recipe', {
			name: 'Bowl',
			totalServings: 2,
			ingredients: [
				{ foodId: id.foodFull, quantity: 1234.5, servingUnit: 'g' },
				{ foodId: MISSING, quantity: 1, servingUnit: 'ml' }
			],
			includeRecipes: [{ recipeId: id.recipeHalf, grams: 10 }],
			steps: []
		}),
		call('create_supplement', {
			name: 'Zink',
			scheduleRule: 'FREQ=DAILY',
			scheduleDays: [],
			reminderTimes: ['08:00', '20:00'],
			ingredients: [{ foodId: id.foodVitaminD }, { food: { name: 'Zink', ...food, zinc: 10 } }]
		}),
		call('plan_meals', {
			meals: [
				{ date: '2026-12-30', mealType: 'Dinner', foodId: id.foodFull, servings: 1.5 },
				{ date: '2026-12-29', mealType: 'Lunch', quickName: 'Suppe 🍲', people: 3 }
			]
		}),
		// One item, and a rebuild only refused: rows made at once are listed by their random ids.
		call('add_shopping_items', { items: ['2 Zitronen'] }),
		call('create_shopping_list', {}, 'reject'),
		call('create_meal_type', { name: 'Spät', sortOrder: 9 }),
		call('create_reminder', { kind: 'weight', time: '07:00', weekdays: [1, 2] }),
		call('log_fast', {
			startedAt: '2026-11-18T19:00:00+01:00',
			endedAt: '2026-11-19T11:00:00+01:00',
			targetHours: 16
		}),
		call('log_sleep', { durationMinutes: 420, quality: 7 })
	];
};

const updates = (user: User): Step[] => {
	const id = user.ids;
	return [
		call('update_shopping_item', { id: id.shoppingOwn, checked: true }),
		call('delete_shopping_item', { id: id.shoppingOrder }),
		call('update_planned_meal', { id: id.plannedFood, servings: 2 }),
		call('delete_planned_meal', { id: id.plannedQuick }),
		call('update_reminder', { reminderId: id.reminderSleep, enabled: false }),
		call('update_fast', { fastId: id.fastShort, targetHours: 14 }),
		call('update_sleep', { id: id.sleepFull, notes: null }),
		call('update_weight', { weightId: id.weightPrev, weightKg: 70.25, notes: '' })
	];
};

/** A supplement whose schedule only the old fields say, or nothing says. */
const schedules = async (t: Scenario, user: User): Promise<Step[]> => {
	const id = user.ids;
	await t.sql(
		`UPDATE supplements SET schedule_rule = NULL, schedule_type = 'specific_days', schedule_days = '{1,4}' WHERE id = $1`,
		[id.supplementSpecificDays]
	);
	await t.sql(
		`UPDATE supplements SET schedule_rule = NULL, schedule_type = 'weekly', schedule_days = '{9}' WHERE id = $1`,
		[id.supplementDaily]
	);
	await t.sql(`DELETE FROM user_preferences WHERE user_id = $1`, [user.id]);
	return [
		call('update_supplement', {
			supplementId: id.supplementSpecificDays,
			name: 'Alt',
			scheduleRule: null,
			scheduleDays: [2],
			reminderTimes: []
		}),
		call('update_supplement', {
			supplementId: id.supplementDaily,
			scheduleRule: 'FREQ=DAILY;INTERVAL=3'
		}),
		call('update_supplement', { supplementId: 'nope', name: 'x' }, 'none'),
		call('update_supplement', { supplementId: MISSING, name: 'x' }, 'none'),
		call('update_meal_type', { mealTypeId: MISSING, name: 'x' }, 'none'),
		call('set_food_labels', { foodId: id.foodMin, labels: [] }),
		call('update_preferences', { visibleNutrients: ['iron'], pinnedInsights: [] }),
		call('update_food', { foodId: MISSING, name: 'x' }, 'none'),
		call('log_food', {
			quickName: 'Pizza',
			quickCalories: 900,
			mealType: 'Dinner',
			servings: 1,
			date: '2026-05-25'
		})
	];
};

cards('chat cards: creations past the limit', async (t) => {
	await pastLimit(t, 'creations-en', creations);
	await pastLimit(t, 'creations-de', creations, { locale: 'de' });
});

cards('chat cards: other updates past the limit', async (t) => {
	await pastLimit(t, 'updates-en', updates);
	await pastLimit(t, 'updates-de', updates, { locale: 'de' });
});

cards('chat cards: old schedules and no preferences', async (t) => {
	await pastLimit(t, 'schedules-en', (user) => schedules(t, user));
	await pastLimit(t, 'schedules-de', (user) => schedules(t, user), { locale: 'de' });
});

/** A user without stored preferences asks before a default nutrient is dropped. */
cards('chat cards: default nutrients dropped without preferences', async (t) => {
	await batch(t, 'bare', async (user) => {
		await t.sql(`DELETE FROM user_preferences WHERE user_id = $1`, [user.id]);
		return [call('update_preferences', { visibleNutrients: ['iron'] })];
	});
});

/** Stored custom reference values: a map that drops one asks first, one that keeps them does not. */
const references = async (t: Scenario, user: User): Promise<Step[]> => {
	const id = user.ids;
	await t.sql(
		`UPDATE user_preferences SET nutrient_reference_set = 'custom',
		 custom_nutrient_references = '{"iron": 18, "zinc": 12.5}', pinned_insights = '{tef,dii-score}'
		 WHERE user_id = $1`,
		[user.id]
	);
	return [
		call('update_preferences', { customNutrientReferences: { iron: 20 } }, 'reject'),
		call('update_preferences', { customNutrientReferences: {} }, 'reject'),
		call(
			'update_preferences',
			{ customNutrientReferences: null, pinnedInsights: ['tef'] },
			'reject'
		),
		call('update_preferences', { customNutrientReferences: { iron: 18, zinc: 9 } }, 'none'),
		call('update_preferences', { nutrientReferenceSet: 'ch' }, 'none'),
		call('update_preferences', { pinnedInsights: ['dii-score', 'tef', 'tef'] }, 'none'),
		call(
			'update_preferences',
			{
				favoriteMealTimeframes: [
					{
						mealType: 'Lunch',
						customMealTypeId: id.mealBrunch,
						startTime: '12:00',
						endTime: '13:00'
					}
				]
			},
			'none'
		),
		call('delete_recipe', { recipeId: id.recipeHalf, force: true }, 'reject')
	];
};

cards('chat cards: custom reference values', async (t) => {
	await batch(t, 'references-en', (user) => references(t, user));
	await batch(t, 'references-de', (user) => references(t, user), { locale: 'de' });
});

/** A rename that takes reminders and its place in the meal order along, and every day of a week. */
const renames = async (t: Scenario, user: User): Promise<Step[]> => {
	const id = user.ids;
	await t.sql(
		`UPDATE reminders SET meal_type = (SELECT name FROM custom_meal_types WHERE id = $2) WHERE id = $1`,
		[id.reminderMeal, id.mealUnicode]
	);
	await t.sql(
		`UPDATE user_preferences SET meal_order = ARRAY['Breakfast', (SELECT name FROM custom_meal_types WHERE id = $2)] WHERE user_id = $1`,
		[user.id, id.mealUnicode]
	);
	await t.sql(`UPDATE reminders SET weekdays = '{6,0,1,2,3,4,5,5}' WHERE id = $1`, [
		id.reminderWeight
	]);
	return [
		call('update_meal_type', { mealTypeId: id.mealUnicode, name: 'Abendbrot' }, 'reject'),
		call('delete_reminder', { reminderId: id.reminderWeight }, 'reject')
	];
};

cards('chat cards: renamed meals and daily reminders', async (t) => {
	for (const locale of ['en', 'de'] as const) {
		await pastLimit(t, `renames-${locale}`, (user) => renames(t, user), { locale });
	}
});

/** Without stored preferences a fast is dated in UTC. */
cards('chat cards: a fast without preferences', async (t) => {
	await batch(t, 'utc', async (user) => {
		await t.sql(`DELETE FROM user_preferences WHERE user_id = $1`, [user.id]);
		return [call('delete_fast', { fastId: user.ids.fastShort })];
	});
});

/** A food only a logged recipe uses asks before its nutrition changes, one nothing uses only before its photo goes. */
const indirect = async (t: Scenario, user: User): Promise<Step[]> => {
	const id = user.ids;
	await t.sql(`DELETE FROM food_entries WHERE food_id = ANY($1)`, [
		[id.foodFull, id.foodMagnesium]
	]);
	await t.sql(`DELETE FROM recipe_ingredients WHERE food_id = $1`, [id.foodMagnesium]);
	await t.sql(`DELETE FROM supplement_ingredients WHERE food_id = $1`, [id.foodMagnesium]);
	await t.sql(`UPDATE foods SET image_url = '/uploads/lonely.webp' WHERE id = $1`, [
		id.foodMagnesium
	]);
	return [
		call('update_food', { foodId: id.foodFull, protein: 12 }, 'reject'),
		call('update_food', { foodId: id.foodMagnesium, protein: 12 }, 'none'),
		call('update_food', { foodId: id.foodMagnesium, imageUrl: null })
	];
};

cards('chat cards: foods used only through recipes, or not at all', (t) =>
	batch(t, 'indirect', (user) => indirect(t, user))
);

const approve = (t: Scenario, user: User, fields: string[], on = true) =>
	t.req(user, 'PATCH', '/api/preferences', {
		body: Object.fromEntries(fields.map((field) => [`chatAutoApprove${field}`, on]))
	});

/** One call of every kind; those whose kinds are all switched on run without a card. */
const kinds = (user: User, on: string[]): Step[] => {
	const id = user.ids;
	const step = (needed: string[], name: string, input: Record<string, unknown>) =>
		call(name, input, needed.every((kind) => on.includes(kind)) ? 'none' : 'reject');
	return [
		step(['DiaryDeletes'], 'delete_entry', { entryId: id.entryFood }),
		step(['DiaryDeletes'], 'unlog_supplement', {
			supplementId: id.supplementDaily,
			date: '2026-03-02'
		}),
		step(['DiaryDeletes'], 'set_day_properties', { date: '2026-03-02', notes: null }),
		step(['LibraryDeletes'], 'delete_supplement', { supplementId: id.supplementInactive }),
		step(['LibraryDeletes', 'DiaryDeletes'], 'delete_recipe', {
			recipeId: id.recipeFull,
			force: true
		}),
		step(['LibraryDeletes'], 'delete_meal_type', { mealTypeId: id.mealUnicode }),
		step(['LibraryChanges'], 'update_food', { foodId: id.foodFull, calories: 123 }),
		step(['BulkChanges'], 'copy_entries', { fromDate: '2026-03-02', toDate: '2026-03-09' }),
		step(['Preferences'], 'update_preferences', { visibleNutrients: ['sodium'] })
	];
};

const KINDS = ['DiaryDeletes', 'LibraryDeletes', 'LibraryChanges', 'BulkChanges', 'Preferences'];

cards('chat approvals: one kind at a time', async (t) => {
	for (const kind of KINDS) {
		await batch(t, `only-${kind}`, async (user) => {
			await approve(t, user, [kind]);
			return kinds(user, [kind]);
		});
	}
});

cards('chat approvals: everything, one by one or at once', async (t) => {
	for (const [name, fields] of [
		['none', []],
		['each', KINDS],
		['all', ['All']],
		['both', ['All', 'Preferences']]
	] as const) {
		await batch(t, `every-${name}`, async (user) => {
			await approve(t, user, [...fields]);
			return kinds(user, fields.length > 0 ? KINDS : []);
		});
	}
});

/** Calls that run without a card count as writes; past ten, only bulk changes run without one. */
cards('chat approvals: writes past the limit', async (t) => {
	for (const [name, fields] of [
		['library', ['LibraryChanges', 'DiaryDeletes']],
		['bulk', ['BulkChanges']],
		['both', ['BulkChanges', 'LibraryChanges', 'DiaryDeletes']],
		['all', ['All']]
	] as const) {
		const on = (kind: string) => fields.some((field) => field === 'All' || field === kind);
		await pastLimit(t, `limit-${name}`, async (user) => {
			await approve(t, user, [...fields]);
			const decide = (...needed: string[]) => (needed.every(on) ? 'none' : 'reject');
			return [
				call('log_weight', { weightKg: 80.5, date: '2026-03-10' }, decide('BulkChanges')),
				call(
					'update_food',
					{ foodId: user.ids.foodFull, calories: 123 },
					decide('BulkChanges', 'LibraryChanges')
				),
				call('delete_entry', { entryId: user.ids.entryFood }, decide('BulkChanges', 'DiaryDeletes'))
			];
		});
	}
});

cards('chat approvals: pre-approved calls use up the ten writes', (t) =>
	batch(t, 'counted', async (user) => {
		await approve(t, user, ['Preferences']);
		const sets = [['sodium'], ['iron'], ['zinc']];
		return Array.from({ length: 12 }, (_, i) =>
			call('update_preferences', { visibleNutrients: sets[i % 3] }, i < 10 ? 'none' : 'reject')
		);
	})
);

/** After a pause the count comes from the stored calls. */
cards('chat approvals: pre-approved calls count on after a card', (t) =>
	batch(t, 'resumed', async (user) => {
		await approve(t, user, ['Preferences']);
		const sets = [['sodium'], ['iron'], ['zinc']];
		const update = (i: number) =>
			call('update_preferences', { visibleNutrients: sets[i % 3] }, i < 10 ? 'none' : 'reject');
		const eleven = Array.from({ length: 11 }, (_, i) => update(i));
		const card = call('update_food', { foodId: user.ids.foodFull, calories: 123 });
		return [...eleven.slice(0, 8), card, ...eleven.slice(8)];
	})
);

cards('chat approvals: a message that waited in the queue', async (t) => {
	const user = await claudeUser(t);
	const first = held([text('The first answer.')], 3);
	chats(t, {
		'case:waited': [first.turn, [use('delete_sleep', { id: user.ids.sleepFull })], [text('Done.')]]
	});
	const c = await conversation(t, user, 'waited');
	await c.send('one', 'case:waited');
	await asked(t, 'case:waited', first.arrived);
	await c.send('two', 'and the sleep', {}, 202, true);
	await approve(t, user, ['DiaryDeletes']);
	first.release();
	await idle(t, user, 2);
	await c.detail('end');
});

/** A switch counts for the next call that would ask, also in an answer that waits for a card. */
cards('chat approvals: switched while a card waits', async (t) => {
	await batch(t, 'switched-on', async (user) => [
		{
			call: ['delete_weight', { weightId: user.ids.weightPrev }],
			decide: 'reject',
			meanwhile: (t) => approve(t, user, ['DiaryDeletes'])
		},
		call('delete_sleep', { id: user.ids.sleepFull }, 'none')
	]);
	const user = await claudeUser(t);
	await approve(t, user, ['All']);
	chats(t, {
		'case:later': [
			[use('delete_weight', { weightId: user.ids.weightPrev })],
			[text('Done.')],
			[use('delete_sleep', { id: user.ids.sleepFull })],
			[text('Done.')]
		]
	});
	const c = await conversation(t, user, 'later');
	await c.send('one', 'case:later');
	await idle(t, user);
	await approve(t, user, ['All'], false);
	await c.send('two', 'and the sleep');
	await idle(t, user, 2);
	await c.detail('end');
});

/** The assistant cannot switch its own confirmations off. */
cards('chat approvals: not from the assistant itself', (t) =>
	batch(t, 'itself', () => [
		...['All', ...KINDS].map((kind) =>
			call('update_preferences', { [`chatAutoApprove${kind}`]: true }, 'none')
		),
		call(
			'update_preferences',
			{ chatAutoApproveDiaryDeletes: true, startPage: 'dashboard' },
			'none'
		)
	])
);
