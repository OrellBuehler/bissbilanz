import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { goalDoc, planDoc, sessionDoc } from '../../../tests/helpers/training';
import { ADMIN_PROFILE } from '../lib/admin';
import { totp } from '../lib/authenticator';
import { SIDES, type Side } from '../lib/config';
import { scenario, type RequestOptions, type Scenario, type User } from '../lib/scenario';
import { JSON_TYPE, page } from '../lib/signin';

const EARLY = '2026-02-01T08:00:00Z';

const session = (user: User) => `session=${user.session}`;
const pathOf = (user: User) => `/api/admin/users/${user.id}/merge`;

/** An administrator, and the way they merge the second account into the first. */
const administrator = async (t: Scenario) => {
	const boss = await t.user({ empty: true, admin: true });
	const merge = (
		kept: User,
		gone: User,
		prefer: 'this' | 'other' = 'this',
		o: RequestOptions = {}
	) =>
		t.req(boss, 'POST', pathOf(kept), {
			as: 'session',
			body: { otherId: gone.id, prefer },
			...o
		});
	return { boss, merge };
};

/** What the seed leaves out: a row in every other table that names a user. */
const fill = async (t: Scenario, user: User) => {
	const id = (name: string) => t.id(`${name}-${user.id}`);
	const add = (table: string, values: Record<string, unknown>) => {
		const columns = Object.keys(values);
		return t.sql(
			`INSERT INTO ${table} (${columns.join(', ')})
			 SELECT ${columns.join(', ')} FROM json_populate_record(null::${table}, $1::text::json)`,
			[JSON.stringify(values)]
		);
	};
	const own = { user_id: user.id, created_at: EARLY };
	const stamped = { ...own, updated_at: EARLY };
	await add('uploads', { ...own, filename: `${user.id}.webp`, size_bytes: 5 });
	await add('passkeys', {
		...own,
		id: id('passkey'),
		credential_id: id('credential'),
		public_key: 'pk',
		name: 'Phone'
	});
	const task = { user_id: user.id, task_id: id('task'), created_at: EARLY };
	await add('ai_tasks', {
		...stamped,
		id: id('task'),
		description: 'Soup',
		date: '2026-03-01'
	});
	await add('claude_task_runs', { ...task, state: 'succeeded', updated_at: EARLY });
	await add('claude_task_messages', { ...task, id: id('reply'), role: 'user', text: 'Two bowls' });
	await add('claude_task_corrections', {
		...task,
		message_id: id('reply'),
		state: 'succeeded',
		updated_at: EARLY
	});
	await add('claude_access', {
		...stamped,
		id: id('access'),
		enabled: true,
		granted_by: user.id
	});
	await add('claude_usage', {
		...own,
		id: id('usage'),
		feature: 'chat',
		model: 'm',
		status: 'succeeded',
		ai_task_id: id('task')
	});
	await add('admin_audit_log', {
		id: id('audit'),
		actor_user_id: user.id,
		target_user_id: user.id,
		actor_label: 'cli',
		action: 'admin.grant',
		created_at: EARLY
	});
	await add('app_settings', {
		key: `parity-${user.id}`,
		value: true,
		updated_by: user.id,
		updated_at: EARLY
	});
	const chat = { user_id: user.id, conversation_id: id('chat'), created_at: EARLY };
	await add('chat_conversations', {
		...stamped,
		id: id('chat'),
		title: 'Dinner',
		last_message_at: EARLY
	});
	await add('chat_messages', { ...chat, id: id('question'), role: 'user', updated_at: EARLY });
	await add('chat_runs', {
		...chat,
		id: id('run'),
		user_message_id: id('question'),
		status: 'completed',
		updated_at: EARLY
	});
	await add('chat_tool_calls', {
		...chat,
		id: id('call'),
		run_id: id('run'),
		tool_use_id: 'tool',
		tool_name: 'log_food',
		kind: 'write',
		input: {}
	});
	await add('chat_queued_messages', {
		...chat,
		id: id('queued'),
		text: 'And tomorrow?',
		context: {}
	});
	await add('chat_message_log', { ...own, id: id('log') });
	await add('year_recaps', {
		...stamped,
		year: 2026,
		version: 1,
		data: { of: user.id },
		finalized_at: EARLY
	});
	const client = `client-${user.id}`;
	await add('oauth_clients', { ...own, id: id('client'), client_id: client });
	await add('oauth_authorizations', {
		id: id('authorization'),
		user_id: user.id,
		client_id: client,
		approved_at: EARLY
	});
	await add('oauth_authorization_codes', {
		...own,
		code: `code-${user.id}`,
		client_id: client,
		redirect_uri: 'https://x.example',
		code_challenge: 'c',
		code_challenge_method: 'S256',
		expires_at: EARLY
	});
	await add('catalog_datasets', {
		id: id('dataset'),
		key: `set-${user.id}`,
		name: 'Shop',
		source: 'shop'
	});
	await add('catalog_access', {
		user_id: user.id,
		dataset_id: id('dataset'),
		granted_at: EARLY
	});
	await add('idempotency_keys', { ...own, key: 'key-1', method: 'POST', path: '/api/entries' });
	await add('push_subscriptions', {
		...own,
		id: id('push'),
		endpoint: `https://push.example/${user.id}`,
		p256dh: 'p',
		auth: 'a'
	});
	await add('widget_installations', {
		...stamped,
		id: id('widgets'),
		installation_id: id('installation')
	});
	await add('food_enrichment_jobs', { ...stamped, state: 'completed' });
	await add('training_plans', {
		...stamped,
		id: id('plan'),
		name: 'Full body',
		archived: false,
		doc: planDoc()
	});
	await add('training_goals', {
		...stamped,
		id: id('goal'),
		start_date: '2026-03-02',
		main_goal: 'muscle',
		doc: goalDoc()
	});
	await add('training_measurements', {
		...stamped,
		id: id('measurement'),
		kind: 'knee_to_wall',
		date: '2026-03-02',
		value: 9,
		doc: {}
	});
};

