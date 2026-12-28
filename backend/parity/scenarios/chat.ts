import { claudeUser, text, use } from '../lib/claude';
import { chat, chats, conversation, idle } from '../lib/chat';
import { scenario } from '../lib/scenario';

scenario(
	'a message, a tool call and a confirmation',
	async (t) => {
		const user = await claudeUser(t);
		chats(t, {
			hello: [
				[text('Let me look. 🥗'), use('list_entries', { date: '2026-03-02' })],
				[text('You ate these.')],
				[use('delete_entry', { entryId: user.ids.entryFood })],
				[text('Deleted.')]
			]
		});
		const c = await conversation(t, user);
		await c.send('one', 'hello, what did I eat?', { context: { date: '2026-03-02' } });
		await idle(t, user);
		await c.detail('after the first run');
		await c.events('after the first run');
		await c.send('two', 'delete the first one');
		await idle(t, user, 2);
		const paused = await c.detail('waiting');
		await t.req(user, 'POST', `/api/chat/actions/${paused.ref('pendingActions.0.id')}`, {
			body: { decision: 'approve' }
		});
		await idle(t, user, 2);
		await c.detail('done');
		await c.events('done');
		await t.req(user, 'GET', '/api/chat/conversations');
	},
	chat
);
