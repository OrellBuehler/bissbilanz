import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADMIN_PROFILE, withCleanGlobals } from '../lib/admin';
import { SIDES } from '../lib/config';
import { insert, preferences } from '../lib/diary';
import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const NOBODY = '00000000-0000-4000-8000-000000000000';

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

const upload = (t: Scenario, name: string, content: string) => {
	for (const side of SIDES) writeFileSync(join(t.uploads[side], name), content);
};

const at = (minute: number) => `2026-03-02T10:${String(minute).padStart(2, '0')}:00.000Z`;

const seed = async (t: Scenario, user: User) => {
	const photo = `${t.id('photo')}.webp`;
	const second = `${t.id('second')}.webp`;
	const missing = `${t.id('missing')}.webp`;
	const folder = `${t.id('folder')}.webp`;
	upload(t, photo, 'first photo');
	upload(t, second, 'second\u0000photo ä');
	upload(t, 'UPPER.webp', 'never read');
	for (const side of SIDES) mkdirSync(join(t.uploads[side], folder));
	const rows = [
		{
			id: t.id('full'),
			description: 'Müesli & "Milch" <1>',
			photo_urls: [`/uploads/${photo}`, `/uploads/${second}`],
			date: '2026-03-02',
			meal_type: 'Breakfast',
			eaten_at: '2026-03-02T07:30:00.5Z',
			source: 'share'
		},
		{
			id: t.id('broken'),
			photo_urls: [
				`/uploads/${missing}`,
				'/uploads/UPPER.webp',
				`/uploads/../${photo}`,
				photo,
				`/uploads/${folder}`,
				'',
				`/uploads/${photo}`
			],
			date: '2026-03-01'
		},
		{ id: t.id('bare'), description: 'bare', date: '2026-03-02' },
		{ id: t.id('empty'), photo_urls: [], description: 'x', date: '2026-03-02' },
		{
			id: t.id('done'),
			status: 'completed',
			description: 'bread',
			date: '2026-02-27',
			result_summary: 'logged',
			created_entry_ids: ['a', 'b,c', '{d}', 'e "f"'],
			completed_at: '2026-02-27T12:00:00Z',
			acknowledged_at: '2026-02-27T12:00:00Z',
			processed_by: 'claude'
		},
		{
			id: t.id('gone'),
			status: 'dismissed',
			description: 'blur',
			date: '2026-02-26',
			result_summary: 'unreadable',
			dismissed_at: '2026-02-26T12:00:00Z',
			processed_by: 'on_device'
		}
	].map((row, i) => ({ user_id: user.id, created_at: at(i), updated_at: at(i), ...row }));
	await insert(t, 'ai_tasks', rows);
	return Object.fromEntries(
		['full', 'broken', 'bare', 'empty', 'done', 'gone'].map((label) => [label, t.id(label)])
	);
};

scenario('ai tasks: reading', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const ids = await seed(t, user);
	const client = await connected(t, user);
	const stranger = await connected(t, other);
	await client.call('list_ai_tasks');
	await client.call('list_ai_tasks', { status: 'completed' });
	await client.call('list_ai_tasks', { status: 'dismissed' });
	await client.call('list_ai_tasks', { limit: 2 });
	await client.call('list_ai_tasks', { limit: 2, offset: 3 });
	await client.call('list_ai_tasks', { offset: 50 });
	await client.call('list_ai_tasks', { limit: 200, offset: 0 });
	await client.call('list_ai_tasks', { limit: 0 });
	await client.call('list_ai_tasks', { limit: 201 });
	await client.call('list_ai_tasks', { offset: -1 });
	await client.call('list_ai_tasks', { offset: 1e20 });
	await client.call('list_ai_tasks', { status: 'open' });
	for (const id of Object.values(ids)) await client.call('get_ai_task', { id });
	await stranger.call('get_ai_task', { id: ids.full });
	await stranger.call('list_ai_tasks');
	await client.call('get_ai_task', { id: ids.full.toUpperCase() });
	await client.call('get_ai_task', { id: NOBODY });
	await client.call('get_ai_task', { id: 'nope' });
	await client.call('get_ai_task', { id: '' });
	await client.call('get_ai_task', { id: 'a,"b"\n' });
	await client.call('get_ai_task', { id: 'a\u0000' });
	await client.call('get_ai_task', {});
});

