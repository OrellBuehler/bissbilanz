import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fullSessionDoc, goalDoc, planDoc } from '../../../tests/helpers/training';
import { sameArchives } from '../lib/archive';
import { scenario, type Scenario, type User } from '../lib/scenario';

// The seconds left depend on how long the requests before took.
const secondsLeft: [RegExp, string][] = [[/^(3[56]\d\d|[1-5]\d|60)$/, '<seconds>']];

const awkward = 'Müesli "Spezial"; 🥣,\r\nzweite Zeile';

/** Writes a file into the upload folder of both servers. */
const upload = (t: Scenario, name: string, content: Uint8Array) => {
	for (const dir of Object.values(t.uploads)) {
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, name), content);
	}
};

/** One of everything the seeded diary lacks. */
const fill = async (t: Scenario, user: User) => {
	const names = ['food', 'recipe', 'step', 'task', 'chat', 'queued', 'gone'].map(
		(kind) => `${t.id(kind)}.webp`
	);
	const [food, recipe, step, task, chat, queued, gone] = names;
	for (const name of names.slice(0, -1)) upload(t, name, randomBytes(200 + name.length * 7));
	upload(t, `${t.id('big')}.webp`, randomBytes(400_000));
	const url = (name: string) => `/uploads/${name}`;
	await t.sql(`UPDATE foods SET image_url = $2, name = $3, brand = '=1+1' WHERE id = $1`, [
		user.ids.foodFull,
		url(food),
		awkward
	]);
	await t.sql(`UPDATE foods SET image_url = $2 WHERE id = $1`, [user.ids.foodMin, url(gone)]);
	await t.sql(`UPDATE foods SET image_url = $2 WHERE id = $1`, [
		user.ids.foodUnicode,
		url(`${t.id('big')}.webp`)
	]);
	await t.sql(
		`UPDATE foods SET image_url = 'https://images.openfoodfacts.org/x.jpg' WHERE id = $1`,
		[user.ids.foodMax]
	);
	await t.sql(`UPDATE recipes SET image_url = $2 WHERE id = $1`, [
		user.ids.recipeFull,
		url(recipe)
	]);
	await t.sql(
		`INSERT INTO recipe_steps (id, recipe_id, sort_order, text, image_url) VALUES
		 ($1, $2, 7, $3, $4), ($5, $2, 8, 'b', '/uploads/..'), ($6, $2, 9, 'c', '/uploads/')`,
		[t.id('s1'), user.ids.recipeFull, awkward, url(step), t.id('s2'), t.id('s3')]
	);
	await t.sql(
		`INSERT INTO ai_tasks (id, user_id, description, photo_urls, date, created_at, updated_at)
		 VALUES ($1, $2, 'Lunch', $3, '2026-03-02', '2026-03-02T12:00:00Z', '2026-03-02T12:00:00Z')`,
		[t.id('aitask'), user.id, [url(task), url(food), 'https://example.com/a.jpg']]
	);
	await t.sql(
		`INSERT INTO claude_task_messages (id, task_id, user_id, role, text, outcome, created_at)
		 VALUES ($1, $2, $3, 'assistant', 'done', 'answered', '2026-03-02T12:01:00.123456Z')`,
		[t.id('message'), t.id('aitask'), user.id]
	);
	await t.sql(
		`INSERT INTO chat_conversations (id, user_id, title, created_at, last_message_at)
		 VALUES ($1, $2, 'Chat', '2026-03-02T08:00:00Z', '2026-03-02T09:00:00Z')`,
		[t.id('conversation'), user.id]
	);
	await t.sql(
		`INSERT INTO chat_messages (id, conversation_id, user_id, role, parts, image_urls, created_at)
		 VALUES ($1, $2, $3, 'user', $4, $5, '2026-03-02T08:00:00Z')`,
		[
			t.id('chatmessage'),
			t.id('conversation'),
			user.id,
			'[{"type":"text","text":"hi é","10":1,"2":[],"a":{}}]',
			[url(chat)]
		]
	);
	await t.sql(
		`INSERT INTO chat_queued_messages (id, conversation_id, user_id, text, image_urls, context, created_at, hold_reason)
		 VALUES ($1, $2, $3, 'later', $4, '{}', '2026-03-02T08:05:00Z',
				 'chat_unavailable')`,
		[t.id('queuedmessage'), t.id('conversation'), user.id, [url(queued)]]
	);
	await t.sql(
		`INSERT INTO year_recaps (user_id, year, version, data, share_items, created_at, updated_at)
		 VALUES ($1, 2025, 1, '{"b":1.5,"a":[1e-7,1e21,null],"3":"x"}', '{days}', now(), now())`,
		[user.id]
	);
	await t.sql(
		`INSERT INTO training_sessions (user_id, id, date, started_at, net_kcal, doc, created_at, updated_at)
		 VALUES ($1, $2, '2026-03-03', '2026-03-03T06:00:00Z', NULL, $3, now(), now())`,
		[
			user.id,
			t.id('workout'),
			JSON.stringify({
				...fullSessionDoc(),
				name: awkward,
				notes: awkward,
				'10': 1,
				fromTomorrow: null,
				exported: undefined
			})
		]
	);
	for (const n of [1, 2]) {
		await t.sql(
			`INSERT INTO training_plans (user_id, id, name, archived, doc, created_at, updated_at)
			 VALUES ($1, $2, $3, $4, $5, now(), now())`,
			[user.id, t.id(`plan-${n}`), `Plan ${3 - n}`, n > 1, JSON.stringify(planDoc())]
		);
		await t.sql(
			`INSERT INTO training_goals (user_id, id, start_date, end_date, main_goal, doc, created_at, updated_at)
			 VALUES ($1, $2, $3, $4, 'muscle', $5, now(), now())`,
			[
				user.id,
				t.id(`goal-${n}`),
				`2026-03-${n > 1 ? '02' : '09'}`,
				n > 1 ? '2026-03-08' : null,
				JSON.stringify(goalDoc())
			]
		);
		await t.sql(
			`INSERT INTO training_measurements (user_id, id, kind, date, side, value, doc, created_at, updated_at)
			 VALUES ($1, $2, 'knee_to_wall', $3, $4, 10.1, '{"note":null}', now(), now())`,
			[user.id, t.id(`measurement-${n}`), `2027-01-0${3 - n}`, n > 1 ? 'left' : null]
		);
	}
	await t.sql(
		`UPDATE food_entries SET notes = $2, servings = 0.15, quick_nutrients = '{"sugar":0.1,"salt":2}' WHERE id = $1`,
		[user.ids.entryQuick, awkward]
	);
};