/** Who the settings of the server and the shop's list say did something. */
const references = async (t: Scenario, users: User[]) => {
	const { ts, go } = await t.sql(
		`SELECT key, updated_by FROM app_settings WHERE key = ANY($1) ORDER BY key`,
		[users.map(({ id }) => `parity-${id}`)]
	);
	t.same('settings', ts, go);
};

const twoDiaries = (prefer: 'this' | 'other') => async (t: Scenario) => {
	const { merge } = await administrator(t);
	const kept = await t.user();
	const gone = await t.user();
	await fill(t, kept);
	await fill(t, gone);
	// Something only one of them has, and days that fill each other's gaps.
	await t.sql(
		`UPDATE day_properties SET notes = NULL, water_ml = NULL, activity_calories = NULL,
		   activity_calories_source = NULL, is_fasting_day = NOT is_fasting_day
		 WHERE user_id = $1 AND date = '2026-03-02'`,
		[prefer === 'this' ? kept.id : gone.id]
	);
	await t.sql(`UPDATE weight_entries SET entry_date = '2026-02-10', weight_kg = 71 WHERE id = $1`, [
		gone.ids.weightPrev
	]);
	await t.sql(`UPDATE sleep_entries SET quality = 1 WHERE user_id = $1`, [gone.id]);
	await t.sql(
		`INSERT INTO catalog_access (user_id, dataset_id, granted_at) VALUES ($1, $2, '2026-02-02T08:00:00Z')`,
		[gone.id, t.id(`dataset-${kept.id}`)]
	);
	for (const [user, enabled] of [
		[kept, false],
		[gone, true]
	] as const) {
		await t.sql(
			`INSERT INTO reminders (id, user_id, kind, time, weekdays, enabled, created_at, updated_at)
			 VALUES ($1, $2, 'weight', '05:55', '{1,3}', $3, $4, $4)`,
			[t.id(`early-${user.id}`), user.id, enabled, EARLY]
		);
	}
	await t.sql(`UPDATE user_goals SET calorie_goal = 1234 WHERE user_id = $1`, [gone.id]);
	await t.sql(`UPDATE user_preferences SET start_page = 'foods' WHERE user_id = $1`, [gone.id]);
	// The workout one device sent for both, and the module on in the settings that go.
	for (const user of [kept, gone]) {
		await t.sql(
			`INSERT INTO training_sessions (user_id, id, date, started_at, doc, created_at, updated_at)
			 VALUES ($1, $2, '2026-03-03', '2026-03-03T06:00:00Z', $3, $4, $4)`,
			[user.id, t.id('workout'), JSON.stringify(sessionDoc({ notes: user.id })), EARLY]
		);
	}
	await t.sql(
		`UPDATE user_preferences SET training_enabled = (user_id = $1) WHERE user_id = ANY($2)`,
		[(prefer === 'this' ? gone : kept).id, [kept.id, gone.id]]
	);
	await t.sql(`UPDATE custom_meal_types SET name = 'Znacht' WHERE id = $1`, [gone.ids.mealUnicode]);
	await t.sql(`UPDATE reminders SET weekdays = '{6,5,4,3,2,1,0}' WHERE id = $1`, [
		gone.ids.reminderWeight
	]);
	await t.sql(`UPDATE reminders SET time = '10:31' WHERE id = $1`, [gone.ids.reminderMeal]);
	await t.sql(
		`UPDATE food_entries SET date = '2026-04-01', eaten_at = '2026-04-01T10:00:00Z' WHERE id = $1`,
		[gone.ids.entryQuick]
	);

	await merge(kept, gone, prefer);
	await merge(kept, gone, prefer, { status: 404 });
	await references(t, [kept, gone]);

	await t.req(kept, 'GET', '/api/account');
	await t.req(gone, 'GET', '/api/account', { status: 401 });
	await t.req(gone, 'GET', '/api/account', { as: 'session', status: 401 });
	await t.req(kept, 'GET', '/api/foods', { query: { limit: 100 } });
	await t.req(kept, 'GET', '/api/auth/identities', { as: 'session' });
	await t.req(kept, 'GET', '/api/training/sessions');
	await t.req(kept, 'GET', '/api/preferences');
};

