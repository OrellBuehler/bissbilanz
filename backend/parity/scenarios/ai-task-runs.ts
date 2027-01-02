import {
	CLAUDE_PROFILE,
	asked,
	hold,
	claudeUser,
	conversations,
	done,
	results,
	runTask,
	settled,
	text,
	thinking,
	use,
	type Block,
	type Turn
} from '../lib/claude';
import { fixture, scenario, type Scenario } from '../lib/scenario';

const OFF = 'world.openfoodfacts.org';
const MISSING = '123e4567-e89b-12d3-a456-426614174000';
const claude = { serial: true, profile: CLAUDE_PROFILE };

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
const quick = (name: string, values: Record<string, unknown> = {}) =>
	use('log_food', log({ quickName: name, quickCalories: 100.5, ...values }));

/** An answer whose connection drops half way. */
const cut: Turn = {
	raw: { cut: true, headers: { 'content-type': 'application/json' }, body: '{"id":"msg_cut",' }
};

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
	nutrients: [],
	swissFoodId: 0,
	barcode: null,
	ingredientsText: '',
	...values
});

const product = {
	product_name: 'Cola Parity',
	brands: 'Marke',
	quantity: '330 ml',
	nutriments: {
		'energy-kcal_100g': 42,
		proteins_100g: 0,
		carbohydrates_100g: 10.6,
		fat_100g: 0,
		sugars_100g: 10.6
	},
	nutriscore_grade: 'e'
};

const outside = (t: Scenario) => {
	t.mock(OFF, (call) => {
		if (call.path.includes('/search')) {
			const q = new URL(call.path, `https://${OFF}`).searchParams.get('search_terms');
			if (q === 'down') return { status: 503 };
			return { json: { count: 1, products: [{ ...product, code: '4000000000079' }] } };
		}
		if (call.path.includes('4000000000000')) return { status: 404 };
		return { json: { status: 1, product } };
	});
};

const calls = (t: Scenario) => t.upstreamCalls(undefined, { unordered: true });

scenario(
	'ai task runs: read tools and refused calls',
	async (t) => {
		outside(t);
		const user = await claudeUser(t, { autoLog: true });
		const many: Block[] = Array.from({ length: 22 }, () => use('list_recipes', { query: 'zzz' }));
		conversations(t, {
			'run-tools': [
				[
					thinking(),
					text('Looking.'),
					use('search_foods', { query: 'Skyr', limit: 50 }),
					use('search_foods', { query: '', limit: null }),
					use('list_recipes', { query: '' }),
					use('get_recipe', { recipeId: user.ids.recipeFull }),
					use('get_recipe', { recipeId: MISSING }),
					use('get_recipe', { recipeId: 'nope' })
				],
				[
					use('find_food_by_barcode', { barcode: '7610000000017' }),
					use('find_food_by_barcode', { barcode: '4000000000000' }),
					use('find_food_by_barcode', { barcode: '4000000000079' }),
					use('search_openfoodfacts', { query: 'cola', limit: 9 }),
					use('search_openfoodfacts', { query: 'down', limit: null }),
					use('search_nutrient_database', { query: 'apple' }),
					use('nothing', {})
				],
				[
					use('log_food', log({ servings: -1 })),
					use('log_food', log({ mealType: null, quickName: 'x', quickCalories: 1 })),
					use('log_food', log({ foodId: MISSING })),
					use('log_food', log({ recipeId: MISSING })),
					use('log_food', log({ mealType: 'Nope', quickName: 'x', quickCalories: 1 })),
					use('log_food', log({ mealType: 'constructor', quickName: 'y', quickCalories: 1 })),
					use('log_food', log({ quickName: 'x', quickCalories: 1, eatenAt: 'noon' })),
					use('log_food', log({})),
					use('log_food', { servings: 'two' }),
					use('complete_ai_task', { resultSummary: 'too early' }),
					use('dismiss_ai_task', { reason: 'too early' })
				],
				[use('complete_ai_task', { resultSummary: '' }), use('dismiss_ai_task', {})],
				many,
				[use('dismiss_ai_task', { reason: 'Nothing to log.' })]
			]
		});
		await runTask(t, user, 'run-tools');
		calls(t);
	},
	claude
);

