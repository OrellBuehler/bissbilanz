import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { claudeUser, asked, results, text, thinking, use, type Turn } from '../lib/claude';
import { addModel, admin, withCleanGlobals } from '../lib/admin';
import { broken, chat, chats, conversation, dropped, held, idle } from '../lib/chat';
import { scenario, type Scenario, type User } from '../lib/scenario';

const MISSING = '123e4567-e89b-42d3-a456-426614174000';

scenario(
	'a message, a tool call and a confirmation',
	async (t) => {
		const user = await claudeUser(t);
		chats(t, {
			hello: [
				[thinking(), text('Let me look. 🥗'), use('list_entries', { date: '2026-03-02' })],
				[text('You ate these.')],
				[use('delete_entry', { entryId: user.ids.entryFood })],
				[text('Deleted.')]
			]
		});
		const c = await conversation(t, user);
		await c.send('one', 'hello, what did I eat?', {
			context: { date: '2026-03-02', timezone: 'America/New_York', locale: 'de-CH' }
		});
		await idle(t, user);
		await c.send('one', 'hello, what did I eat?', { context: { date: '2026-03-02' } });
		await c.send('one', 'something else entirely', {}, 202, true);
		await c.detail('after the first run');
		await c.events('after the first run');
		await c.events('paged', { after: 2, limit: 3 });
		await c.events('past the end', { after: 500 });
		await t.req(user, 'GET', `${c.path}/events`, {
			headers: { 'last-event-id': '4' },
			query: { after: 1 }
		});
		await t.req(user, 'GET', `${c.path}/events`, { headers: { 'last-event-id': 'nine' } });
		await c.send('two', 'delete the first one');
		await idle(t, user, 2);
		const paused = await c.detail('waiting');
		const action = `/api/chat/actions/${paused.ref('pendingActions.0.id')}`;
		await t.req(user, 'POST', action, { body: { decision: 'approve' } });
		await idle(t, user, 2);
		await t.req(user, 'POST', action, { body: { decision: 'approve' }, status: 409 });
		await c.detail('done');
		await c.events('done');
		await t.req(user, 'GET', '/api/chat/conversations');
	},
	chat
);

scenario(
	'conversations are made, listed, renamed and removed',
	async (t) => {
		const user = await claudeUser(t, { locale: 'de' });
		const other = await claudeUser(t);
		const limited = await t.user({ scopes: ['mcp:access'] });
		const base = '/api/chat/conversations';
		const id = t.id('one');
		await t.req(user, 'POST', base, { body: { id, title: '  Frühstück 🥐 ' }, status: 201 });
		await t.req(user, 'POST', base, { body: { id, title: 'again' }, status: 200 });
		await t.req(other, 'POST', base, { body: { id }, status: 409 });
		const made = await t.req(user, 'POST', base, { raw: '  ', status: 201 });
		await t.req(user, 'POST', base, { raw: '{', status: 400 });
		await t.req(user, 'POST', base, { body: { title: null }, status: 201 });
		for (const body of [{ id: 'no' }, { title: ' ' }, { title: 'x'.repeat(121) }, []]) {
			await t.req(user, 'POST', base, { body, status: 400 });
		}
		await t.sql(`UPDATE chat_conversations SET last_message_at = created_at WHERE user_id = $1`, [
			user.id
		]);
		await t.req(user, 'GET', base);
		await t.req(user, 'GET', base, { query: { limit: 1, offset: 1 } });
		await t.req(user, 'GET', base, { query: { limit: 0 }, status: 400 });
		await t.req(user, 'PATCH', `${base}/${id}`, { body: { title: 'Neu' } });
		await t.req(user, 'PATCH', `${base}/${id}`, { body: { title: null } });
		await t.req(user, 'PATCH', `${base}/${id}`, { body: {}, status: 400 });
		await t.req(user, 'PATCH', `${base}/${id}`, { raw: '{', status: 400 });
		await t.req(user, 'GET', `${base}/${id}`);

		const message = { id: t.id('message'), text: 'hi' };
		for (const [method, path, body] of [
			['GET', `${base}/${id}`],
			['PATCH', `${base}/${id}`, { title: 'mine' }],
			['DELETE', `${base}/${id}`],
			['GET', `${base}/${id}/events`],
			['POST', `${base}/${id}/messages`, message],
			['POST', `${base}/${id}/queue`, message],
			['DELETE', `${base}/${id}/queue/${MISSING}`],
			['POST', `/api/chat/runs/${MISSING}/cancel`],
			['POST', `/api/chat/actions/${MISSING}`, { decision: 'approve' }]
		] as const) {
			await t.req(other, method, path, { body, status: 404 });
			await t.req(limited, method, path, { body, status: 403 });
			await t.req(null, method, path, { body, status: 401 });
		}
		for (const [method, path] of [
			['GET', `${base}/nope`],
			['DELETE', `${base}/${id}/queue/nope`],
			['POST', `/api/chat/runs/nope/cancel`],
			['POST', `/api/chat/actions/nope`]
		] as const) {
			await t.req(user, method, path, { status: 400 });
		}
		for (const body of [
			{},
			{ id: MISSING, text: ' ' },
			{ id: MISSING, text: 'x', imageFilenames: ['../x.webp'] },
			{ id: MISSING, text: 'x', context: { date: 'today' } },
			{ id: MISSING, text: 'x'.repeat(4001) }
		]) {
			await t.req(user, 'POST', `${base}/${id}/messages`, { body, status: 400 });
		}
		await t.req(user, 'POST', `${base}/${id}/messages`, { raw: 'no', status: 400 });
		await t.req(user, 'POST', `/api/chat/actions/${MISSING}`, {
			body: { decision: 'maybe' },
			status: 400
		});
		await t.req(user, 'GET', `${base}/${id}/events`, { query: { limit: 501 }, status: 400 });
		await t.req(user, 'DELETE', `${base}/${made.ref('conversation.id')}`, { status: 204 });
		await t.req(user, 'DELETE', `${base}/${id}`, { status: 204 });
		await t.req(user, 'GET', base);
	},
	{ ...chat, refusals: true }
);