scenario('the account and what it holds', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	const third = await t.user({ scopes: ['mcp:access'] });
	await t.req(user, 'GET', '/api/account');
	await t.req(user, 'GET', '/api/account', { as: 'session' });
	await t.req(empty, 'GET', '/api/account');
	await t.sql(
		`INSERT INTO training_sessions (user_id, id, date, started_at, doc) VALUES ($1, $2, '2024-05-01', now(), '{}')`,
		[empty.id, t.id('workout')]
	);
	await t.req(empty, 'GET', '/api/account');
	await t.sql(
		`INSERT INTO training_measurements (user_id, id, kind, date, value, doc)
		 VALUES ($1, $2, 'knee_to_wall', '2025-05-01', 1, '{}')`,
		[empty.id, t.id('measurement')]
	);
	await t.req(empty, 'GET', '/api/account');
	await t.req(third, 'GET', '/api/account');
	await t.req(third, 'GET', '/api/account/export', { status: 403 });
	await t.req(third, 'DELETE', '/api/account', { status: 403 });
	await t.req(null, 'GET', '/api/account', { status: 401 });
	await t.req(null, 'DELETE', '/api/account', { status: 401 });
	await t.req(null, 'GET', '/api/account/export', { status: 401 });
});

scenario('export of a full diary, images included', async (t) => {
	const user = await t.user();
	await fill(t, user);
	await t.req(user, 'GET', '/api/account/export', { compare: sameArchives(t) });
});

scenario('export of an empty account, five times an hour', async (t) => {
	const user = await t.user({ empty: true });
	for (let i = 0; i < 5; i++) {
		await t.req(user, 'GET', '/api/account/export', { as: 'session', compare: sameArchives(t) });
	}
	await t.req(user, 'GET', '/api/account/export', { status: 429, replace: secondsLeft });
});