scenario(
	'ai task runs: create and log foods',
	async (t) => {
		outside(t);
		const user = await claudeUser(t, { autoLog: true, locale: 'de' });
		const cola = food({ name: 'Cola', barcode: '4000000000079', servingSize: 100, carbs: 10.6 });
		const made: Record<string, string> = {};
		conversations(t, {
			'run-create': [
				[use('find_food_by_barcode', { barcode: '4000000000079' })],
				[
					use('create_food', cola),
					use('create_food', food({ barcode: '7610000000017' })),
					use('create_food', food({ fdcId: 4, swissFoodId: 5 })),
					use('create_food', food({ swissFoodId: 290 })),
					use('create_food', food({ servingSize: -1 })),
					use('create_food', food({ servingUnit: 'bowl' })),
					use('create_food', { name: 'x' })
				],
				[use('create_food', cola)],
				(request, side) => {
					made[side] = results(request)[0].foodId;
					return [
						use('create_food', cola),
						use(
							'create_food',
							food({
								nutrients: [
									{ nutrient: 'vitaminC', amount: 0 },
									{ nutrient: 'sugar', amount: 0 },
									{ nutrient: 'sodium', amount: 12.5 },
									{ nutrient: 'sodium', amount: 13 }
								],
								ingredientsText: 'water',
								brand: 'Hof',
								swissFoodId: 290
							})
						),
						use('create_food', food({ barcode: '4000000000086', swissFoodId: 290 }))
					];
				},
				(request, side) => [
					use('log_food', log({ foodId: made[side], quantityDescription: 'one can' })),
					use('log_food', log({ foodId: made[side], quantityDescription: 'one can' })),
					use('log_food', log({ foodId: results(request)[1].foodId, servings: 1.5 })),
					use(
						'log_food',
						log({ recipeId: user.ids.recipeFull, eatenAt: '2026-03-10T23:30:00+05:00' })
					),
					quick('Bread', { mealType: 'snack', quickFiber: 2 }),
					quick('Bread', { mealType: 'snack', quickFiber: 2 })
				],
				done('Fertig.')
			]
		});
		await runTask(t, user, 'run-create');
		await t.req(user, 'GET', '/api/entries', { query: { date: '2026-03-10' } });
		await t.req(user, 'GET', '/api/foods', { query: { q: 'Cola' } });
		calls(t);
		// The ledger keys of new foods hash their random ids.
		await t.sql(`DELETE FROM claude_task_ledger WHERE summary ~ '(Cola|Iced tea)'`);
	},
	claude
);

scenario(
	'ai task runs: review and accept',
	async (t) => {
		outside(t);
		const user = await claudeUser(t);
		conversations(t, {
			'run-review': [
				[use('create_food', food({ name: 'Mate', barcode: '4000000000093', calories: 20 }))],
				(request) => [
					use('log_food', log({ foodId: results(request)[0].foodId, servings: 2 })),
					use('log_food', log({ foodId: results(request)[0].foodId, mealType: 'Dinner' })),
					use('log_food', log({ foodId: user.ids.foodFull, servings: 0.33 })),
					use('log_food', log({ recipeId: user.ids.recipeFull, servings: 2 })),
					quick('Cake', { servings: 3 })
				],
				done('Please check.')
			]
		});
		const made = await runTask(t, user, 'run-review', { eatenAt: '2026-03-10T07:15:00+01:00' });
		const accept = `/api/ai-tasks/${made.ref('task.id')}/proposal/accept`;
		const listed = await t.req(user, 'GET', '/api/ai-tasks', { query: { status: 'pending' } });
		const item = (n: number) => listed.ref(`tasks.0.claudeProcessing.proposal.items.${n}.id`);
		await t.req(user, 'POST', accept, { body: { itemIds: [] }, status: 400 });
		await t.req(user, 'POST', accept, { body: { itemIds: [MISSING] }, status: 400 });
		await t.req(user, 'POST', accept, { raw: '{', status: 400 });
		await t.req(user, 'POST', accept, { raw: '[]', status: 400 });
		await t.req(null, 'POST', accept, { status: 401 });
		await t.req(user, 'POST', `/api/ai-tasks/${MISSING}/proposal/accept`, { status: 404 });
		await t.sql(`DELETE FROM food_entries WHERE user_id = $1 AND recipe_id IS NOT NULL`, [user.id]);
		await t.sql(`DELETE FROM planned_meals WHERE user_id = $1`, [user.id]);
		await t.sql(`DELETE FROM recipes WHERE user_id = $1 AND name = 'Overnight Oats 🥣'`, [user.id]);
		await t.req(user, 'POST', accept, { status: 409, note: 'recipe gone' });
		await t.req(user, 'GET', '/api/ai-tasks', { note: 'stale item dropped' });
		await t.req(user, 'POST', accept, { body: { itemIds: [item(2), item(0)] } });
		await t.req(user, 'POST', accept, { status: 409 });
		await t.req(user, 'GET', '/api/entries', { query: { date: '2026-03-10' } });
		await t.req(user, 'GET', '/api/ai-tasks');
		calls(t);
	},
	claude
);