scenario(
	'the transcript is replayed unchanged and titles are cut',
	async (t) => {
		const user = await claudeUser(t, { locale: 'de' });
		chats(t, {
			long: [[thinking(), text('a🥕 Erste')], [text('Zweite')]]
		});
		const c = await conversation(t, user);
		await c.send(
			'one',
			`long  words\n\nand   an emoji right at the cut of the title 123456789012🥐 tail`
		);
		await idle(t, user);
		await c.send('two', 'und weiter', { context: { locale: 'fr-CH', timezone: 'Not/AZone' } });
		await idle(t, user, 2);
		await c.detail();
		await c.events();
		await t.req(user, 'GET', '/api/chat/conversations');
	},
	chat
);

scenario(
	'tools read and write, and what they cannot do goes back to the model',
	async (t) => {
		const user = await claudeUser(t);
		// A day's status adds its entries up, and lists its meals, in whatever order the rows come:
		// one meal of two entries reads the same either way.
		await t.sql(
			`DELETE FROM food_entries WHERE user_id = $1 AND date = '2026-03-02' AND id <> $2`,
			[user.id, user.ids.entryFood]
		);
		const seen: unknown[] = [];
		const after: Turn = (request) => {
			seen.push(results(request));
			return [text('ok')];
		};
		chats(t, {
			tools: [
				[
					use('log_food', {
						foodId: user.ids.foodFull,
						mealType: 'Breakfast',
						servings: 2,
						date: '2026-03-02'
					}),
					use('update_entry', { entryId: user.ids.entryFood, servings: 3 }),
					use('get_daily_status', { date: '2026-03-02' })
				],
				[
					use('complete_ai_task', { taskId: MISSING }),
					use('no_such_tool', { a: 1 }),
					use('log_food', { servings: 'many' }),
					use('update_entry', { entryId: MISSING, servings: 1 }),
					use('get_food', { foodId: 'nope' })
				],
				[use('list_recipes', {}), use('log_weight', { weightKg: 71.5 })],
				after
			]
		});
		const c = await conversation(t, user);
		await c.send('one', 'tools please', { context: { date: '2026-03-02' } });
		await idle(t, user);
		await c.detail();
		await c.events();
	},
	chat
);