scenario('ai tasks: processor notes', async (t) => {
	const user = await t.user();
	await seed(t, user);
	const client = await connected(t, user);
	for (const processor of ['assistant', 'device', 'claude']) {
		await preferences(t, user, { ai_task_processor: processor });
		await client.call('list_ai_tasks', { limit: 1 });
		await client.call('list_ai_tasks', { status: 'completed', limit: 1 });
	}
});

scenario(
	'ai tasks: claude processor with access',
	(t) =>
		withCleanGlobals(t, async () => {
			const user = await t.user();
			const client = await connected(t, user);
			const list = () => client.call('list_ai_tasks');
			await preferences(t, user, { ai_task_processor: 'claude' });
			await list();
			await t.sql(`insert into claude_access (user_id, enabled) values ($1, true)`, [user.id]);
			// Without the switch Claude is off for everybody.
			await list();
			await t.sql(`insert into app_settings (key, value) values ('claude_enabled', 'true')`);
			await list();
			await client.call('list_ai_tasks', { status: 'dismissed' });
			await t.sql(`update claude_access set monthly_budget_usd = 0 where user_id = $1`, [user.id]);
			await list();
			await t.sql(`update claude_access set monthly_budget_usd = null where user_id = $1`, [
				user.id
			]);
			await preferences(t, user, { ai_task_processor: 'assistant' });
			await list();
			await t.sql(`delete from claude_access where user_id = $1`, [user.id]);
		}),
	{ serial: true, profile: ADMIN_PROFILE }
);

scenario('ai tasks: resolving', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const ids = await seed(t, user);
	const client = await connected(t, user);
	const stranger = await connected(t, other);
	const stored = () =>
		t.sql(`select * from ai_tasks where user_id = $1 order by created_at`, [user.id]);

	await stranger.call('complete_ai_task', { id: ids.full, resultSummary: 'mine' });
	await stranger.call('dismiss_ai_task', { id: ids.full, reason: 'mine' });
	await client.call('complete_ai_task', { id: NOBODY, resultSummary: 'x' });
	await client.call('dismiss_ai_task', { id: NOBODY, reason: 'x' });
	await client.call('complete_ai_task', { id: 'nope', resultSummary: 'x' });
	await client.call('dismiss_ai_task', { id: 'nope', reason: 'x' });
	await client.call('complete_ai_task', { id: ids.full, resultSummary: '' });
	await client.call('complete_ai_task', { id: ids.full, resultSummary: 'ä'.repeat(2001) });
	await client.call('complete_ai_task', { id: ids.full, resultSummary: 'x', entryIds: [''] });
	await client.call('complete_ai_task', {
		id: ids.full,
		resultSummary: 'x',
		entryIds: Array.from({ length: 51 }, (_, i) => `e${i}`)
	});
	await client.call('complete_ai_task', { id: ids.full, resultSummary: 'a\u0000' });
	await client.call('dismiss_ai_task', { id: ids.full, reason: 'a\u0000' });
	await client.call('dismiss_ai_task', { id: ids.full, reason: '' });
	await stored();

	await client.call('complete_ai_task', {
		id: ids.full,
		resultSummary: 'Logged "2" {items}, done',
		entryIds: ['one', 'two, three', 'x\\y']
	});
	await client.call('complete_ai_task', { id: ids.bare, resultSummary: 'ä'.repeat(2000) });
	await client.call('complete_ai_task', { id: ids.gone, resultSummary: 'after all' });
	await client.call('complete_ai_task', { id: ids.empty, resultSummary: 'x', entryIds: [] });
	await client.call('dismiss_ai_task', { id: ids.done, reason: 'r'.repeat(2100) });
	await client.call('dismiss_ai_task', { id: ids.broken, reason: 'no food visible' });
	await stored();
	await client.call('list_ai_tasks');
	await client.call('list_ai_tasks', { status: 'completed' });
});