for (const prefer of ['this', 'other'] as const) {
	scenario(`two full diaries become one, ${prefer} account's values first`, twoDiaries(prefer), {
		anyOrder: true
	});
}

const food = {
	serving_size: 100,
	serving_unit: 'g',
	calories: 100,
	protein: 10,
	carbs: 10,
	fat: 2,
	fiber: 1,
	kind: 'food',
	is_favorite: false,
	created_at: EARLY,
	updated_at: EARLY
};

const addFood = async (
	t: Scenario,
	user: User,
	name: string,
	values: Record<string, unknown> = {}
) => {
	const row = { ...food, id: t.id(`${name}-${user.id}`), user_id: user.id, name, ...values };
	const columns = Object.keys(row);
	await t.sql(
		`INSERT INTO foods (${columns.join(', ')})
		 SELECT ${columns.join(', ')} FROM json_populate_record(null::foods, $1::text::json)`,
		[JSON.stringify(row)]
	);
	await t.sql(
		`INSERT INTO food_entries (id, user_id, food_id, date, meal_type, servings, created_at, updated_at)
		 VALUES ($1, $2, $3, '2026-05-01', 'Lunch', 2, $4, $4)`,
		[t.id(`entry-${row.id}`), user.id, row.id, EARLY]
	);
	return row.id;
};