const searched = {
	type: 'server_tool_use',
	id: 'srvtoolu_1',
	name: 'web_search',
	input: { query: 'skyr protein' }
};
const found = {
	type: 'web_search_tool_result',
	tool_use_id: 'srvtoolu_1',
	content: [
		{
			type: 'web_search_result',
			title: 'Skyr',
			url: 'https://example.test',
			encrypted_content: 'x',
			page_age: null
		}
	]
};

scenario(
	'every way a turn can stop',
	async (t) => {
		const user = await claudeUser(t);
		const loop = [use('list_meal_types', {})];
		chats(t, {
			paused: [
				{ content: [searched], stop: 'pause_turn' },
				[found, text('Skyr has about 11 g protein.')]
			],
			searched: [
				[
					searched,
					{
						...found,
						content: { type: 'web_search_tool_result_error', error_code: 'unavailable' }
					},
					text('No luck.')
				]
			],
			cut: [
				{ content: [text('Here is'), use('search_foods', { query: 'x' })], stop: 'max_tokens' }
			],
			thought: [{ content: [thinking()], stop: 'max_tokens' }, [text('Shorter answer')]],
			refused: [{ content: [], stop: 'refusal' }],
			window: [{ content: [text('Partial')], stop: 'model_context_window_exceeded' }],
			looping: [loop, loop, loop, loop, loop, loop, loop],
			empty: [{ content: [], stop: 'end_turn' }],
			stopseq: [{ content: [text('halt')], stop: 'stop_sequence' }]
		});
		let runs = 0;
		for (const marker of [
			'paused',
			'searched',
			'cut',
			'thought',
			'refused',
			'window',
			'looping',
			'empty',
			'stopseq'
		]) {
			const c = await conversation(t, user, marker);
			await c.send(marker, `${marker} please`);
			await idle(t, user, ++runs);
			if (marker === 'thought') {
				await c.send(`${marker}-again`, 'again, shorter');
				await idle(t, user, ++runs);
			}
			await c.detail();
			await c.events();
		}
	},
	chat
);

scenario(
	'a model that fails',
	async (t) => {
		const user = await claudeUser(t);
		const delta = (index: number, value: string) => ({
			type: 'content_block_delta',
			index,
			delta: { type: 'text_delta', text: value }
		});
		chats(t, {
			bad: [{ error: 400, type: 'invalid_request_error', message: 'bad' }],
			toolong: [
				{
					error: 400,
					type: 'invalid_request_error',
					message: 'prompt is too long: 210000 tokens > 200000 maximum'
				}
			],
			credit: [
				{
					error: 400,
					type: 'invalid_request_error',
					message: 'Your credit balance is too low to access the Anthropic API.'
				}
			],
			busy: [{ error: 529, type: 'overloaded_error', message: 'busy' }, [text('Here you go')]],
			limited: [
				{ error: 429, type: 'rate_limit_error', headers: { 'retry-after': '1' } },
				{ error: 500 },
				{ error: 529, type: 'overloaded_error' }
			],
			later: [{ error: 429, type: 'rate_limit_error', headers: { 'retry-after': '2' } }],
			half: [
				broken([text('A sentence that stops half way')], 3, [
					{ type: 'error', error: { type: 'overloaded_error', message: 'busy' } }
				])
			],
			split: [broken([text('')], 2, [delta(0, 'a \ud83e'), delta(0, '\udd57 b')])],
			silent: [broken([text('')], 1), [text('Never sent')]]
		});
		let runs = 0;
		for (const marker of [
			'bad',
			'toolong',
			'credit',
			'busy',
			'limited',
			'later',
			'half',
			'split',
			'silent'
		]) {
			const c = await conversation(t, user, marker);
			await c.send(marker, `${marker} please`);
			await idle(t, user, ++runs);
			await c.detail();
			await c.events();
		}
	},
	{ ...chat, profile: { ...chat.profile, name: 'claude-failing' } }
);

/** Raw turns as a restart, or an earlier release, could have left them. */
async function storeHistory(t: Scenario, conversationId: string, turns: [string, unknown[]][]) {
	for (const [position, [role, content]] of turns.entries()) {
		await t.sql(
			`INSERT INTO chat_raw_messages (conversation_id, position, role, content, bytes)
			 VALUES ($1, $2, $3, $4, $5)`,
			[conversationId, position, role, JSON.stringify(content), JSON.stringify(content).length]
		);
	}
}