scenario(
	'ai task runs: stops without finishing',
	async (t) => {
		const scripts: Record<string, Turn[]> = {
			'stop-idle': [[text('Hm.')], [text('Still.')]],
			'stop-cut': [
				{ content: [text('Lo')], stop: 'max_tokens' },
				{ content: [use('log_food', log({}))], stop: 'max_tokens' }
			],
			'stop-tool-cut': [{ content: [quick('x')], stop: 'max_tokens' }, done()],
			'stop-refused': [{ content: [], stop: 'refusal' }],
			'stop-schema': [
				{ content: [quick('x')], stop: 'schema_enforcement_failed' },
				{ content: [quick('x')], stop: 'schema_enforcement_failed' }
			],
			'stop-paused': [
				{
					content: [{ type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: {} }],
					stop: 'pause_turn',
					container: 'box_1'
				},
				{
					content: [{ type: 'web_search_tool_result', tool_use_id: 'srv_1', content: [] }],
					stop: 'pause_turn'
				},
				{
					content: [{ type: 'server_tool_use', id: 'srv_2', name: 'web_search', input: {} }],
					stop: 'max_tokens'
				},
				done('After the search.')
			],
			'stop-other': [{ content: [text('?')], stop: 'stop_sequence' }],
			'stop-loop': Array.from({ length: 7 }, () => [use('list_recipes', { query: 'zzz' })]),
			'stop-partial': [[quick('Half')], [text('Hm.')], [text('Still.')]]
		};
		conversations(t, scripts);
		const user = await claudeUser(t, { autoLog: true });
		let count = 0;
		for (const name of Object.keys(scripts)) await runTask(t, user, name, {}, ++count);
		t.upstreamCalls();
	},
	claude
);

scenario(
	'ai task runs: API errors',
	async (t) => {
		const scripts: Record<string, Turn[]> = {
			'error-bad': [{ error: 400, type: 'invalid_request_error', message: 'bad request' }],
			'error-too-bad': [{ error: 400, type: 'invalid_request_error', message: 'bad request' }],
			'error-auth': [{ error: 401, type: 'authentication_error' }],
			'error-server': [{ error: 500 }, { error: 500 }, { error: 500 }],
			'error-busy': [{ error: 529, type: 'overloaded_error' }],
			'error-drop': [{ raw: { drop: true } }, { raw: { drop: true } }, { raw: { drop: true } }],
			'error-cut': [cut, cut, cut],
			'error-garbage': [{ raw: { body: 'nope' } }],
			'error-policy': [
				{
					error: 400,
					type: 'invalid_request_error',
					message: 'Output blocked by content filtering policy'
				}
			]
		};
		conversations(t, scripts);
		for (const name of Object.keys(scripts)) {
			const user = await claudeUser(t, { empty: true });
			await runTask(t, user, name);
		}
		t.upstreamCalls();
	},
	claude
);