for (const prefer of ['this', 'other'] as const) {
	scenario(`foods of both accounts, ${prefer} account's kept`, async (t) => {
		const { merge } = await administrator(t);
		const kept = await t.user();
		const gone = await t.user();

		// The same package in other words and another size: one food, amounts kept.
		const picture = `${t.id('picture')}.webp`;
		for (const side of SIDES) writeFileSync(join(t.uploads[side], picture), 'x');
		const [mine, theirs] = [
			await addFood(t, kept, 'Milch', { barcode: '7610000000100', serving_size: 200 }),
			await addFood(t, gone, 'Vollmilch', {
				barcode: '7610000000100',
				serving_unit: 'ml',
				brand: 'Hof',
				is_favorite: true,
				rating: 4,
				image_url: `/uploads/${picture}`,
				sugar: 5
			})
		];
		await t.sql(
			`INSERT INTO uploads (filename, user_id, size_bytes, created_at) VALUES ($1, $2, 1, $3)`,
			[picture, gone.id, EARLY]
		);
		await t.sql(`UPDATE foods SET image_url = '/uploads/other.webp' WHERE id = $1`, [mine]);
		for (const [user, id] of [
			[kept, mine],
			[gone, theirs]
		] as const) {
			for (const [table, row] of [
				['recipe_ingredients', user.ids.ingredientWater],
				['supplement_ingredients', user.ids.supplementIngredientMg],
				['planned_meals', user.ids.plannedFood]
			]) {
				await t.sql(`UPDATE ${table} SET food_id = $1 WHERE id = $2`, [id, row]);
			}
			await t.sql(
				`INSERT INTO food_labels (id, user_id, food_id, label, source, created_at, updated_at)
				 VALUES ($1, $2, $3, 'milk', 'user', $4, $4), ($5, $2, $3, $6, 'user', $4, $4)`,
				[t.id(`milk-${id}`), user.id, id, EARLY, t.id(`own-${id}`), `own-${user.id[9]}`]
			);
		}
		// The same barcode on a food and on a supplement: two foods, one barcode.
		await addFood(t, kept, 'Riegel', { barcode: '7610000000117' });
		await addFood(t, gone, 'Eisen', { barcode: '7610000000117', kind: 'supplement' });
		// Three alike here and two there: two pairs, one left over.
		for (const n of [1, 2, 3]) await addFood(t, kept, 'Apfel', { id: t.id(`apple-a${n}`) });
		for (const n of [1, 2]) await addFood(t, gone, 'Apfel', { id: t.id(`apple-b${n}`) });
		await t.sql(
			`INSERT INTO food_labels (id, user_id, food_id, label, source, created_at, updated_at)
			 VALUES ($1, $2, $3, 'apple', 'llm', $4, $4)`,
			[t.id('apple-label'), gone.id, t.id('apple-b1'), EARLY]
		);
		// What an assistant used and where a food came from, for one that goes.
		for (const user of [kept, gone]) {
			await t.sql(
				`INSERT INTO ai_tasks (id, user_id, description, date, created_at, updated_at)
				 VALUES ($1, $2, 'Snack', '2026-05-01', $3, $3)`,
				[t.id(`snack-${user.id}`), user.id, EARLY]
			);
			for (const id of user === kept ? [mine, t.id('apple-a1')] : [theirs, t.id('apple-b1')]) {
				await t.sql(
					`INSERT INTO claude_task_foods (task_id, food_id, created_at) VALUES ($1, $2, $3)`,
					[t.id(`snack-${user.id}`), id, EARLY]
				);
				await t.sql(
					`INSERT INTO swiss_food_matches (food_id, swiss_food_id, checked_at) VALUES ($1, 7, $2)`,
					[id, EARLY]
				);
			}
		}
		// Nearly alike is not alike.
		await addFood(t, kept, 'Birne', { sugar: 9 });
		await addFood(t, gone, 'Birne', { sugar: 9.5 });

		await merge(kept, gone, prefer);
		t.same(
			'the picture',
			existsSync(join(t.uploads.ts, picture)),
			existsSync(join(t.uploads.go, picture))
		);
	});
}

scenario('a package of thousands of foods both accounts imported', async (t) => {
	const { merge } = await administrator(t);
	const [kept, gone] = [await t.user({ empty: true }), await t.user({ empty: true })];
	for (const user of [kept, gone]) {
		await t.sql(
			`INSERT INTO foods (id, user_id, name, serving_size, serving_unit, calories, protein, carbs, fat, fiber, created_at, updated_at)
			 SELECT (lpad(to_hex(n), 8, '0') || substr($2, 9))::uuid, $1, 'Food ' || (n % 900), 100, 'g', n % 900, 1, 2, 3, 0, $3, $3
			 FROM generate_series(1, 2100) n`,
			[user.id, t.id(`package-${user.id}`), EARLY]
		);
	}
	await merge(kept, gone, 'this');
	const { ts, go } = await t.sql(
		`SELECT count(*)::int, count(DISTINCT name)::int FROM foods WHERE user_id = $1`,
		[kept.id]
	);
	t.same('foods left', ts, go);
});