const said = (value: string) => ({ type: 'text', text: value });
const call = (id: string, name: string, input: unknown = {}) => ({
	type: 'tool_use',
	id,
	name,
	input
});
const result = (id: string, content = 'ok') => ({
	type: 'tool_result',
	tool_use_id: id,
	content
});

const filtered = { ...searched, name: 'code_execution', input: { code: 'search()' } };
const filteredResult = {
	type: 'code_execution_tool_result',
	tool_use_id: filtered.id,
	content: {
		type: 'code_execution_result',
		stdout: '11 g',
		stderr: '',
		return_code: 0,
		content: []
	}
};

scenario(
	'code a web search waits to run beside a client tool is run by the next call',
	async (t) => {
		const user = await claudeUser(t);
		chats(t, {
			filter: [
				[filtered, use('list_meal_types', {})],
				[filteredResult, text('11 g of protein.')],
				[text('You are welcome.')]
			]
		});
		const c = await conversation(t, user);
		await c.send('one', 'filter the web for skyr');
		await idle(t, user);
		await c.send('two', 'thanks');
		await idle(t, user, 2);
		await c.detail();
		await c.events();
	},
	chat
);

scenario(
	'a history the API would refuse is mended on the way out',
	async (t) => {
		const user = await claudeUser(t);
		const histories: Record<string, [string, unknown[]][]> = {
			unanswered: [
				['user', [said('unanswered')]],
				['assistant', [thinking(), searched, call('toolu_1', 'search_foods', { query: 'skyr' })]],
				['assistant', [found, said('About 1 µg.')]]
			],
			orphans: [
				['user', [result('toolu_9'), said('orphans'), said(''), said('lone \ud800')]],
				['assistant', [call('toolu_1', 'list_meal_types'), call('toolu_1', 'list_meal_types')]],
				['user', [said('before'), result('toolu_1'), result('toolu_1'), result('toolu_2')]],
				['assistant', [{ ...found, tool_use_id: 'srvtoolu_7' }, said('x')]],
				['assistant', []]
			],
			stuck: [
				['user', [said('stuck')]],
				['assistant', [{ ...searched, id: 'srvtoolu_2' }, call('toolu_3', 'list_meal_types')]],
				['user', [result('toolu_3')]],
				['assistant', [{ ...searched, id: 'srvtoolu_3', name: 'web_fetch' }, said('done')]],
				['user', [said('more')]]
			],
			ran: [
				['user', [said('ran')]],
				['assistant', [{ ...filtered, id: 'srvtoolu_4' }, call('toolu_4', 'list_meal_types')]],
				['user', [result('toolu_4')]],
				['assistant', [{ ...filteredResult, tool_use_id: 'srvtoolu_4' }, said('found')]],
				['user', [said('more')]],
				['assistant', [{ ...filtered, id: 'srvtoolu_5' }, call('toolu_5', 'list_meal_types')]],
				['user', [result('toolu_5')]],
				['assistant', [said('went on without it')]]
			]
		};
		chats(
			t,
			Object.fromEntries(
				Object.keys(histories).map((key) => [key, [[text('Mended.')], [text('Still.')]]])
			)
		);
		let runs = 0;
		for (const [marker, history] of Object.entries(histories)) {
			const c = await conversation(t, user, marker);
			await storeHistory(t, c.id, history);
			await c.send(marker, 'and?');
			await idle(t, user, ++runs);
			await c.send(`${marker}-next`, 'thanks');
			await idle(t, user, ++runs);
			await c.events();
		}
	},
	chat
);

const rejected = (message: string): Turn => ({
	error: 400,
	type: 'invalid_request_error',
	message
});

scenario(
	'a rebuilt history the API rejects goes on without the earlier thinking',
	async (t) => {
		const user = await claudeUser(t);
		chats(t, {
			rebuilt: [
				[thinking(), text('First answer')],
				rejected('messages.1.content.0: Invalid `signature` in `thinking` block'),
				[thinking(), text('Second answer')],
				[text('Third answer')],
				rejected('messages.1: something about tool_use ids'),
				rejected('messages.1: something about tool_use ids')
			]
		});
		const c = await conversation(t, user);
		for (const [i, message] of ['rebuilt', 'Second', 'Third', 'Fourth'].entries()) {
			await c.send(message, message);
			await idle(t, user, i + 1);
		}
		await c.detail();
		await c.events();
	},
	chat
);

