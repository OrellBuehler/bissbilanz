import { claudeUser, asked, text, use } from '../lib/claude';
import { chat, chats, conversation, held, idle, readStream } from '../lib/chat';
import { scenario, type Scenario, type User } from '../lib/scenario';

const finished = (count: number) => (body: string) =>
	body.split('event: run_finished').length > count;

const begun = (t: Scenario, user: User) =>
	t.until(
		'the answer has begun',
		`SELECT 1 FROM chat_events e JOIN chat_runs r ON r.id = e.run_id
		 WHERE r.user_id = $1 AND r.status = 'running' AND e.type = 'text_delta'`,
		[user.id]
	);

scenario(
	'the event stream replays, resumes and follows',
	async (t) => {
		const user = await claudeUser(t);
		const slow = held([text('First half, and then the second 🥗')], 3);
		chats(t, {
			stream: [[text('Hello.')], slow.turn, [use('list_meal_types', {})], [text('Done.')]]
		});
		const c = await conversation(t, user);
		await c.send('one', 'stream');
		await idle(t, user);
		const events = `${c.path}/events`;
		await readStream(t, user, events, finished(1), { note: 'replay' });
		await readStream(t, user, `${events}?after=2`, finished(1), { note: 'after' });
		await readStream(t, user, `${events}?after=1`, finished(1), {
			headers: { 'last-event-id': '3' },
			note: 'resume'
		});
		await readStream(t, user, events, finished(2), {
			headers: { 'last-event-id': '5' },
			note: 'follow',
			during: async () => {
				await c.send('two', 'and more');
				await asked(t, 'follow', slow.arrived);
				await begun(t, user);
				await c.detail('in progress');
				await c.events('in progress', { after: 5 });
				slow.release();
				await idle(t, user, 2);
				await c.send('three', 'and a tool');
			}
		});
		await idle(t, user, 3);
		await c.events();
		for (const query of [{ after: -1 }, { limit: 0 }, { after: 1.5 }]) {
			await t.req(user, 'GET', events, {
				query,
				headers: { accept: 'text/event-stream' },
				status: 400
			});
		}
	},
	{ ...chat, refusals: true }
);

scenario(
	'a fourth stream closes the oldest, and polling has its own limit',
	async (t) => {
		const user = await claudeUser(t);
		const c = await conversation(t, user);
		const events = `${c.path}/events`;
		const open = async (side: 'ts' | 'go') => {
			const abort = new AbortController();
			const response = await fetch(t.url(side) + events, {
				headers: { authorization: `Bearer ${user.token}`, accept: 'text/event-stream' },
				signal: AbortSignal.any([abort.signal, AbortSignal.timeout(8000)])
			});
			const reader = response.body!.getReader();
			await reader.read();
			return { abort, reader };
		};
		const ended = [];
		for (const side of ['ts', 'go'] as const) {
			const streams = [];
			for (let i = 0; i < 4; i++) streams.push(await open(side));
			const { done } = await streams[0].reader.read();
			ended.push(done);
			for (const stream of streams) stream.abort.abort();
		}
		t.same('the oldest stream ended', ended[0], ended[1]);
		for (let i = 4; i < 240; i++) await t.req(user, 'GET', events);
		await t.req(user, 'GET', events, { status: 429 });
	},
	{ ...chat, refusals: true }
);

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const HOUR = 3600_000;

/** A conversation as a server that went away left it. */
async function left(t: Scenario, user: User, name: string, status: string) {
	const c = await conversation(t, user, name);
	const message = t.id(`left-message-${name}`);
	const run = t.id(`left-run-${name}`);
	const at = ago(HOUR);
	await t.sql(
		`INSERT INTO chat_messages (id, conversation_id, user_id, role, status, parts, created_seq, created_at, updated_at)
		 VALUES ($1, $2, $3, 'user', 'completed', $4::text::jsonb, 1, $5, $5)`,
		[message, c.id, user.id, JSON.stringify([{ type: 'text', text: name }]), at]
	);
	await t.sql(
		`INSERT INTO chat_raw_messages (conversation_id, position, role, content, bytes, created_at)
		 VALUES ($1, 0, 'user', $2, 40, $3)`,
		[c.id, JSON.stringify([{ type: 'text', text: name }]), at]
	);
	await t.sql(
		`INSERT INTO chat_runs (id, conversation_id, user_id, user_message_id, status, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, 'completed', $5, $5)`,
		[run, c.id, user.id, message, at]
	);
	await t.sql(`UPDATE chat_messages SET run_id = $2 WHERE id = $1`, [message, run]);
	await t.sql(`UPDATE chat_conversations SET next_seq = 1, title = $2 WHERE id = $1`, [c.id, name]);
	return {
		...c,
		run,
		/** Last, so that the sweep finds everything else in place. */
		leave: () => t.sql(`UPDATE chat_runs SET status = $2 WHERE id = $1`, [run, status])
	};
}