scenario('a new account and a full one', async (t) => {
	const { merge } = await administrator(t);
	for (const prefer of ['this', 'other'] as const) {
		const [empty, full] = [await t.user({ empty: true }), await t.user()];
		await fill(t, full);
		await t.sql(
			`UPDATE users SET email = 'full@example.com', avatar_url = 'https://pictures.example/a.png',
			   created_at = '2025-01-01T00:00:00Z' WHERE id = $1`,
			[full.id]
		);
		await t.sql(`UPDATE users SET infomaniak_sub = NULL, locale = 'de' WHERE id = $1`, [empty.id]);
		await merge(empty, full, prefer);
	}
	const [full, empty] = [await t.user(), await t.user({ empty: true })];
	await fill(t, full);
	await t.sql(`UPDATE users SET created_at = NULL WHERE id = ANY($1)`, [[full.id, empty.id]]);
	await t.sql(`UPDATE users SET locale = NULL WHERE id = $1`, [empty.id]);
	await merge(full, empty, 'other');
});

scenario('how the account signs in afterwards', async (t) => {
	const { merge } = await administrator(t);
	const local = async (user: User, identity = true) => {
		await t.sql(
			`INSERT INTO local_credentials (user_id, password_hash, password_changed_at, created_at) VALUES ($1, $2, $3, $3)`,
			[user.id, `hash-${user.id}`, EARLY]
		);
		if (!identity) return;
		await t.sql(
			`INSERT INTO identities (id, user_id, provider, subject, created_at) VALUES ($1, $2, 'local', $3, $4)`,
			[t.id(`name-${user.id}`), user.id, `n${user.id.slice(9, 23)}`, EARLY]
		);
	};
	const factor = async (user: User, confirmed: boolean) => {
		await t.sql(
			`INSERT INTO totp_credentials (user_id, secret, confirmed_at, created_at) VALUES ($1, 'v1.x', $2, $3)`,
			[user.id, confirmed ? EARLY : null, EARLY]
		);
		await t.sql(
			`INSERT INTO recovery_codes (id, user_id, code_hash, created_at) VALUES ($1, $2, $3, $4)`,
			[t.id(`recovery-${user.id}`), user.id, `code-${user.id}`, EARLY]
		);
	};
	const access = (user: User, enabled: boolean) =>
		t.sql(
			`INSERT INTO claude_access (id, user_id, enabled, granted_by, created_at, updated_at) VALUES ($1, $2, $3, $2, $4, $4)`,
			[t.id(`access-${user.id}`), user.id, enabled, EARLY]
		);
	const pair = async () => [await t.user({ empty: true }), await t.user({ empty: true })];

	// Each has a username; the assistant is on for neither, both, or one.
	for (const [mine, theirs] of [
		[false, true],
		[true, false],
		[true, true],
		[false, false]
	]) {
		const [kept, gone] = await pair();
		await local(kept);
		await local(gone);
		await factor(kept, true);
		await access(kept, mine);
		await access(gone, theirs);
		await merge(kept, gone, 'other');
	}
	// Only the other one has a username; here a password was left without one.
	{
		const [kept, gone] = await pair();
		await local(kept, false);
		await local(gone);
		await factor(kept, false);
		await merge(kept, gone, 'this');
	}
	// Only the other one has a second factor turned on: it asks for it here, too.
	for (const started of [true, false]) {
		const [kept, gone] = await pair();
		if (started) await factor(kept, false);
		await factor(gone, true);
		await merge(kept, gone, 'this');
	}
	// Both have one: the one of the account that stays is asked for.
	{
		const [kept, gone] = await pair();
		await factor(kept, true);
		await factor(gone, true);
		await merge(kept, gone, 'other');
	}
	// One that was set up and never turned on goes.
	{
		const [kept, gone] = await pair();
		await local(kept);
		await factor(gone, false);
		await t.sql(
			`INSERT INTO identities (id, user_id, provider, subject, created_at) VALUES ($1, $2, 'apple', $3, $4), ($5, $2, 'google', $6, $7)`,
			[
				t.id('apple'),
				gone.id,
				t.id('apple-subject'),
				'2026-01-01T00:00:00Z',
				t.id('google-2'),
				t.id('google-subject'),
				EARLY
			]
		);
		await merge(kept, gone, 'this');
		await t.req(kept, 'GET', '/api/auth/identities', { as: 'session' });
	}
});