scenario(
	'server tools beside client tools',
	async (t) => {
		const user = await claudeUser(t);
		const both = (name = 'web_search') => [
			thinking(),
			{ ...searched, name },
			use('search_foods', { query: 'skyr' })
		];
		chats(t, {
			beside: [
				{ content: both(), stop: 'tool_use' },
				[found, text('Skyr has 11 g protein.')],
				[text('You are welcome.')]
			],
			failing: [
				{ content: both(), stop: 'tool_use' },
				rejected('invalid request'),
				[text('Continuing.')]
			],
			superseded: [
				{ content: [searched, use('delete_entry', { entryId: user.ids.entryFood })] },
				[text('Okay, kept.')]
			]
		});
		let runs = 0;
		for (const marker of ['beside', 'failing', 'superseded']) {
			const c = await conversation(t, user, marker);
			await c.send(marker, `${marker} please`);
			await idle(t, user, ++runs);
			await c.detail();
			await c.send(`${marker}-next`, 'and?');
			await idle(t, user, ++runs);
			await c.detail();
			await c.events();
		}
	},
	chat
);

scenario(
	'the next model of the list answers when the first cannot',
	async (t) => {
		const user = await claudeUser(t);
		const stuck = await claudeUser(t);
		await t.sql(
			`UPDATE claude_access SET model = 'claude-opus-5-5', fallback_models = '{claude-haiku-5-5}'
			 WHERE user_id IN ($1, $2)`,
			[user.id, stuck.id]
		);
		chats(t, {
			fallback: [
				[thinking(), text('First answer')],
				{ error: 529, type: 'overloaded_error', headers: { 'retry-after': '30' } },
				[text('Second answer')],
				[text('Third answer')]
			],
			credit: [
				{
					error: 400,
					type: 'invalid_request_error',
					message: 'Your credit balance is too low to access the Anthropic API.'
				},
				[text('never')]
			],
			midway: [
				[use('list_meal_types', {})],
				{ error: 529, type: 'overloaded_error', headers: { 'retry-after': '30' } },
				[text('Finished after all.')]
			]
		});
		const c = await conversation(t, user);
		for (const [i, message] of ['fallback', 'Second', 'Third'].entries()) {
			await c.send(message, message);
			await idle(t, user, i + 1);
		}
		await c.events();
		const d = await conversation(t, stuck, 'credit');
		await d.send('credit', 'credit please');
		await idle(t, stuck);
		await d.events();
		const other = await claudeUser(t);
		await t.sql(
			`UPDATE claude_access SET model = 'claude-sonnet-5', fallback_models = '{claude-haiku-5-5}'
			 WHERE user_id = $1`,
			[other.id]
		);
		const e = await conversation(t, other, 'midway');
		await e.send('midway', 'midway');
		await idle(t, other);
		await e.events();
		// Another model gets its own prompt, kept for the conversation from here on.
		await t.sql(`UPDATE claude_access SET model = 'claude-haiku-5-5' WHERE user_id = $1`, [
			user.id
		]);
		await c.send('midway-next', 'midway again');
		await idle(t, user, 4);
		await c.events();
	},
	{ ...chat, profile: { ...chat.profile, name: 'claude-fallback' } }
);

