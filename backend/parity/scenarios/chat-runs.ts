import { claudeUser, hold, asked, text, use } from '../lib/claude';
import { chat, chats, conversation, held, idle } from '../lib/chat';
import { scenario, type Scenario, type User } from '../lib/scenario';

const MISSING = '123e4567-e89b-42d3-a456-426614174000';
const refused = { ...chat, refusals: true };

const action = (step: { ref: (path: string) => string }) =>
	`/api/chat/actions/${step.ref('pendingActions.0.id')}`;

const decide = (t: Scenario, user: User, path: string, decision: string, status = 200) =>
	t.req(user, 'POST', path, { body: { decision }, status });

/** Waits for the run, then returns the paused conversation. */
async function paused(
	t: Scenario,
	user: User,
	c: Awaited<ReturnType<typeof conversation>>,
	runs: number
) {
	await idle(t, user, runs);
	return c.detail('waiting');
}

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const expire = (t: Scenario, user: User) =>
	t.sql(
		`UPDATE chat_tool_calls SET expires_at = $2 WHERE user_id = $1 AND action_status = 'pending'`,
		[user.id, ago(60_000)]
	);

scenario(
	'a card is declined, expires or is superseded',
	async (t) => {
		const user = await claudeUser(t);
		const remove = () => [use('delete_entry', { entryId: user.ids.entryFood })];
		const after = (reply: string) => [text(reply)];
		chats(t, {
			declined: [remove(), after('Kept.')],
			expired: [remove()],
			late: [remove()],
			superseded: [remove(), after('Okay.')]
		});
		const no = await conversation(t, user, 'declined');
		await no.send('declined', 'declined');
		const first = await paused(t, user, no, 1);
		await decide(t, user, action(first), 'reject');
		await idle(t, user, 1);
		await no.detail('after no');
		await no.events();

		const gone = await conversation(t, user, 'expired');
		await gone.send('expired', 'expired');
		const second = await paused(t, user, gone, 2);
		await expire(t, user);
		await decide(t, user, action(second), 'approve', 409);
		await decide(t, user, action(second), 'approve', 409);
		await gone.detail('expired');
		await gone.events();

		const read = await conversation(t, user, 'late');
		await read.send('late', 'late');
		await paused(t, user, read, 3);
		await expire(t, user);
		await read.detail('expired when read');
		await read.events();

		const next = await conversation(t, user, 'superseded');
		await next.send('superseded', 'superseded');
		const fourth = await paused(t, user, next, 4);
		await next.send('keep', 'actually keep it');
		await idle(t, user, 5);
		await decide(t, user, action(fourth), 'approve', 409);
		await next.detail('superseded');
		await next.events();
	},
	refused
);

scenario(
	'writes are counted, two calls wait in turn, and stale cards fail',
	async (t) => {
		const user = await claudeUser(t);
		const weigh = (i: number) =>
			use('log_weight', { weightKg: 70 + i, entryDate: `2026-02-${10 + i}` });
		chats(t, {
			many: [Array.from({ length: 12 }, (_, i) => weigh(i)), [text('Done.')]],
			two: [
				[
					use('delete_entry', { entryId: user.ids.entryFood }),
					use('delete_entry', { entryId: user.ids.entryRecipe })
				],
				[text('Both.')]
			],
			stale: [[use('delete_entry', { entryId: user.ids.entryQuick })], [text('Gone already.')]],
			toomany: [Array.from({ length: 33 }, () => use('list_meal_types', {})), [text('Too many.')]]
		});
		const many = await conversation(t, user, 'many');
		await many.send('many', 'many');
		const eleventh = await paused(t, user, many, 1);
		await decide(t, user, action(eleventh), 'approve');
		const twelfth = await paused(t, user, many, 1);
		await decide(t, user, action(twelfth), 'reject');
		await idle(t, user, 1);
		await many.detail();
		await many.events();

		const two = await conversation(t, user, 'two');
		await two.send('two', 'two');
		const one = await paused(t, user, two, 2);
		await decide(t, user, action(one), 'approve');
		const other = await paused(t, user, two, 2);
		await decide(t, user, action(one), 'approve', 409);
		await decide(t, user, action(other), 'approve');
		await idle(t, user, 2);
		await two.detail();
		await two.events();

		const stale = await conversation(t, user, 'stale');
		await stale.send('stale', 'stale');
		const card = await paused(t, user, stale, 3);
		await t.sql(`DELETE FROM food_entries WHERE id = $1`, [user.ids.entryQuick]);
		await decide(t, user, action(card), 'approve');
		await idle(t, user, 3);
		await stale.detail();

		const loop = await conversation(t, user, 'toomany');
		await loop.send('toomany', 'toomany');
		await idle(t, user, 4);
		await loop.detail();
	},
	refused
);

