import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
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
	use,
	type ModelRequest,
	type Turn
} from '../lib/claude';
import { scenario, type Scenario, type User } from '../lib/scenario';

const claude = { serial: true, profile: CLAUDE_PROFILE };
/** The worker may have taken the correction up before the answer is read. */
const inFlight: [RegExp, string][] = [
	[/"correctionState":"(queued|running)"/g, '"correctionState":"<in flight>"']
];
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
	await t.req(user, 'POST', `${task}/replies`, {
		body: { text: value },
		status: 201,
		replace: inFlight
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

/** Waits until the server dropped the held call, so releasing it changes nothing. */
const stopped = (t: Scenario, user: User) =>
	t.until(
		'the correction is aborted',
		`SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM claude_task_corrections WHERE user_id = $1 AND state = 'running')`,
		[user.id]
	);

const written: [RegExp, string][] = [[/"createdAt":"[^"]+"/g, '"createdAt":"<at>"']];

const failing = {
	serial: true,
	profile: {
		name: 'claude-replies',
		env: { ...CLAUDE_PROFILE.env, OPENROUTER_API_KEY: 'sk-or-parity' }
	}
};

const toast = (name = 'Toast'): Turn[] => [
	[use('log_food', log({ quickName: name, quickCalories: 100, eatenAt: at(1) }))],
	done('Logged toast.')
];

const change = (values: Record<string, unknown>): Turn => {
	return (request) => [
		use('update_entry', { entryId: state(request).entries[0].entryId, ...values })
	];
};

scenario(
	'ai task replies: failures, conflicts and limits',
	async (t) => {
		const user = await claudeUser(t, { autoLog: true, empty: true });
		const boss = await t.user({ empty: true, admin: true });
		const held = {
			status: hold([use('get_task_entries', {})]),
			conflict: hold(answer('Made it two.')),
			gone: hold(answer('Made it three.')),
			lease: hold(answer('Too late.')),
			access: hold(answer('Too late.')),
			switched: hold(answer('Too late.'))
		};
		const cut = { stop: 'max_tokens', content: [text('Well')] };
		conversations(t, {
			'reply-lease': [held.lease.turn],
			'reply-busy': [{ error: 529, type: 'overloaded_error', message: 'Overloaded' }],
			'reply-switched': [held.switched.turn],
			'reply-access': [held.access.turn],
			'reply-gone': [change({ servings: 3 }), held.gone.turn],
			'reply-conflict': [change({ servings: 2 }), held.conflict.turn],
			'reply-status': [held.status.turn],
			'reply-bad': [{ error: 400, type: 'invalid_request_error', message: 'No thanks' }],
			'reply-silent': [[text('Sure.')], [text('Sure.')], [text('Sure.')]],
			'reply-long': [cut, cut, cut, cut],
			'reply-refusal': [{ stop: 'refusal', content: [] }],
			'second-toast': toast('Second toast'),
			'first-toast': toast()
		});

		const made = await runTask(t, user, 'first-toast');
		const task = `/api/ai-tasks/${made.ref('task.id')}`;
		const forget = () =>
			t.sql(`DELETE FROM claude_task_messages WHERE user_id = $1 AND outcome = 'failed'`, [
				user.id
			]);
		for (const value of ['reply-refusal', 'reply-long', 'reply-silent']) {
			await reply(t, user, task, value);
		}
		await t.req(user, 'POST', `${task}/replies`, {
			body: { text: 'too often' },
			status: 429,
			replace: [[/^8(6400|6399|6398)$/g, 'a day']]
		});
		await forget();
		await reply(t, user, task, 'reply-bad');

		const during = async (
			value: keyof typeof held,
			meanwhile: () => Promise<unknown>,
			url = task
		) => {
			await t.req(user, 'POST', `${url}/replies`, {
				body: { text: `reply-${value}` },
				status: 201,
				replace: inFlight
			});
			await asked(t, value, held[value].arrived);
			await meanwhile();
			held[value].release();
			await settled(t, user);
			await t.req(user, 'GET', '/api/ai-tasks', { note: value, replace: written });
		};
		await during('status', () =>
			t.sql(`UPDATE ai_tasks SET status = 'dismissed' WHERE user_id = $1`, [user.id])
		);
		await t.req(user, 'POST', `${task}/replies`, { body: { text: 'dismissed' }, status: 409 });
		await t.sql(`UPDATE ai_tasks SET status = 'completed' WHERE user_id = $1`, [user.id]);
		await forget();
		await during('conflict', () =>
			t.sql(`UPDATE food_entries SET servings = 9, updated_at = now() WHERE user_id = $1`, [
				user.id
			])
		);
		await during('gone', () => t.sql(`DELETE FROM food_entries WHERE user_id = $1`, [user.id]));
		await t.req(user, 'POST', `${task}/replies`, { body: { text: '' }, status: 400 });
		await t.req(user, 'POST', `/api/ai-tasks/${MISSING}/replies`, {
			body: { text: 'x' },
			status: 404
		});

		const second = await runTask(t, user, 'second-toast', {}, 2);
		const other = `/api/ai-tasks/${second.ref('task.id')}`;
		await during(
			'access',
			async () => {
				await t.req(boss, 'PATCH', `/api/admin/users/${user.id}/claude-access`, {
					as: 'session',
					body: { enabled: false }
				});
				await stopped(t, user);
			},
			other
		);
		await t.req(user, 'POST', `${other}/replies`, { body: { text: 'no access' }, status: 403 });
		await t.sql(`UPDATE claude_access SET enabled = true, monthly_budget_usd = 0.01`);
		await t.req(user, 'POST', `${other}/replies`, { body: { text: 'no budget' }, status: 403 });
		await t.sql(`UPDATE claude_access SET monthly_budget_usd = NULL`);
		await during(
			'switched',
			async () => {
				await t.req(boss, 'PATCH', '/api/admin/claude', {
					as: 'session',
					body: { enabled: false }
				});
				await stopped(t, user);
			},
			other
		);
		await t.sql(`UPDATE app_settings SET value = 'true' WHERE key = 'claude_enabled'`);

		// A reply that was not taken is decided again under the same key; a taken one is replayed.
		const keyed = { headers: { 'idempotency-key': t.id('keyed') } };
		await t.req(user, 'POST', `${other}/replies`, {
			...keyed,
			body: { text: 'reply-busy' },
			status: 201,
			replace: inFlight
		});
		await t.until(
			'the retry is scheduled',
			`SELECT 1 FROM claude_task_corrections WHERE user_id = $1 AND state = 'retry_wait'`,
			[user.id]
		);
		await t.req(user, 'POST', `${other}/replies`, {
			...keyed,
			body: { text: 'reply-busy' },
			status: 201,
			replace: inFlight
		});
		const waiting = { headers: { 'idempotency-key': t.id('waiting') }, status: 409 };
		await t.req(user, 'POST', `${other}/replies`, { ...waiting, body: { text: 'not yet' } });
		await t.req(user, 'GET', '/api/ai-tasks', { note: 'waiting to retry', replace: written });

		await t.sql(`DELETE FROM claude_task_corrections WHERE user_id = $1`, [user.id]);
		await t.req(user, 'POST', `${other}/replies`, {
			body: { text: 'reply-lease' },
			status: 201,
			replace: inFlight
		});
		await asked(t, 'lease', held.lease.arrived);
		await t.sql(`UPDATE claude_task_corrections SET lease_owner = 'elsewhere' WHERE user_id = $1`, [
			user.id
		]);
		held.lease.release();
		await t.until(
			'the call is paid',
			`SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM claude_usage WHERE user_id = $1 AND status = 'reserved')`,
			[user.id]
		);
		await t.req(user, 'GET', '/api/ai-tasks', { note: 'taken over', replace: written });
		await t.sql(`DELETE FROM claude_task_corrections WHERE user_id = $1`, [user.id]);

		await t.sql(
			`INSERT INTO claude_task_messages (task_id, user_id, role, text, created_at)
			 SELECT task_id, user_id, 'user', 'filler', $2
			 FROM claude_task_messages, generate_series(1, 20)
			 WHERE user_id = $1 AND text = 'reply-lease'`,
			[user.id, new Date(Date.now() - 3_600_000).toISOString()]
		);
		await t.req(user, 'POST', `${other}/replies`, {
			body: { text: 'too many' },
			status: 429,
			replace: [[/^8[23]\d{3}$/g, 'most of a day']]
		});
		t.upstreamCalls();
		// The stored answers carry how far the worker had come.
		await t.sql(`DELETE FROM idempotency_keys`);
		await t.sql(`DELETE FROM claude_task_ledger`);
	},
	failing
);

scenario(
	'ai task replies: a model that cannot read photos',
	async (t) => {
		const user = await claudeUser(t, { autoLog: true, empty: true, locale: 'de' });
		conversations(t, { 'photo-toast': toast('photo-toast'), 'reply-photo': [] });
		const made = await runTask(t, user, 'photo-toast');
		const task = `/api/ai-tasks/${made.ref('task.id')}`;
		await t.sql(`DELETE FROM ai_models`);
		await t.sql(
			`INSERT INTO ai_models (id, provider, provider_model, label, input_usd_per_mtok, output_usd_per_mtok,
				cache_read_usd_per_mtok, cache_write_usd_per_mtok, context_length, supports_tools, supports_images, enabled)
			 VALUES ('openrouter:plain/text', 'openrouter', 'plain/text', 'Text only', 1, 2, 0.1, 1.25, 200000, true, false, true)`
		);
		await t.sql(`UPDATE claude_access SET model = 'openrouter:plain/text' WHERE user_id = $1`, [
			user.id
		]);
		await t.sql(
			`UPDATE ai_tasks SET photo_urls = ARRAY['/uploads/' || $2 || '.webp'] WHERE user_id = $1`,
			[user.id, t.id('photo')]
		);
		const photo = await sharp({
			create: { width: 8, height: 8, channels: 3, background: '#888' }
		})
			.webp()
			.toBuffer();
		for (const side of ['ts', 'go'] as const) {
			writeFileSync(join(t.uploads[side], `${t.id('photo')}.webp`), photo);
		}
		await t.sql(`INSERT INTO uploads (filename, user_id) VALUES ($1 || '.webp', $2)`, [
			t.id('photo'),
			user.id
		]);
		await reply(t, user, task, 'reply-photo: and this?');

		const fresh = await t.req(user, 'POST', '/api/ai-tasks', {
			body: { photoUrls: [`/uploads/${t.id('photo')}.webp`], date: '2026-03-10' },
			status: 201
		});
		await settled(t, user, 2);
		await t.req(user, 'GET', '/api/ai-tasks', { note: fresh.ref('task.id'), replace: written });
		t.upstreamCalls();
		await t.sql(`DELETE FROM claude_task_ledger`);
		await t.sql(`DELETE FROM ai_models`);
	},
	failing
);