scenario(
	'ai task runs: the next model',
	async (t) => {
		conversations(t, {
			'model-busy': [
				{ error: 529, type: 'overloaded_error' },
				[thinking(), text('a'), use('list_recipes', { query: '' })],
				{ error: 529, type: 'overloaded_error' },
				done()
			],
			'model-cut': [cut, done()],
			'model-none': [
				{ error: 404, type: 'not_found_error', message: 'model: not found' },
				{ error: 404, type: 'not_found_error', message: 'model: not found' }
			],
			// A switch in the middle of a run: the history goes along without thinking and
			// web tools, a paused turn starts again, and an unfit fallback is passed over.
			'model-history': [
				[thinking(), text('a'), use('list_recipes', { query: '' })],
				{
					content: [
						text('b'),
						{
							type: 'server_tool_use',
							id: 'srv1',
							name: 'web_search',
							input: { query: 'x' }
						}
					],
					stop: 'pause_turn'
				},
				{ error: 529, type: 'overloaded_error' },
				{ error: 400, type: 'invalid_request_error', message: 'not for this model' },
				done()
			]
		});
		let count = 0;
		const user = await claudeUser(t, { empty: true });
		await t.sql(
			`UPDATE claude_access SET task_model = 'claude-opus-5-5',
			 task_fallback_models = '{claude-sonnet-5-5,claude-haiku-4-5}' WHERE user_id = $1`,
			[user.id]
		);
		for (const name of ['model-busy', 'model-cut', 'model-none', 'model-history'])
			await runTask(t, user, name, {}, ++count);
		t.upstreamCalls();
	},
	claude
);

scenario(
	'ai task runs: caps of one meal',
	async (t) => {
		const creates = (from: number) =>
			Array.from({ length: 4 }, (_, i) => use('create_food', food({ name: `F${from + i}` })));
		const logs = () => Array.from({ length: 16 }, () => quick('n'));
		conversations(t, {
			'cap-logs': [logs(), logs(), done()],
			'cap-foods': [creates(0), creates(4), done()]
		});
		const user = await claudeUser(t, { empty: true });
		await runTask(t, user, 'cap-logs', {}, 1);
		await runTask(t, user, 'cap-foods', {}, 2);
		calls(t);
	},
	claude
);

scenario(
	'ai task runs: gates',
	async (t) => {
		const poor = await claudeUser(t, { empty: true });
		await t.sql(`UPDATE claude_access SET monthly_budget_usd = 0.01 WHERE user_id = $1`, [poor.id]);
		const locked = await claudeUser(t, { empty: true, access: false });
		const revoked = await claudeUser(t, { empty: true, autoLog: true });
		const moved = await claudeUser(t, { empty: true });
		const gone = await claudeUser(t, { empty: true });
		const logged = await claudeUser(t, { empty: true, autoLog: true });
		const revoke = (user: { id: string }, sql: string): Turn => {
			return async (_, side) => {
				await t.db.sql[side].unsafe(sql, [user.id]);
				return [quick('x')];
			};
		};
		conversations(t, {
			'gate-revoked': [
				revoke(revoked, `UPDATE claude_access SET enabled = false WHERE user_id = $1`)
			],
			'gate-moved': [
				revoke(moved, `UPDATE user_preferences SET ai_task_processor = 'device' WHERE user_id = $1`)
			],
			'gate-gone': [revoke(gone, `UPDATE ai_tasks SET status = 'dismissed' WHERE user_id = $1`)],
			'gate-logged': [
				[quick('kept')],
				revoke(logged, `UPDATE claude_access SET enabled = false WHERE user_id = $1`)
			]
		});
		await runTask(t, poor, 'gate-poor');
		await runTask(t, locked, 'gate-locked');
		await runTask(t, revoked, 'gate-revoked');
		await runTask(t, moved, 'gate-moved');
		await runTask(t, gone, 'gate-gone');
		await runTask(t, logged, 'gate-logged');
		t.upstreamCalls();
	},
	claude
);