scenario(
	'stopping a run keeps what arrived',
	async (t) => {
		const user = await claudeUser(t);
		const writing = held([text('A long answer that is cut off here')], 3);
		const searching = held(
			[
				{
					type: 'server_tool_use',
					id: 'srvtoolu_1',
					name: 'web_search',
					input: { query: 'skyr' }
				}
			],
			6
		);
		chats(t, {
			writing: [writing.turn, [text('Continuing.')]],
			searching: [searching.turn, [text('Continuing.')]],
			card: [[use('delete_entry', { entryId: user.ids.entryFood })], [text('Continuing.')]]
		});
		let runs = 0;
		for (const [marker, stalled] of [
			['writing', writing],
			['searching', searching]
		] as const) {
			const c = await conversation(t, user, marker);
			const sent = await c.send(marker, marker);
			await asked(t, marker, stalled.arrived);
			await t.until(
				'the answer has begun',
				`SELECT 1 FROM chat_events WHERE type IN ('text_delta', 'tool_started') AND run_id IN
				 (SELECT id FROM chat_runs WHERE user_id = $1 AND status = 'running')`,
				[user.id]
			);
			await c.detail('while running');
			await c.send(`${marker}-busy`, 'and?', {}, 409);
			await t.req(user, 'POST', `/api/chat/runs/${sent.ref('run.id')}/cancel`, { status: 200 });
			await t.req(user, 'POST', `/api/chat/runs/${sent.ref('run.id')}/cancel`, { status: 409 });
			stalled.release();
			await idle(t, user, ++runs);
			await c.detail('cancelled');
			await c.events();
			await c.send(`${marker}-next`, 'and?');
			await idle(t, user, ++runs);
			await c.events();
		}
		const c = await conversation(t, user, 'card');
		const sent = await c.send('card', 'card');
		await idle(t, user, ++runs);
		await t.req(user, 'POST', `/api/chat/runs/${sent.ref('run.id')}/cancel`, { status: 200 });
		await c.detail('card cancelled');
		await c.send('card-next', 'and?');
		await idle(t, user, runs + 1);
		await c.detail();
		await c.events();
	},
	refused
);

scenario(
	'deleting, revoking and switching off stop a running answer',
	async (t) => {
		const boss = await t.user({ admin: true });
		const user = await claudeUser(t);
		const stalls = [0, 1, 2].map(() => held([text('Never finished, this one')], 3));
		const between = hold([use('list_meal_types', {})]);
		chats(t, {
			deleted: [stalls[0].turn],
			revoked: [stalls[1].turn],
			between: [between.turn, [text('never')]]
		});
		const running = async (marker: string, stalled: (typeof stalls)[number]) => {
			const c = await conversation(t, user, marker);
			await c.send(marker, marker);
			await asked(t, marker, stalled.arrived);
			await t.until(
				'the answer has begun',
				`SELECT 1 FROM chat_events e JOIN chat_runs r ON r.id = e.run_id
				 WHERE r.user_id = $1 AND r.status = 'running' AND e.type = 'text_delta'`,
				[user.id]
			);
			return c;
		};
		const gone = await running('deleted', stalls[0]);
		await t.req(user, 'DELETE', gone.path, { status: 204 });
		stalls[0].release();
		await t.req(user, 'GET', gone.path, { status: 404 });

		const revoked = await running('revoked', stalls[1]);
		const access = (enabled: boolean) =>
			t.req(boss, 'PATCH', `/api/admin/users/${user.id}/claude-access`, {
				as: 'session',
				body: { enabled }
			});
		await access(false);
		await idle(t, user, 1);
		stalls[1].release();
		await revoked.detail('revoked');
		await revoked.events();
		await revoked.send('refused', 'again', {}, 403);
		await access(true);

		const c = await conversation(t, user, 'between');
		await c.send('between', 'between');
		await asked(t, 'between', between.arrived);
		await t.sql(`UPDATE claude_access SET enabled = false WHERE user_id = $1`, [user.id]);
		between.release();
		await idle(t, user, 2);
		await c.detail('closed between two calls');
		await c.events();
	},
	refused
);