/** The assistant message a running run had begun, with the events it had written. */
async function partial(t: Scenario, user: User, c: Awaited<ReturnType<typeof left>>) {
	const answer = t.id(`left-answer-${c.run}`);
	await t.sql(
		`INSERT INTO chat_messages (id, conversation_id, user_id, run_id, role, status, parts, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, 'assistant', 'in_progress', '[]', $5, $5)`,
		[answer, c.id, user.id, c.run, ago(HOUR - 1000)]
	);
	const events: [string, Record<string, unknown>][] = [
		['text_delta', { text: 'Half ', runId: c.run, messageId: answer, partIndex: 0 }],
		['text_delta', { text: 'an answer', runId: c.run, messageId: answer, partIndex: 0 }],
		[
			'tool_started',
			{
				name: 'list_entries',
				label: 'Reading the diary',
				runId: c.run,
				messageId: answer,
				partIndex: 1,
				toolUseId: 'toolu_left'
			}
		]
	];
	for (const [i, [type, payload]] of events.entries()) {
		await t.sql(
			`INSERT INTO chat_events (conversation_id, seq, run_id, type, payload, created_at)
			 VALUES ($1, $2, $3, $4, $5::text::jsonb, $6)`,
			[c.id, i + 2, c.run, type, JSON.stringify(payload), ago(HOUR - 2000)]
		);
	}
	await t.sql(
		`UPDATE chat_runs SET assistant_message_id = $2, lease_owner = $3, heartbeat_at = $4 WHERE id = $1`,
		[c.run, answer, t.id('gone-server'), ago(HOUR)]
	);
	await t.sql(`UPDATE chat_conversations SET next_seq = 4 WHERE id = $1`, [c.id]);
}

scenario(
	'the sweep takes over what a restart left, while an idle stream is kept alive',
	async (t) => {
		const user = await claudeUser(t);
		const reader = await claudeUser(t);
		// Its own user: two runs of one would see each other's reservations.
		const patient = await claudeUser(t);
		chats(t, {
			queued: [[text('Answered after all.')]],
			waiting: [[text('Then this one.')]],
			expiring: [[use('delete_entry', { entryId: user.ids.entryFood })]]
		});

		// Read before the sweep comes: reconciling on read does the same for one conversation.
		const read = await left(t, reader, 'read', 'running');
		await partial(t, reader, read);
		await read.leave();
		await read.detail('left running');
		await read.events('left running');

		const dead = await left(t, user, 'dead', 'running');
		await partial(t, user, dead);
		const queued = await left(t, user, 'queued', 'queued');
		const waiting = await left(t, patient, 'waiting', 'completed');
		const expiring = await conversation(t, user, 'expiring');
		await expiring.send('expiring', 'expiring');
		await idle(t, user);
		const old = await left(t, user, 'old', 'completed');
		await partial(t, user, old);
		await t.sql(`UPDATE chat_events SET created_at = $2 WHERE conversation_id = $1`, [
			old.id,
			ago(25 * HOUR)
		]);
		for (const hours of [47, 49]) {
			await t.sql(`INSERT INTO chat_message_log (user_id, created_at) VALUES ($1, $2)`, [
				user.id,
				ago(hours * HOUR)
			]);
		}

		await dead.leave();
		await queued.leave();
		await t.sql(
			`UPDATE chat_tool_calls SET expires_at = $2 WHERE user_id = $1 AND action_status = 'pending'`,
			[user.id, ago(60_000)]
		);
		await t.sql(
			`INSERT INTO chat_queued_messages (id, conversation_id, user_id, text, context, created_at)
			 VALUES ($1, $2, $3, 'waiting, and on', '{"date": null, "timezone": null, "locale": "en"}', $4)`,
			[t.id('left-waiting'), waiting.id, patient.id, ago(HOUR)]
		);

		const idleStream = await conversation(t, reader, 'idle');
		await readStream(t, reader, `${idleStream.path}/events`, (body) => body.includes(': ping'));
		await t.until(
			'the sweep has run',
			`SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM chat_runs WHERE user_id = $1
			   AND status IN ('queued', 'running', 'awaiting_confirmation'))
			 AND NOT EXISTS (SELECT 1 FROM chat_queued_messages WHERE user_id = $1)
			 AND NOT EXISTS (SELECT 1 FROM chat_events WHERE conversation_id = $2 AND type = 'text_delta')`,
			[user.id, old.id],
			40_000
		);
		await idle(t, patient, 2);
		for (const [who, c] of [
			[user, dead],
			[user, queued],
			[patient, waiting],
			[user, expiring],
			[user, old]
		] as const) {
			await t.req(who, 'GET', c.path, { note: c.path });
			await t.req(who, 'GET', `${c.path}/events`);
		}
	},
	{ ...chat, refusals: true }
);

// A batch of text that ends in half a surrogate pair cannot be stored, and fails the run.
scenario(
	'a delta cut inside an emoji that is flushed on its own',
	async (t) => {
		const user = await claudeUser(t);
		const cut = held([text('abc🥗def')], 3);
		chats(t, { cut: [cut.turn] });
		const c = await conversation(t, user);
		await c.send('one', 'cut');
		await asked(t, 'cut', cut.arrived);
		// Past the flush interval, with nothing behind the first half of the emoji.
		await Bun.sleep(600);
		cut.release();
		await idle(t, user);
		await c.detail();
		await c.events();
	},
	chat
);