const BLV = 'api.webapp.prod.blv.foodcase-services.com';
const FDC = 'api.nal.usda.gov';
const swiss = (name: string) =>
	JSON.parse(fixture(`swiss-foods/${name}`).toString('utf8')) as Record<string, unknown>;

const apple = {
	fdcId: 7,
	description: 'Apple, raw',
	dataType: 'Foundation',
	foodNutrients: [
		{ nutrientId: 1008, unitName: 'KCAL', value: 52 },
		{ nutrientId: 1003, unitName: 'G', value: 0.3 },
		{ nutrientId: 1087, unitName: 'MG', value: 6 },
		{ nutrientId: 1162, unitName: 'MG', value: 4.6 }
	]
};

/** The nutrient databases and the product database a run looks things up in. */
const databases = (t: Scenario) => {
	outside(t);
	const eggs = swiss('foods-ei-de.json') as unknown as {
		id: number;
		foodid: number;
		foodName: string;
	}[];
	t.mock(BLV, (call) => {
		const url = new URL(call.path, `https://${BLV}`);
		const path = url.pathname.split('/BLV-api')[1];
		if (path === '/versiondb') return { json: swiss('versiondb.json') };
		if (path === '/foods') {
			return { json: url.searchParams.get('search') === 'zzz' ? [] : eggs.slice(0, 2) };
		}
		const id = Number(path.split('/')[2]);
		const found = eggs.find((e) => e.id === id);
		return {
			json: { ...swiss('food-290-de.json'), id, foodid: found?.foodid, name: found?.foodName }
		};
	});
	t.mock(FDC, (call) => {
		if (call.method === 'GET') return { json: apple };
		const { query } = JSON.parse(Buffer.from(call.body, 'latin1').toString('utf8'));
		if (query === 'bad') return { status: 400 };
		return { json: { foods: query === 'nothing' ? [] : [apple] } };
	});
};

const egg = (values: Record<string, unknown> = {}) =>
	food({
		name: 'Ei',
		servingSize: 60,
		servingUnit: 'g',
		calories: 84,
		protein: 7.56,
		carbs: 0.18,
		fat: 5.88,
		swissFoodId: 290,
		fdcId: 0,
		...values
	});
const fruit = (values: Record<string, unknown> = {}) =>
	food({
		name: 'Apfel',
		servingSize: 200,
		servingUnit: 'g',
		calories: 104,
		protein: 0.6,
		carbs: 27,
		fdcId: 7,
		...values
	});
const cola = (values: Record<string, unknown> = {}) =>
	food({
		name: 'Cola',
		barcode: '4000000000079',
		servingSize: 330,
		calories: 139,
		carbs: 35,
		fdcId: 0,
		...values
	});

const lookups: Turn[] = [
	[
		use('search_openfoodfacts', { query: 'cola' }),
		use('find_food_by_barcode', { barcode: '4000000000079' }),
		use('find_food_by_barcode', { barcode: '4000000000000' }),
		use('find_food_by_barcode', { barcode: '7610000000017' }),
		use('search_openfoodfacts', { query: 'down' })
	],
	[
		use('create_food', cola({ servingUnit: 'g' })),
		use('create_food', cola({ servingSize: 100, calories: 42, carbs: 10.6 })),
		use('create_food', cola({ calories: 400 })),
		use('create_food', cola({ calories: 400 })),
		use('create_food', cola({ barcode: '7610000000017' }))
	],
	[
		use('create_food', fruit()),
		use('create_food', egg()),
		use('search_nutrient_database', { query: 'apple' }),
		use('search_nutrient_database', { query: 'nothing' }),
		use('search_nutrient_database', { query: 'bad' }),
		use('search_nutrient_database', { query: '' }),
		use('search_swiss_food_database', { query: 'ei' }),
		use('search_swiss_food_database', { query: 'ei', language: 'de', limit: 1 }),
		use('search_swiss_food_database', { query: 'zzz' }),
		use('search_swiss_food_database', { query: '%' })
	],
	[
		use('create_food', fruit({ swissFoodId: 290 })),
		use('create_food', fruit({ servingUnit: 'ml' })),
		use('create_food', fruit({ calories: 500 })),
		use('create_food', fruit({ nutrients: [{ nutrient: 'vitaminC', amount: 11 }] })),
		use('create_food', egg({ servingUnit: 'ml' })),
		use('create_food', egg({ calories: 500 })),
		use('create_food', egg()),
		use('create_food', egg({ name: 'Ei Marke', brand: 'Marke' })),
		use('create_food', egg({ name: 'Ei Code', barcode: '4000000000017' })),
		use(
			'create_food',
			egg({
				name: 'Ei Quelle',
				brand: 'Schweizer Nährwertdatenbank, BLV',
				nutrients: [
					{ nutrient: 'iron', amount: 2 },
					{ nutrient: 'vitaminA', amount: 0 }
				]
			})
		)
	],
	done('Looked everything up.')
];