scenario(
	'messages wait in the queue and are answered in order',
	async (t) => {
		const user = await claudeUser(t);
		const other = await claudeUser(t);
		const first = held([text('The first answer.')], 3);
		chats(t, {
			queue: [first.turn, [text('Second.')], [text('Third.')], [text('Fourth.')]]
		});
		const c = await conversation(t, user);
		const theirs = await conversation(t, other, 'theirs');
		await c.send('one', 'queue one', { context: { date: '2026-03-02' } }, 202, true);
		await asked(t, 'queue', first.arrived);
		await t.until(
			'the answer has begun',
			`SELECT 1 FROM chat_events e JOIN chat_runs r ON r.id = e.run_id
			 WHERE r.user_id = $1 AND e.type = 'text_delta'`,
			[user.id]
		);
		await c.send('two', 'queue two', { context: { locale: 'de' } }, 202, true);
		await c.send('two', 'queue two', {}, 202, true);
		await c.send('two', 'queue two', {}, 409);
		for (let i = 3; i <= 11; i++) await c.send(`n${i}`, `queue ${i}`, {}, 202, true);
		await c.send('twelve', 'queue twelve', {}, 409, true);
		await theirs.send('two', 'mine now', {}, 202, true);
		await idle(t, other);
		await t.req(other, 'POST', `${theirs.path}/queue`, {
			body: { id: t.id(`message-two-${user.id}`), text: 'x' },
			status: 409
		});
		await t.req(other, 'DELETE', `${theirs.path}/queue/${t.id(`message-two-${user.id}`)}`, {
			status: 404
		});
		for (let i = 4; i <= 11; i++) {
			await t.req(user, 'DELETE', `${c.path}/queue/${t.id(`message-n${i}-${user.id}`)}`, {
				status: 204
			});
		}
		await c.detail('waiting');
		await c.events();
		// The order of created_at is the order of the queue; keep it past the millisecond.
		first.release();
		await idle(t, user, 3);
		await t.req(user, 'DELETE', `${c.path}/queue/${t.id(`message-two-${user.id}`)}`, {
			status: 409
		});
		await t.req(user, 'DELETE', `${c.path}/queue/${MISSING}`, { status: 404 });
		await c.send('two', 'queue two', {}, 202, true);
		await c.detail('answered');
		await c.events();
	},
	refused
);