scenario(
	'a connection that drops while the model answers',
	async (t) => {
		const lone = await claudeUser(t);
		const user = await claudeUser(t);
		await t.sql(
			`UPDATE claude_access SET model = 'claude-opus-5-5',
			 fallback_models = '{claude-haiku-5-5,claude-sonnet-5-5}' WHERE user_id = $1`,
			[user.id]
		);
		const answer = [text('An answer that stops half way')];
		const never = [text('Never sent')];
		const requests = chats(t, {
			'lone-unanswered': [dropped(answer, 0), [text('Asked again')]],
			'lone-begun': [dropped(answer, 1), never],
			'lone-shown': [dropped(answer, 3), never],
			unanswered: [dropped(answer, 0), [text('Asked again')]],
			begun: [dropped(answer, 1), never],
			thinking: [dropped([thinking(), ...answer], 3), never],
			shown: [dropped(answer, 3), never],
			midway: [[use('list_meal_types', {})], dropped(answer, 1), never],
			second: [
				{ error: 529, type: 'overloaded_error', headers: { 'retry-after': '30' } },
				dropped(answer, 1),
				never
			]
		});
		const asked: Record<string, number> = {
			'lone-unanswered': 2,
			unanswered: 2,
			midway: 2,
			second: 2
		};
		const runs = new Map<User, number>();
		for (const key of [
			'lone-unanswered',
			'lone-begun',
			'lone-shown',
			'unanswered',
			'begun',
			'thinking',
			'shown',
			'midway',
			'second'
		]) {
			const owner = key.startsWith('lone') ? lone : user;
			const c = await conversation(t, owner, key);
			await c.send(key, `${key} please`);
			runs.set(owner, (runs.get(owner) ?? 0) + 1);
			await idle(t, owner, runs.get(owner));
			await c.detail();
			await c.events();
			for (const side of ['ts', 'go']) {
				const calls = requests.filter((r) => r.side === side && r.key === key).length;
				if (calls !== (asked[key] ?? 1)) t.diffs.push(`${key}: ${side} asked ${calls} times`);
			}
		}
	},
	{ ...chat, profile: { ...chat.profile, name: 'claude-dropped' } }
);

scenario(
	'a model without web fetch',
	async (t) => {
		const user = await claudeUser(t);
		const without = "tools.1: Input tag 'web_fetch_20260209' found using 'type' does not match";
		chats(t, {
			unrelated: [rejected('messages.1.content.0: invalid signature in thinking')],
			both: [rejected("'web_fetch_20260209' is not supported"), rejected('unreadable image')],
			removed: [
				{
					content: [
						{ ...searched, name: 'web_fetch', input: { url: 'https://example.test' } },
						use('delete_entry', { entryId: user.ids.entryFood })
					]
				},
				rejected(without),
				[text('Deleted.')]
			],
			after: [[text('Still without it')]]
		});
		let runs = 0;
		for (const marker of ['unrelated', 'both', 'removed', 'after']) {
			const c = await conversation(t, user, marker);
			await c.send(marker, `${marker} please`);
			await idle(t, user, ++runs);
			if (marker === 'removed') {
				const paused = await c.detail();
				await t.req(user, 'POST', `/api/chat/actions/${paused.ref('pendingActions.0.id')}`, {
					body: { decision: 'approve' }
				});
				await idle(t, user, runs);
			}
			await c.detail();
			await c.events();
		}
	},
	{ ...chat, profile: { ...chat.profile, name: 'claude-webfetch' } }
);

/** An upload of the user, with the same file on both servers. */
function upload(t: Scenario, user: User, name: string, bytes = 'RIFF-photo') {
	const filename = `${t.id(name)}.webp`;
	for (const dir of Object.values(t.uploads)) {
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, filename), bytes);
	}
	return t
		.sql(`INSERT INTO uploads (filename, user_id, size_bytes) VALUES ($1, $2, $3)`, [
			filename,
			user.id,
			bytes.length
		])
		.then(() => filename);
}

scenario(
	'photos are copied into the chat',
	async (t) => {
		const user = await claudeUser(t);
		const other = await claudeUser(t);
		const first = await upload(t, user, 'first');
		const second = await upload(t, user, 'second', 'RIFF-another-photo');
		const theirs = await upload(t, other, 'theirs');
		const large = await upload(t, user, 'large', 'x'.repeat(4 * 1024 * 1024 + 1));
		const gone = `${t.id('gone')}.webp`;
		await t.sql(`INSERT INTO uploads (filename, user_id, size_bytes) VALUES ($1, $2, 1)`, [
			gone,
			user.id
		]);
		chats(t, { photos: [[text('A plate.')], [text('Still a plate.')]] });
		const c = await conversation(t, user);
		for (const [i, name] of [theirs, large, gone, `${t.id('none')}.webp`].entries()) {
			await c.send(`bad-${i}`, 'photos', { imageFilenames: [name] }, 400);
		}
		await c.send('one', 'photos please', {
			imageFilenames: [first, `/uploads/${first}`, `/uploads/${second}`]
		});
		await idle(t, user);
		await c.send('two', 'and now?');
		await idle(t, user, 2);
		await c.detail();
		await c.events();
		await t.sql(`UPDATE uploads SET size_bytes = 2000000000 WHERE filename IN ($1, $2, $3)`, [
			first,
			second,
			large
		]);
		await c.send('full', 'another', { imageFilenames: [second] }, 409);
	},
	{ ...chat, refusals: true }
);