/** Turns on two-factor sign-in the way the settings do. */
const turnOnSecondFactor = async (t: Scenario, user: User) => {
	const setup = await page(t, 'POST', '/api/auth/security/totp', { cookie: session(user) });
	const code = (steps: number) => (side: Side) =>
		JSON.stringify({ code: totp(setup[side].json.secret, steps) });
	const enabled = await page(t, 'POST', '/api/auth/security/totp/enable', {
		cookie: session(user),
		raw: code(-1),
		headers: JSON_TYPE
	});
	return (side: Side) => JSON.stringify({ code: enabled[side].json.recoveryCodes[0] });
};

scenario('who may merge, and what', async (t) => {
	const { boss, merge } = await administrator(t);
	const [kept, gone] = [await t.user({ empty: true }), await t.user()];
	const body = { otherId: gone.id, prefer: 'this' };

	// To everyone who is no administrator on the web, the route does not exist.
	await t.req(null, 'POST', pathOf(kept), { body, status: 404 });
	await t.req(kept, 'POST', pathOf(kept), { body, status: 404 });
	await t.req(kept, 'POST', pathOf(kept), { body, as: 'session', status: 404 });
	await t.req(boss, 'POST', pathOf(kept), { body, status: 404 });
	await t.req(kept, 'POST', pathOf(kept), { body: {}, as: 'session', status: 404 });
	for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) {
		await t.req(boss, method, pathOf(kept), { as: 'session', status: 405 });
	}

	const wrong = { as: 'session', status: 400 } as const;
	await t.req(boss, 'POST', '/api/admin/users/me/merge', { ...wrong, body });
	await t.req(boss, 'POST', '/api/admin/users/me/merge', { ...wrong, body: {} });
	for (const body of [
		{},
		[],
		'this',
		null,
		{ otherId: gone.id },
		{ prefer: 'this' },
		{ otherId: 'me', prefer: 'this' },
		{ otherId: null, prefer: null },
		{ otherId: gone.id, prefer: 'THIS' },
		{ otherId: [gone.id], prefer: 'other' }
	]) {
		await t.req(boss, 'POST', pathOf(kept), { ...wrong, body });
	}
	await t.req(boss, 'POST', pathOf(kept), { ...wrong, raw: 'nothing', headers: JSON_TYPE });
	await merge(kept, kept, 'this', { status: 400 });
	await merge(boss, boss, 'other', { status: 400 });

	// Neither of the two has to exist.
	const nobody = { ...gone, id: t.id('nobody') };
	await merge(kept, nobody, 'this', { status: 404 });
	await merge(nobody, gone, 'this', { status: 404 });
	await merge(nobody, nobody, 'this', { status: 400 });

	await merge(kept, gone, 'this', { body: { ...body, more: 1 } });
	await merge(kept, gone, 'this', { status: 404 });
	await merge(gone, kept, 'this', { status: 404 });
});

scenario("an administrator's account stays", async (t) => {
	const { boss, merge } = await administrator(t);
	const second = await t.user({ empty: true, admin: true });
	const kept = await t.user({ empty: true });
	await merge(kept, second, 'this', { status: 409 });
	await merge(kept, boss, 'other', { status: 409 });
	await merge(second, boss, 'this', { status: 409 });
	// Into the account of the administrator who asks.
	await merge(boss, kept, 'other');
	await t.req(boss, 'GET', '/api/account', { as: 'session' });
	await merge(second, await t.user(), 'other');
});