scenario(
	'a queue waits for a decision, and for the user after a stop or a closed gate',
	async (t) => {
		const user = await claudeUser(t);
		const first = held([text('Stopped here.')], 3);
		const second = held([text('Closing.')], 3);
		chats(t, {
			stop: [first.turn, [text('Resumed.')], [text('And the other.')]],
			card: [
				[use('delete_entry', { entryId: user.ids.entryFood })],
				[text('Deleted.')],
				[text('Next.')]
			],
			closed: [second.turn],
			failed: [{ error: 400, message: 'bad' }, [text('Goes on.')]]
		});
		const begun = () =>
			t.until(
				'the answer has begun',
				`SELECT 1 FROM chat_events e JOIN chat_runs r ON r.id = e.run_id
				 WHERE r.user_id = $1 AND r.status = 'running' AND e.type = 'text_delta'`,
				[user.id]
			);
		let runs = 0;

		const c = await conversation(t, user, 'stop');
		const sent = await c.send('stop', 'stop', {}, 202, true);
		await asked(t, 'stop', first.arrived);
		await begun();
		await c.send('held-one', 'held one', {}, 202, true);
		await c.send('held-two', 'held two', {}, 202, true);
		await t.req(user, 'POST', `/api/chat/runs/${sent.ref('run.id')}/cancel`);
		first.release();
		await idle(t, user, ++runs);
		await c.detail('held');
		// The run may have been claimed by the time the answer reads it.
		await c.send('held-one', 'held one', {}, 202, true, {
			replace: [
				[/"status":"(queued|running)"/g, '"status":"claimed or not"'],
				[/"startedAt":(null|"[^"]*")/g, '"startedAt":"claimed or not"']
			]
		});
		await idle(t, user, ++runs);
		await c.detail('one went on');
		await c.send('third', 'a new one goes first', {}, 202, true);
		await idle(t, user, ++runs);
		await c.events();

		const card = await conversation(t, user, 'card');
		await card.send('card', 'card', {}, 202, true);
		const waiting = await paused(t, user, card, ++runs);
		await card.send('after-card', 'after the card', {}, 202, true);
		await idle(t, user, ++runs);
		await card.detail('superseded by the queue');
		await decide(t, user, action(waiting), 'approve', 409);
		await card.events();

		const failed = await conversation(t, user, 'failed');
		await failed.send('failed', 'failed', {}, 202, true);
		await idle(t, user, ++runs);
		await failed.send('on', 'go on', {}, 202, true);
		await idle(t, user, ++runs);
		await failed.events();

		const closed = await conversation(t, user, 'closed');
		await closed.send('closed', 'closed', {}, 202, true);
		await asked(t, 'closed', second.arrived);
		await begun();
		await closed.send('never', 'never', {}, 202, true);
		await t.sql(`UPDATE claude_access SET monthly_budget_usd = 0 WHERE user_id = $1`, [user.id]);
		second.release();
		await idle(t, user, runs + 1);
		await closed.detail('held by the gate');
		await closed.send('never', 'never', {}, 202, true);
		await closed.send('now', 'now', {}, 403, true);
		await closed.events();
	},
	refused
);

scenario(
	'limits and gates',
	async (t) => {
		const user = await claudeUser(t);
		const nobody = await claudeUser(t, { access: false });
		const broke = await claudeUser(t);
		await t.sql(`UPDATE claude_access SET monthly_budget_usd = 0 WHERE user_id = $1`, [broke.id]);
		chats(t, { limit: [[use('delete_entry', { entryId: user.ids.entryFood })]] });
		for (const who of [nobody, broke]) {
			const c = await conversation(t, who);
			await c.send('one', 'limit', {}, 403);
			await c.send('one', 'limit', {}, 403, true);
			await c.detail();
		}

		const full = await conversation(t, user, 'full');
		await full.send('one', 'limit');
		await paused(t, user, full, 1);
		await t.sql(
			`INSERT INTO chat_messages (conversation_id, user_id, role, status, parts, created_at)
			 SELECT $1, $2, 'user', 'completed', '[]', '2026-01-01T00:00:00Z'::timestamptz + n * interval '1 second'
			 FROM generate_series(1, 39) n`,
			[full.id, user.id]
		);
		await full.send('over', 'one too many', {}, 409);
		await full.send('over', 'one too many', {}, 409, true);
		await full.detail('the card stays');

		const daily = await conversation(t, user, 'daily');
		await t.sql(
			`INSERT INTO chat_message_log (user_id, created_at)
			 SELECT $1, $2::timestamptz FROM generate_series(1, 59)`,
			[user.id, ago(23 * 3600_000)]
		);
		await t.req(user, 'DELETE', full.path, { status: 204 });
		await daily.send('sixty-one', 'limit', {}, 429);
		await daily.send('sixty-one', 'limit', {}, 429, true);
	},
	refused
);

scenario(
	'writes that need a confirmation only because of what they change',
	async (t) => {
		const user = await claudeUser(t);
		const id = user.ids;
		await t.sql(`UPDATE foods SET image_url = '/uploads/a.webp' WHERE id = $1`, [id.foodUnicode]);
		const calls = [
			use('update_food', { foodId: id.foodFull, calories: 1 }),
			use('update_food', { foodId: id.foodUnicode, imageUrl: null }),
			use('update_food', { foodId: id.foodVitaminD, calories: 2 }),
			use('update_recipe', { recipeId: id.recipeFull, totalServings: 9 }),
			use('update_recipe', { recipeId: id.recipeHalf, imageUrl: null }),
			use('set_day_properties', { date: '2026-03-02', notes: null }),
			use('set_food_labels', { foodId: id.foodFull, labels: ['banana'] }),
			use('set_recipe_labels', { recipeId: id.recipeFull, labels: ['soup'] }),
			use('update_preferences', { visibleNutrients: ['iron'] }),
			use('update_food', { foodId: 'nonsense', calories: 1 })
		];
		chats(t, { changing: [calls, [text('Done.')], [text('Done.')]] });
		const c = await conversation(t, user);
		await c.send('changing', 'changing');
		for (let i = 0; i < calls.length; i++) {
			await idle(t, user);
			const { ts } = await t.db.both(
				`SELECT 1 FROM chat_runs WHERE user_id = $1 AND status = 'awaiting_confirmation'`,
				[user.id]
			);
			if (ts.length === 0) break;
			const card = await c.detail(`card ${i}`);
			await decide(t, user, action(card), 'reject');
		}
		await c.detail();
		await c.events();
	},
	chat
);

scenario(
	'a resumed run does not run again what was started before',
	async (t) => {
		const user = await claudeUser(t);
		const uses = [
			use('delete_entry', { entryId: user.ids.entryFood }, 'toolu_card'),
			use('log_weight', { weightKg: 71 }, 'toolu_done'),
			use('log_weight', { weightKg: 72 }, 'toolu_started'),
			use('delete_entry', { entryId: user.ids.entryRecipe }, 'toolu_approved'),
			use('delete_entry', { entryId: user.ids.entryQuick }, 'toolu_rejected'),
			use('delete_entry', { entryId: user.ids.entryQuick }, 'toolu_cancelled'),
			{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'x' } }
		];
		chats(t, {
			resumed: [
				{ content: uses, stop: 'tool_use' },
				[
					{ type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] },
					text('Picked up.')
				]
			]
		});
		const c = await conversation(t, user);
		await c.send('resumed', 'resumed');
		const card = await paused(t, user, c, 1);
		for (const [toolUse, execution, result, status] of [
			['toolu_done', 'succeeded', '{"ok":true}', null],
			['toolu_started', 'started', null, null],
			['toolu_approved', null, null, 'approved'],
			['toolu_rejected', null, null, 'rejected'],
			['toolu_cancelled', null, null, 'cancelled']
		]) {
			await t.sql(
				`INSERT INTO chat_tool_calls (id, conversation_id, user_id, run_id, message_id, tool_use_id,
				   tool_name, kind, input, execution, result_text, action_status, created_at)
				 SELECT $2, conversation_id, user_id, id, assistant_message_id, $3, 'log_weight', 'write',
				   '{"weightKg": 73}', $4, $5, $6, now()
				 FROM chat_runs WHERE user_id = $1`,
				[user.id, t.id(toolUse!), toolUse, execution, result, status]
			);
		}
		await decide(t, user, action(card), 'approve');
		await idle(t, user);
		await c.detail();
		await c.events();
	},
	chat
);