for (const autoLog of [true, false]) {
	scenario(
		`ai task run: foods from databases, ${autoLog ? 'saved' : 'for review'}`,
		async (t) => {
			const user = await claudeUser(t, { autoLog });
			databases(t);
			conversations(t, { lookups });
			await runTask(t, user, 'lookups');
			await t.req(user, 'GET', '/api/foods', { query: { limit: '100' } });
			t.upstreamCalls((call) => call.host === 'api.anthropic.com');
		},
		{
			serial: true,
			profile: {
				name: `claude-sources-${autoLog ? 'saved' : 'review'}`,
				env: { ...CLAUDE_PROFILE.env, FDC_API_KEY: 'fdc-test' }
			}
		}
	);
}

const toasted: Turn[] = [[quick('Toast')], done('Toast.')];
const overloaded: Turn = { error: 529, type: 'overloaded_error', message: 'Overloaded' };

scenario(
	'ai task run: options switched off, and an answer that keeps failing',
	async (t) => {
		const user = await claudeUser(t, { autoLog: true });
		databases(t);
		await t.sql(
			`UPDATE user_preferences SET ai_web_research = false, ai_real_servings = false, ai_task_create_foods = false
			 WHERE user_id = $1`,
			[user.id]
		);
		// The attempt an edit starts ends only once the answer to the edit is read.
		const retries = { 1: hold(overloaded), 2: hold(overloaded) };
		conversations(t, {
			'options-off': [
				[
					use('find_food_by_barcode', { barcode: '4000000000079' }),
					use('search_openfoodfacts', { query: 'cola' }),
					use('create_food', cola()),
					quick('Toast')
				],
				done('Toast.')
			],
			'always-busy': [overloaded, retries[1].turn, retries[2].turn]
		});
		await runTask(t, user, 'options-off');

		const made = await t.req(user, 'POST', '/api/ai-tasks', {
			body: { description: 'always-busy', date: '2026-03-10' },
			status: 201
		});
		const task = `/api/ai-tasks/${made.ref('task.id')}`;
		for (const [failures, state] of [
			[1, 'retry_wait'],
			[2, 'retry_wait'],
			[3, 'dismissed']
		] as const) {
			await t.until(
				`attempt ${failures}`,
				`SELECT 1 FROM claude_task_runs WHERE user_id = $1 AND state = $2
				 AND (failures = $3 OR state = 'dismissed')`,
				[user.id, state, failures]
			);
			await t.req(user, 'GET', '/api/ai-tasks', { note: `attempt ${failures}` });
			if (failures !== 3) {
				// The worker may have taken the run up again before the answer is read.
				await t.req(user, 'PATCH', task, {
					body: { description: `always-busy ${failures}` },
					replace: [[/"state":"(queued|running|retrying)"/g, '"state":"<in flight>"']]
				});
				retries[failures].release();
			}
		}
		t.upstreamCalls((call) => call.host === 'api.anthropic.com');
		await t.sql(`DELETE FROM claude_task_ledger`);
	},
	claude
);