scenario(
	'the history says who merged what',
	async (t) => {
		const { boss, merge } = await administrator(t);
		await t.sql(`UPDATE users SET email = 'boss@example.com' WHERE id = $1`, [boss.id]);
		const kept = await t.user();
		for (const [providers, prefer] of [
			[['google', 'apple', 'local', 'apple'], 'this'],
			[['infomaniak'], 'other'],
			[[], 'this']
		] as const) {
			const gone = await t.user({ empty: true });
			await fill(t, gone);
			for (const [n, provider] of providers.entries()) {
				await t.sql(
					`INSERT INTO identities (id, user_id, provider, subject, email, created_at) VALUES ($1, $2, $3, $4, 'gone@example.com', $5)`,
					[t.id(`${n}-${gone.id}`), gone.id, provider, t.id(`subject-${n}-${gone.id}`), EARLY]
				);
			}
			await merge(kept, gone, prefer);
			await t.req(boss, 'GET', `/api/admin/users/${gone.id}`, { as: 'session', status: 404 });
		}
		await t.req(boss, 'GET', `/api/admin/users/${kept.id}`, { as: 'session' });
		const { ts, go } = await t.sql(
			`SELECT actor_user_id, actor_label, action, target_user_id, before::text, after::text
			 FROM admin_audit_log WHERE target_user_id = $1 ORDER BY created_at, id`,
			[kept.id]
		);
		t.same('the history', ts, go);
	},
	{ serial: true, profile: ADMIN_PROFILE }
);

scenario('an administrator with an old session is asked for a proof first', async (t) => {
	const { boss, merge } = await administrator(t);
	const [kept, gone] = [await t.user({ empty: true }), await t.user({ empty: true })];
	const recovery = await turnOnSecondFactor(t, boss);
	await t.sql(`UPDATE sessions SET confirmed_at = '2026-01-01T00:00:00Z' WHERE user_id = $1`, [
		boss.id
	]);
	await merge(kept, gone, 'this', { status: 403 });
	// What is wrong with the request itself comes first, who the accounts are after.
	await merge(kept, gone, 'this', { body: { otherId: gone.id }, status: 400 });
	await merge(kept, kept, 'this', { status: 403 });
	await page(t, 'POST', '/api/auth/security/confirm', {
		cookie: session(boss),
		raw: recovery,
		headers: JSON_TYPE
	});
	await merge(kept, gone);
});

scenario('while an assistant works for the other account', async (t) => {
	const { merge } = await administrator(t);
	const [kept, gone] = [await t.user({ empty: true }), await t.user()];
	await fill(t, gone);
	const soon = new Date(t.now() + 10 * 60_000).toISOString();
	const ago = new Date(t.now() - 10 * 60_000).toISOString();
	for (const [table, state, until] of [
		['claude_task_runs', 'state', 'lease_expires_at'],
		['claude_task_corrections', 'state', 'lease_expires_at'],
		['chat_runs', 'status', 'heartbeat_at']
	]) {
		const work = (at: string | null) =>
			t.sql(`UPDATE ${table} SET ${state} = 'running', ${until} = $2 WHERE user_id = $1`, [
				gone.id,
				at
			]);
		await work(soon);
		await merge(kept, gone, 'this', { status: 409 });
		await work(table === 'chat_runs' ? null : ago);
	}
	await t.sql(`UPDATE chat_runs SET heartbeat_at = $2 WHERE user_id = $1`, [gone.id, ago]);
	await merge(kept, gone);
});

scenario('while one of the accounts is saving', async (t) => {
	const { merge } = await administrator(t);
	const [kept, gone] = [await t.user({ empty: true }), await t.user()];
	// Holds a row the merge wants and then asks for one the merge has. Its own patience
	// is long, so the merge is the one the database gives up.
	const holding = SIDES.map(() => Promise.withResolvers<void>());
	const saves = SIDES.map((side, i) =>
		t.db.sql[side].begin(async (tx) => {
			await tx.unsafe(`SET LOCAL deadlock_timeout = '30s'`);
			await tx.unsafe(`SELECT id FROM weight_entries WHERE user_id = '${gone.id}' FOR UPDATE`);
			holding[i].resolve();
			for (;;) {
				const waiting = await tx.unsafe(
					`SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
					 AND wait_event_type = 'Lock' AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`
				);
				if (waiting.length > 0) break;
				await Bun.sleep(5);
			}
			await tx.unsafe(`SELECT id FROM users WHERE id = '${gone.id}' FOR UPDATE`);
		})
	);
	await Promise.all(holding.map(({ promise }) => promise));
	await merge(kept, gone, 'this', { status: 409 });
	await Promise.all(saves);
	await merge(kept, gone);
});