scenario(
	'two answers of one user run at once, the third waits',
	async (t) => {
		const user = await claudeUser(t);
		const stalls = [1, 2].map((i) => held([text(`Answer number ${i}`)], 3));
		chats(t, { first: [stalls[0].turn], second: [stalls[1].turn], third: [[text('Third.')]] });
		const writing = (count: number) =>
			t.until(
				`answer ${count} has begun`,
				`SELECT 1 FROM chat_events e JOIN chat_runs r ON r.id = e.run_id
				 WHERE r.user_id = $1 AND e.type = 'text_delta' HAVING count(*) >= $2`,
				[user.id, count]
			);
		const open = [];
		for (const [i, marker] of ['first', 'second', 'third'].entries()) {
			const c = await conversation(t, user, marker);
			await c.send(marker, marker);
			if (i < 2) {
				await asked(t, marker, stalls[i].arrived);
				await writing(i + 1);
			}
			open.push(c);
		}
		await open[2].detail('waiting for a free slot');
		await t.req(user, 'GET', '/api/chat/conversations');
		await t.req(user, 'DELETE', open[2].path, { status: 204 });
		const next = await conversation(t, user, 'fourth');
		await next.send('third', 'third');
		// One at a time: what a run reports as left of the budget depends on the
		// reservations still open when it ends.
		stalls[0].release();
		await t.until(
			'the first and the waiting answer have ended',
			`SELECT 1 FROM chat_runs WHERE user_id = $1 AND status = 'completed' HAVING count(*) >= 2`,
			[user.id]
		);
		stalls[1].release();
		await idle(t, user, 3);
		await next.events();
	},
	chat
);

