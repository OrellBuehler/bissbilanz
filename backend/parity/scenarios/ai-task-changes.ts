import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	CLAUDE_PROFILE,
	asked,
	claudeUser,
	conversations,
	done,
	hold,
	results,
	runTask,
	settled,
	use,
	type ModelRequest,
	type Turn
} from '../lib/claude';
import { scenario } from '../lib/scenario';

const claude = { serial: true, profile: CLAUDE_PROFILE };
const inFlight: [RegExp, string][] = [
	[/"correctionState":"(queued|running)"/g, '"correctionState":"<in flight>"']
];
const written: [RegExp, string][] = [[/"createdAt":"[^"]+"/g, '"createdAt":"<at>"']];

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
const food = (name: string, values: Record<string, unknown> = {}) => ({
	name,
	brand: null,
	servingSize: 100,
	servingUnit: 'g',
	calories: 50,
	protein: 1,
	carbs: 2,
	fat: 3,
	fiber: 0,
	nutrients: [],
	swissFoodId: 0,
	barcode: null,
	ingredientsText: '',
	...values
});

const state = (request: ModelRequest) => {
	const content = request.messages[0].content.at(-1).text as string;
	return JSON.parse(content.slice(content.lastIndexOf('\n') + 1)) as {
		entries: { entryId: string; name: string; foodId: string | null }[];
	};
};

scenario(
	'ai task replies: the user changes the diary before the reply is saved',
	async (t) => {
		const user = await claudeUser(t, { autoLog: true, empty: true });
		const variants = [
			'moved',
			'removed',
			'fooddeleted',
			'foodused',
			'foodedited',
			'edited',
			'code'
		];
		const scripts: Record<string, Turn[]> = {};
		const held: Record<string, ReturnType<typeof hold>> = {};
		for (const [index, name] of variants.entries()) {
			const code = `40000000001${index}0`;
			held[name] = hold([use('reply_to_user', { message: `Saved ${name}.` })]);
			scripts[`rr-${name}.`] = [
				(request) => {
					const [made, quick] = ['Food', 'Quick'].map((kind) =>
						state(request).entries.find((e) => e.name === `${kind} ${name}`)!
					);
					const change =
						name === 'removed' || name === 'edited'
							? [
									use('delete_entry', { entryId: quick.entryId }),
									use('update_entry', { entryId: made.entryId, servings: 4 })
								]
							: [
									use('update_entry', { entryId: made.entryId, servings: 4 }),
									use('update_food', { foodId: made.foodId, calories: 70 })
								];
					return name === 'code'
						? [use('create_food', food('Coded', { barcode: code })), use('get_task_entries', {})]
						: change;
				},
				...(name === 'code'
					? [
							(request: ModelRequest) => [
								use('log_food', {
									...log({ foodId: results(request)[0].foodId }),
									quantityDescription: undefined
								})
							]
						]
					: []),
				held[name].turn,
				[use('reply_to_user', { message: `Told about ${name}.` })]
			];
			scripts[`task-${name}.`] = [
				[use('create_food', food(`Food ${name}`))],
				(request) => [
					use(
						'log_food',
						log({ foodId: results(request)[0].foodId, eatenAt: '2026-03-10T08:00:00Z' })
					),
					use(
						'log_food',
						log({ quickName: `Quick ${name}`, quickCalories: 10, eatenAt: '2026-03-10T09:00:00Z' })
					)
				],
				done()
			];
		}
		conversations(t, scripts);

		const meanwhile: Record<string, () => Promise<unknown>> = {
			moved: () =>
				t.sql(
					`UPDATE food_entries SET date = '2026-03-11', updated_at = now()
					 WHERE user_id = $1 AND food_id IN (SELECT id FROM foods WHERE name = 'Food moved')`,
					[user.id]
				),
			removed: () =>
				t.sql(`DELETE FROM food_entries WHERE user_id = $1 AND quick_name = 'Quick removed'`, [
					user.id
				]),
			fooddeleted: async () => {
				await t.sql(
					`UPDATE food_entries SET food_id = NULL, quick_name = 'Gone', quick_calories = 1
					 WHERE food_id IN (SELECT id FROM foods WHERE user_id = $1 AND name = 'Food fooddeleted')`,
					[user.id]
				);
				await t.sql(`DELETE FROM foods WHERE user_id = $1 AND name = 'Food fooddeleted'`, [
					user.id
				]);
			},
			foodused: () =>
				t.sql(
					`INSERT INTO food_entries (id, user_id, food_id, date, meal_type, servings, eaten_at)
					 SELECT $2, user_id, id, '2026-03-12', 'Lunch', 1, '2026-03-12T11:00:00Z'
					 FROM foods WHERE user_id = $1 AND name = 'Food foodused'`,
					[user.id, t.id('elsewhere')]
				),
			foodedited: () =>
				t.sql(
					`UPDATE foods SET calories = 99, updated_at = now() + interval '1 minute'
					 WHERE user_id = $1 AND name = 'Food foodedited'`,
					[user.id]
				),
			edited: () =>
				t.sql(
					`UPDATE food_entries SET servings = 7, updated_at = now() + interval '1 minute'
					 WHERE user_id = $1 AND quick_name = 'Quick edited'`,
					[user.id]
				),
			code: () =>
				t.sql(
					`INSERT INTO foods (id, user_id, name, serving_size, serving_unit, calories, protein, carbs, fat, fiber, barcode)
					 VALUES ($2, $1, 'Meanwhile', 100, 'g', 1, 1, 1, 1, 1, '4000000000160')`,
					[user.id, t.id('meanwhile')]
				)
		};

		let runs = 0;
		for (const name of variants) {
			const made = await runTask(t, user, `task-${name}.`, {}, ++runs);
			const task = `/api/ai-tasks/${made.ref('task.id')}`;
			await t.req(user, 'POST', `${task}/replies`, {
				body: { text: `rr-${name}.` },
				status: 201,
				replace: inFlight
			});
			await asked(t, name, held[name].arrived);
			await meanwhile[name]!();
			held[name].release();
			await settled(t, user, runs);
			await t.req(user, 'GET', '/api/ai-tasks', { note: name, replace: written });
		}
		await t.req(user, 'GET', '/api/entries', { query: { date: '2026-03-10' } });
		t.upstreamCalls();
		await t.sql(`DELETE FROM claude_task_ledger`);
	},
	claude
);

scenario(
	'ai task proposals: a changed processor, a known barcode, nothing left',
	async (t) => {
		t.mock('world.openfoodfacts.org', () => ({ status: 503 }));
		const user = await claudeUser(t, { empty: true });
		const other = await t.user({ empty: true });
		const code = '4000000000277';
		conversations(t, {
			'prop-code.': [
				[use('create_food', food('Proposed', { barcode: code }))],
				(request) => [
					use('log_food', log({ foodId: results(request)[0].foodId })),
					use('log_food', log({ foodId: results(request)[0].foodId, mealType: 'Dinner' }))
				],
				done()
			],
			'prop-switched.': [[use('log_food', log({ quickName: 'S', quickCalories: 1 }))], done()],
			'prop-off.': [
				[use('create_food', food('Offline', { barcode: '4000000000284' }))],
				(request) => [use('log_food', log({ foodId: results(request)[0].foodId }))],
				done()
			],
			'prop-stale.': [
				[use('create_food', food('Temp'))],
				(request) => [use('log_food', log({ foodId: results(request)[0].foodId }))],
				done(),
				[use('log_food', log({ quickName: 'Again', quickCalories: 2 }))],
				done()
			]
		});
		const propose = async (name: string, runs: number) => {
			const made = await runTask(t, user, name, {}, runs);
			return `/api/ai-tasks/${made.ref('task.id')}/proposal/accept`;
		};
		const coded = await propose('prop-code.', 1);
		await t.req(other, 'POST', coded, { status: 404 });
		await t.sql(
			`INSERT INTO foods (id, user_id, name, serving_size, serving_unit, calories, protein, carbs, fat, fiber, barcode)
			 VALUES ($2, $1, 'Known', 100, 'g', 1, 1, 1, 1, 1, $3)`,
			[user.id, t.id('known'), code]
		);
		await t.req(user, 'POST', coded);
		await t.req(user, 'GET', '/api/entries', { query: { date: '2026-03-10' } });

		const off = await propose('prop-off.', 2);
		await t.req(user, 'POST', off);

		const switched = await propose('prop-switched.', 3);
		await t.sql(`UPDATE user_preferences SET ai_task_processor = 'device' WHERE user_id = $1`, [
			user.id
		]);
		await t.req(user, 'POST', switched, { status: 409 });
		await t.req(user, 'POST', switched, { status: 409 });
		await t.sql(`UPDATE user_preferences SET ai_task_processor = 'claude' WHERE user_id = $1`, [
			user.id
		]);

		const stale = await propose('prop-stale.', 4);
		await t.sql(
			`UPDATE claude_task_runs SET proposal = jsonb_set(proposal, '{items,0,entry,foodId}', to_jsonb($2::text)),
			 failures = 0 WHERE user_id = $1 AND state = 'proposed'
			 AND task_id IN (SELECT id FROM ai_tasks WHERE description = 'prop-stale.')`,
			[user.id, t.id('nofood')]
		);
		await t.sql(
			`UPDATE claude_task_runs SET proposal = proposal #- '{items,0,food}'
			 WHERE user_id = $1 AND state = 'proposed'
			 AND task_id IN (SELECT id FROM ai_tasks WHERE description = 'prop-stale.')`,
			[user.id]
		);
		await t.req(user, 'POST', stale, { status: 409 });
		await settled(t, user, 4);
		await t.req(user, 'GET', '/api/ai-tasks');
		t.upstreamCalls();
		await t.sql(`DELETE FROM claude_task_ledger`);
	},
	claude
);

scenario(
	'ai task run: access, budget and processor change under the run',
	async (t) => {
		const user = await claudeUser(t, { autoLog: true, empty: true });
		const boss = await t.user({ empty: true, admin: true });
		const quick = (name: string): Turn => [
			use('log_food', log({ quickName: name, quickCalories: 100 }))
		];
		const names = ['off-before', 'off-after', 'kill-after', 'proc-after', 'budget-after'];
		const held = Object.fromEntries(names.map((name) => [name, hold(quick(`${name} 2`))]));
		conversations(
			t,
			Object.fromEntries(
				names.map((name) => [
					`gate-${name}.`,
					name.endsWith('after') ? [quick(name), held[name]!.turn] : [held[name]!.turn]
				])
			)
		);
		const access = (enabled: boolean) =>
			t.req(boss, 'PATCH', `/api/admin/users/${user.id}/claude-access`, {
				as: 'session',
				body: { enabled }
			});
		const meanwhile: Record<string, () => Promise<unknown>> = {
			'off-before': () => access(false),
			'off-after': () => access(false),
			'kill-after': () =>
				t.req(boss, 'PATCH', '/api/admin/claude', { as: 'session', body: { enabled: false } }),
			'proc-after': () =>
				t.req(user, 'PATCH', '/api/preferences', { body: { aiTaskProcessor: 'device' } }),
			'budget-after': () =>
				t.sql(`UPDATE claude_access SET monthly_budget_usd = 0.000001 WHERE user_id = $1`, [
					user.id
				])
		};
		let runs = 0;
		for (const name of names) {
			await t.req(user, 'POST', '/api/ai-tasks', {
				body: { description: `gate-${name}.`, date: '2026-03-10' },
				status: 201
			});
			await asked(t, name, held[name]!.arrived);
			await meanwhile[name]!();
			if (name.startsWith('proc') || name.startsWith('budget')) held[name]!.release();
			await settled(t, user, ++runs);
			held[name]!.release();
			await t.until(
				'the call is paid',
				`SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM claude_usage WHERE user_id = $1 AND status = 'reserved')`,
				[user.id]
			);
			await t.req(user, 'GET', '/api/ai-tasks', { note: name, replace: written });
			await access(true);
			await t.sql(`UPDATE app_settings SET value = 'true' WHERE key = 'claude_enabled'`);
			await t.sql(`UPDATE user_preferences SET ai_task_processor = 'claude' WHERE user_id = $1`, [
				user.id
			]);
			await t.sql(`UPDATE claude_access SET monthly_budget_usd = NULL WHERE user_id = $1`, [
				user.id
			]);
		}
		t.upstreamCalls();
		await t.sql(`DELETE FROM claude_task_ledger`);
	},
	claude
);

scenario(
	'ai task run: photos that cannot be sent',
	async (t) => {
		const user = await claudeUser(t, { autoLog: true, empty: true });
		const other = await t.user({ empty: true });
		const names = ['mine', 'theirs', 'unowned', 'huge', 'lost'];
		const files = Object.fromEntries(names.map((name) => [name, `${t.id(`photo-${name}`)}.webp`]));
		for (const side of ['ts', 'go'] as const) {
			for (const name of names.filter((n) => n !== 'lost')) {
				writeFileSync(
					join(t.uploads[side], files[name]!),
					Buffer.alloc(name === 'huge' ? 4 * 1024 * 1024 + 1 : 16, 7)
				);
			}
		}
		for (const name of names.filter((n) => n !== 'unowned')) {
			await t.sql(`INSERT INTO uploads (filename, user_id) VALUES ($1, $2)`, [
				files[name],
				name === 'theirs' ? other.id : user.id
			]);
		}
		conversations(t, { 'see-photos.': [done('Nothing to eat.')], 'see-none.': [done('Nothing.')] });
		await t.sql(
			`INSERT INTO ai_tasks (id, user_id, description, photo_urls, date)
			 VALUES ($1, $2, 'see-photos.', $3, '2026-03-10'), ($4, $2, 'see-none.', $5, '2026-03-10')`,
			[
				t.id('seen'),
				user.id,
				names.map((name) => `/uploads/${files[name]}`),
				t.id('unseen'),
				[`/uploads/${files.theirs}`, `/uploads/${files.lost}`, 'https://a/x.webp']
			]
		);
		let runs = 0;
		for (const id of ['seen', 'unseen']) {
			await t.req(user, 'PATCH', `/api/ai-tasks/${t.id(id)}`, {
				body: { status: 'pending' },
				replace: [[/"state":"(queued|running)"/g, '"state":"<in flight>"']]
			});
			await settled(t, user, ++runs);
		}
		t.upstreamCalls();
	},
	claude
);

scenario(
	'ai task run: a long tool result is cut between UTF-16 units',
	async (t) => {
		const user = await claudeUser(t, { autoLog: true, empty: true });
		// One name is one unit longer than the other, so one of the two cuts falls
		// inside a surrogate pair.
		for (const name of ['even ', 'odds x']) {
			await t.sql(
				`INSERT INTO foods (id, user_id, name, serving_size, serving_unit, calories, protein, carbs, fat, fiber)
				 VALUES ($1, $2, $3, 100, 'g', 1, 1, 1, 1, 1)`,
				[t.id(name), user.id, name + '🥣'.repeat(5000)]
			);
		}
		const search = (query: string) => use('search_foods', { query, limit: 5 });
		conversations(t, { 'cut-long.': [[search('even'), search('odds')], done('Cut.')] });
		await runTask(t, user, 'cut-long.');
		t.upstreamCalls();
	},
	claude
);