scenario(
	'a message that waited on the device keeps the time it was written',
	async (t) => {
		const user = await claudeUser(t);
		const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
		const day = 86_400_000;
		const stall = held([text('One moment.')], 3);
		const times = [
			['yesterday', ago(day)],
			['offset', `${ago(3 * day).slice(0, 19)}+05:30`],
			['moments ago', ago(20_000)],
			['the future', ago(-day)],
			['too old', ago(91 * day)]
		] as const;
		chats(t, {
			late: [...times.map(() => [text('Noted.')]), stall.turn, [text('Queued one noted.')]]
		});
		const c = await conversation(t, user);
		for (const [index, [name, writtenAt]] of times.entries()) {
			await c.send(name, `late: ${name}`, { context: { date: '2026-03-02', writtenAt } });
			await idle(t, user, index + 1);
		}
		await c.send('busy', 'late: busy');
		await asked(t, 'late', stall.arrived);
		await c.send('waits', 'late: waits', { context: { writtenAt: ago(2 * day) } }, 202, true);
		stall.release();
		await idle(t, user, times.length + 2);
		await c.detail();
		await c.send('bad', 'late: bad', { context: { writtenAt: 'yesterday' } }, 400);
	},
	{ ...chat, refusals: true }
);

scenario(
	'a queued photo waits with its message and goes with it',
	async (t) => {
		const user = await claudeUser(t);
		const first = await upload(t, user, 'kept', 'RIFF-kept');
		const second = await upload(t, user, 'dropped', 'RIFF-dropped');
		const stall = held([text('Looking at it now.')], 3);
		chats(t, { queued: [stall.turn, [text('Seen.')]] });
		const c = await conversation(t, user);
		await c.send('one', 'queued photos');
		await asked(t, 'queued', stall.arrived);
		await t.until(
			'the answer has begun',
			`SELECT 1 FROM chat_events e JOIN chat_runs r ON r.id = e.run_id
			 WHERE r.user_id = $1 AND e.type = 'text_delta'`,
			[user.id]
		);
		await c.send('two', 'and this', { imageFilenames: [first] }, 202, true);
		const dropped = await c.send('three', 'not this', { imageFilenames: [second] }, 202, true);
		await c.send('two', 'and this', { imageFilenames: [second] }, 202, true);
		await t.req(user, 'DELETE', `${c.path}/queue/${t.id(`message-three-${user.id}`)}`, {
			status: 204
		});
		for (const side of ['ts', 'go'] as const) {
			const url = String(dropped[side].json.queued.imageUrls[0]);
			t.same(
				`the removed photo on ${side}`,
				existsSync(join(t.uploads[side], url.slice('/uploads/'.length))),
				false
			);
		}
		stall.release();
		await idle(t, user, 2);
		await c.detail();
		await c.events();
	},
	chat
);

const openRouter = {
	serial: true,
	profile: {
		name: 'claude-openrouter',
		env: { ...chat.profile.env, OPENROUTER_API_KEY: 'sk-or-parity' }
	}
};

scenario(
	'a model that cannot read photos takes none',
	async (t) => {
		await withCleanGlobals(t, async () => {
			const user = await claudeUser(t);
			const model = await addModel(t, `acme/${t.salt}`, { supports_images: false, enabled: true });
			await t.sql(`UPDATE claude_access SET model = $2 WHERE user_id = $1`, [user.id, model]);
			const photo = await upload(t, user, 'blind');
			const c = await conversation(t, user);
			await c.send('one', 'look', { imageFilenames: [photo] }, 400);
			await t.sql(
				`INSERT INTO chat_raw_messages (conversation_id, position, role, content, bytes, image_bytes)
				 VALUES ($1, 0, 'user', '[]', 2, 100)`,
				[c.id]
			);
			await c.send('two', 'look', {}, 400);
			await c.detail();
		});
	},
	{ ...openRouter, refusals: true }
);