scenario(
	'the preferences say whether the chat is there',
	async (t) => {
		for (const options of [{}, { access: false }]) {
			const user = await claudeUser(t, options);
			await t.req(user, 'GET', '/api/preferences');
		}
		const broke = await claudeUser(t);
		await t.sql(`UPDATE claude_access SET monthly_budget_usd = 0 WHERE user_id = $1`, [broke.id]);
		await t.req(broke, 'GET', '/api/preferences');
	},
	chat
);

scenario(
	'a run another server took over is left alone',
	async (t) => {
		const user = await claudeUser(t);
		const stall = held([text('Written by the old owner, and more of it')], 3);
		chats(t, { taken: [stall.turn] });
		const c = await conversation(t, user);
		await c.send('one', 'taken');
		await asked(t, 'taken', stall.arrived);
		await t.until(
			'the answer has begun',
			`SELECT 1 FROM chat_events e JOIN chat_runs r ON r.id = e.run_id
			 WHERE r.user_id = $1 AND e.type = 'text_delta'`,
			[user.id]
		);
		await t.sql(`UPDATE chat_runs SET lease_owner = $2 WHERE user_id = $1`, [
			user.id,
			t.id('the-other-server')
		]);
		stall.release();
		await t.until(
			'the answer is billed',
			`SELECT 1 FROM claude_usage WHERE user_id = $1 AND status = 'succeeded'`,
			[user.id]
		);
		await Bun.sleep(500);
		await c.detail('still running elsewhere');
		await c.events();
		await t.sql(`UPDATE chat_runs SET heartbeat_at = $2 WHERE user_id = $1`, [
			user.id,
			new Date(Date.now() - 3600_000).toISOString()
		]);
		await c.detail('the other server is gone');
		await c.events();
	},
	chat
);

scenario(
	'a resumed run answers the calls it finds already in the ledger',
	async (t) => {
		const user = await claudeUser(t);
		const calls = ['a', 'b', 'c', 'd', 'e'].map((key) =>
			use('delete_entry', { entryId: user.ids.entryFood }, `toolu_${key}`)
		);
		chats(t, { left: [calls, [text('Done.')]] });
		const c = await conversation(t, user, 'left');
		await c.send('left', 'left');
		const first = await paused(t, user, c, 1);
		for (const [id, status, execution] of [
			['toolu_b', 'rejected', null],
			['toolu_c', 'cancelled', null],
			['toolu_d', null, 'started'],
			['toolu_e', 'pending', null]
		]) {
			await t.sql(
				`INSERT INTO chat_tool_calls (conversation_id, user_id, run_id, message_id, tool_use_id,
					tool_name, kind, input, preview, part_index, expires_at, action_status, execution)
				 SELECT conversation_id, user_id, run_id, message_id, $2, tool_name, kind, input,
					preview, part_index, expires_at, $3, $4
				 FROM chat_tool_calls WHERE user_id = $1 AND tool_use_id = 'toolu_a'`,
				[user.id, id, status, execution]
			);
		}
		// Claimed by someone else before the approval ran it.
		await t.sql(
			`UPDATE chat_tool_calls SET execution = 'started' WHERE user_id = $1 AND tool_use_id = 'toolu_a'`,
			[user.id]
		);
		await decide(t, user, action(first), 'approve');
		const second = await paused(t, user, c, 1);
		await decide(t, user, action(second), 'approve');
		await idle(t, user, 1);
		await c.detail();
		await c.events();
	},
	chat
);