scenario('export of a diary of many pages', async (t) => {
	const user = await t.user();
	await t.sql(
		`INSERT INTO foods (id, user_id, name, serving_size, serving_unit, calories, protein, carbs, fat, fiber, created_at, updated_at)
		 SELECT (lpad(to_hex(n), 8, '0') || substr($2, 9))::uuid, $1, 'Food ' || (n % 700), 100, 'g', n * 1.1, 0.1, 0.2, 0.3, 0,
		 '2026-03-01T00:00:00Z', '2026-03-01T00:00:00Z' FROM generate_series(1, 1203) n`,
		[user.id, t.id('foods')]
	);
	await t.sql(
		`INSERT INTO food_entries (id, user_id, food_id, date, meal_type, servings, eaten_at, created_at, updated_at)
		 SELECT (lpad(to_hex(n), 8, '0') || substr($3, 9))::uuid, $1, $2, date '2023-01-01' + n / 4, 'Lunch', 0.35,
		 timestamptz '2023-01-01T12:00:00Z' + n * interval '6 hours', '2026-03-01T00:00:00Z', '2026-03-01T00:00:00Z'
		 FROM generate_series(1, 2600) n`,
		[user.id, user.ids.foodFull, t.id('entries')]
	);
	await t.sql(
		`INSERT INTO training_sessions (user_id, id, date, started_at, doc, created_at, updated_at)
		 SELECT $1, (lpad(to_hex(n), 8, '0') || substr($2, 9))::uuid, date '2023-01-01' + n / 2,
		 timestamptz '2023-01-01T12:00:00Z' + (n / 3) * interval '1 day', $3, '2026-03-01T00:00:00Z', '2026-03-01T00:00:00Z'
		 FROM generate_series(1, 530) n`,
		[user.id, t.id('workouts'), JSON.stringify(fullSessionDoc())]
	);
	await t.req(user, 'GET', '/api/account/export', { compare: sameArchives(t) });
});

scenario('a download that is dropped leaves the server whole', async (t) => {
	const user = await t.user();
	await fill(t, user);
	for (const side of ['ts', 'go'] as const) {
		const abort = new AbortController();
		const response = await fetch(`${t.url(side)}/api/account/export`, {
			headers: { authorization: `Bearer ${user.token}`, 'x-forwarded-for': t.ip },
			signal: abort.signal
		});
		await response.body!.getReader().read();
		abort.abort();
	}
	await t.req(user, 'GET', '/api/account/export', { compare: sameArchives(t) });
});

scenario('deleting the account takes rows and files', async (t) => {
	const user = await t.user();
	const other = await t.user();
	await fill(t, user);
	const mine = `${t.id('food')}.webp`;
	const theirs = `${t.id('theirs')}.webp`;
	upload(t, theirs, randomBytes(10));
	await t.sql(
		`INSERT INTO uploads (filename, user_id) VALUES ($1, $3), ($2, $4), ('../x.webp', $3), ($5, $3)`,
		[mine, theirs, user.id, other.id, `${t.id('never-written')}.webp`]
	);
	await t.req(user, 'DELETE', '/api/account', { as: 'session' });
	await t.req(user, 'GET', '/api/account', { status: 401 });
	const left = (side: 'ts' | 'go') =>
		[mine, theirs].filter((name) => readdirSync(t.uploads[side]).includes(name));
	t.same('files left', left('ts'), left('go'));
	await t.req(other, 'DELETE', '/api/account');
	await t.compareRows();
});

scenario('deleting is limited', async (t) => {
	const user = await t.user({ empty: true });
	const token = `again-${t.salt}`;
	await t.req(user, 'DELETE', '/api/account');
	for (let i = 0; i < 3; i++) {
		await t.sql(
			`INSERT INTO users (id, infomaniak_sub, created_at, updated_at) VALUES ($1, $2, now(), now()) ON CONFLICT DO NOTHING`,
			[user.id, `again-${t.salt}-${i}`]
		);
		await t.addToken(user.id, `${token}-${i}`, ['mcp:access', 'account:manage']);
		await t.req(user, 'DELETE', '/api/account', {
			headers: { authorization: `Bearer ${token}-${i}` },
			status: i < 2 ? 204 : 429,
			replace: secondsLeft
		});
	}
});