scenario(
	'the longest answer a call asks for',
	async (t) => {
		await withCleanGlobals(t, async () => {
			const requests = chats(
				t,
				{ long: [[text('Done.')]] },
				/^(api\.anthropic\.com|openrouter\.ai)$/
			);
			const longest = async (setting: unknown, budget: number | null, model: string | null) => {
				requests.length = 0;
				const user = await claudeUser(t, { empty: true });
				await t.sql(
					`UPDATE claude_access SET monthly_budget_usd = $2, model = $3 WHERE user_id = $1`,
					[user.id, budget, model]
				);
				await t.sql(`DELETE FROM app_settings WHERE key = 'chat_max_output_tokens'`);
				if (setting !== undefined) {
					await t.sql(
						`INSERT INTO app_settings (key, value) VALUES ('chat_max_output_tokens', $1::text::jsonb)`,
						[JSON.stringify(setting)]
					);
				}
				const marker = `long-${user.id}`;
				const c = await conversation(t, user);
				await c.send('one', marker);
				await idle(t, user);
				await c.detail(`${setting}, ${budget}, ${model}`);
				return requests.find(({ side }) => side === 'ts')?.request.max_tokens ?? 0;
			};
			const model = (name: string, context: number, output: number | null) =>
				addModel(t, `acme/${name}-${t.salt}`, {
					context_length: context,
					max_output_tokens: output
				});
			const free = await model('free', 1_000_000, null);
			const short = await model('short', 1_000_000, 40_000);
			const tight = await model('tight', 100_000, null);
			const least = await model('least', 1_000_000, 8_000);
			const tiny = await model('tiny', 60_000, null);
			// A change through the API makes the servers read the catalog again.
			await t.req(await admin(t), 'PATCH', '/api/admin/ai-models', {
				as: 'session',
				body: { id: tiny, label: 'Tiny' }
			});

			for (const [setting, budget, id, expected] of [
				[undefined, null, null, 64_000],
				[0, null, null, 64_000],
				[15_999, null, null, 64_000],
				[128_001, null, null, 64_000],
				[32_000.5, null, null, 64_000],
				['32000', null, null, 32_000],
				[null, null, null, 64_000],
				[16_000, null, null, 16_000],
				[128_000, null, null, 128_000],
				[128_000, 6, null, 64_000],
				[128_000, 5, null, 32_000],
				[50_001, 4, null, 25_000],
				[128_000, 2, null, 16_000],
				[128_000, null, free, 128_000],
				[128_000, null, short, 40_000],
				[128_000, null, least, 8_000],
				[128_000, null, tiny, 16_000]
			] as const) {
				t.same(`${setting}, ${budget}, ${id}`, expected, await longest(setting, budget, id));
			}
			const rest = await longest(128_000, null, tight);
			t.same('what the window leaves', true, rest > 16_000 && rest < 100_000);
		});
	},
	openRouter
);

const refusing = { ...chat, refusals: true };

scenario(
	'chat: a refused message is not stored under its idempotency key',
	async (t) => {
		const user = await claudeUser(t);
		chats(t, { hello: [[text('Hi.')], [text('Hi again.')]] });
		const c = await conversation(t, user);
		for (const [queue, key] of [
			[false, 'k-messages'],
			[true, 'k-queue']
		] as const) {
			const headers = { 'idempotency-key': key };
			const path = `${c.path}/${queue ? 'queue' : 'messages'}`;
			await t.req(user, 'POST', path, { body: { text: 'no id' }, headers, status: 400 });
			await t.req(user, 'POST', path, { raw: '{', headers, status: 400 });
			await c.send(`hello-${key}`, `hello ${key}`, {}, 202, queue, { headers });
			await idle(t, user, queue ? 2 : 1);
		}
	},
	refusing
);

scenario(
	'chat: a title cut inside an emoji',
	async (t) => {
		const user = await claudeUser(t);
		chats(t, { emoji: [[text('Hi.')]] });
		const c = await conversation(t, user);
		await c.send('emoji', `emoji${'a'.repeat(53)}😀${'b'.repeat(20)}`);
		await idle(t, user, 1);
		await c.detail();
		await t.req(user, 'GET', '/api/chat/conversations');
	},
	chat
);