scenario(
	'ai task run: web fetch is not accepted',
	async (t) => {
		const user = await claudeUser(t, { autoLog: true, empty: true });
		conversations(t, {
			'no-fetch': [
				{ error: 400, type: 'invalid_request_error', message: 'web_fetch is not enabled' },
				...toasted
			],
			'fetch-again': toasted
		});
		await runTask(t, user, 'no-fetch');
		await runTask(t, user, 'fetch-again', {}, 2);
		t.upstreamCalls();
		await t.sql(`DELETE FROM claude_task_ledger`);
	},
	{ serial: true, profile: { ...CLAUDE_PROFILE, name: 'claude-fetch' } }
);

scenario(
	'ai task run: the task changes under the run',
	async (t) => {
		const user = await claudeUser(t, { autoLog: true, empty: true });
		const next: Turn = [quick('Toast')];
		const held = {
			edited: hold(next),
			dismissed: hold(next),
			deleted: hold(next),
			processor: hold(next),
			done: hold(done('Too late.')),
			lease: hold(next)
		};
		const scripts: Record<string, Turn[]> = { 'mid-edited again': [done('Nothing.')] };
		for (const [name, turn] of Object.entries(held)) scripts[`mid-${name} x`] = [turn.turn];
		conversations(t, scripts);

		let count = 0;
		const during = async (
			name: keyof typeof held,
			meanwhile: (task: string) => Promise<unknown>
		) => {
			const made = await t.req(user, 'POST', '/api/ai-tasks', {
				body: { description: `mid-${name} x`, date: '2026-03-10' },
				status: 201
			});
			await asked(t, name, held[name].arrived);
			await meanwhile(`/api/ai-tasks/${made.ref('task.id')}`);
			held[name].release();
			count++;
			if (name !== 'deleted') await settled(t, user, count);
			await t.until(
				'the call is paid',
				`SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM claude_usage WHERE user_id = $1 AND status = 'reserved')`,
				[user.id]
			);
			await t.req(user, 'GET', '/api/ai-tasks', { note: name });
		};
		await during('edited', (task) =>
			t.req(user, 'PATCH', task, { body: { description: 'mid-edited again' } })
		);
		await settled(t, user, 1);
		await during('dismissed', (task) =>
			t.req(user, 'PATCH', task, { body: { status: 'dismissed' } })
		);
		await during('done', (task) => t.req(user, 'PATCH', task, { body: { status: 'completed' } }));
		await during('processor', () =>
			t.req(user, 'PATCH', '/api/preferences', { body: { aiTaskProcessor: 'device' } })
		);
		await t.req(user, 'PATCH', '/api/preferences', { body: { aiTaskProcessor: 'claude' } });
		await during('deleted', async (task) => {
			await t.req(user, 'DELETE', task, { status: 204 });
			count--;
		});
		t.upstreamCalls();
		await t.sql(`DELETE FROM claude_task_ledger`);
	},
	claude
);

scenario(
	'ai task run: a second attempt finds what the first one logged',
	async (t) => {
		const user = await claudeUser(t, { autoLog: true, empty: true });
		const both: Turn = [
			quick('Toast', { eatenAt: '2026-03-10T08:00:00+01:00' }),
			quick('Jam', { eatenAt: '2026-03-10T09:00:00+01:00' })
		];
		conversations(t, { 'log-again': [both, overloaded, both, done('Toast and jam.')] });
		const made = await t.req(user, 'POST', '/api/ai-tasks', {
			body: { description: 'log-again', date: '2026-03-10' },
			status: 201
		});
		await t.until(
			'the first attempt failed',
			`SELECT 1 FROM claude_task_runs WHERE user_id = $1 AND state = 'retry_wait'`,
			[user.id]
		);
		await t.sql(`DELETE FROM food_entries WHERE user_id = $1 AND quick_name = 'Jam'`, [user.id]);
		await t.req(user, 'PATCH', `/api/ai-tasks/${made.ref('task.id')}`, {
			body: { description: 'log-again, please' },
			replace: [[/"state":"(queued|running|retrying)"/g, '"state":"<in flight>"']]
		});
		await settled(t, user);
		await t.req(user, 'GET', '/api/ai-tasks');
		await t.req(user, 'GET', '/api/entries', { query: { date: '2026-03-10' } });
		t.upstreamCalls();
	},
	claude
);
