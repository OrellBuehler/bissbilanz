import { ADMIN_PROFILE, addModel, admin, withCleanGlobals } from '../lib/admin';
import { scenario, type Scenario, type User } from '../lib/scenario';

const options = { serial: true, profile: ADMIN_PROFILE };
const session = { as: 'session' as const };
const DAY = 86_400;
/** The same instant on both databases, `seconds` before now. */
const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();

const ROUTES = [
	['GET', '/api/admin/ai-models'],
	['POST', '/api/admin/ai-models'],
	['PATCH', '/api/admin/ai-models'],
	['DELETE', '/api/admin/ai-models'],
	['POST', '/api/admin/ai-models/refresh'],
	['GET', '/api/admin/claude'],
	['PATCH', '/api/admin/claude'],
	['GET', '/api/admin/users'],
	['GET', '/api/admin/users/x'],
	['PATCH', '/api/admin/users/x/claude-access']
] as const;

scenario(
	'admin routes are there for admins on the web only',
	async (t) => {
		const user = await t.user({ empty: true });
		const boss = await admin(t);
		for (const [method, path] of ROUTES) {
			await t.req(user, method, path, { as: 'session', status: 404 });
			await t.req(user, method, path, { status: 404 });
			await t.req(boss, method, path, { status: 404, note: 'a token is no web session' });
			await t.req(null, method, path, { status: 404 });
		}
		await t.req(boss, 'PUT', '/api/admin/claude', { ...session, status: 405 });
	},
	{ ...options, refusals: true }
);

/** Three users of one search word, with diary, tasks, usage and access rows. */
async function people(t: Scenario) {
	const word = `zz${t.salt.slice(0, 8)}`;
	const anna = await t.user();
	const bert = await t.user({ empty: true });
	const carl = await t.user({ empty: true });
	const set = (user: User, name: string | null, email: string | null, extra = '') =>
		t.sql(`UPDATE users SET name = $2, email = $3${extra} WHERE id = $1`, [user.id, name, email]);
	await set(anna, `Anna ${word}`, `anna_${word}%@parity.test`, `, avatar_url = 'https://a/1.png'`);
	await set(bert, `bert ${word}`, null, `, created_at = NULL`);
	await set(carl, null, `carl.${word}@parity.test`, `, created_at = '2026-01-05T08:00:00.987654Z'`);
	await t.sql(
		`INSERT INTO identities (user_id, provider, subject, created_at) VALUES ($1, 'google', $2, now()), ($1, 'apple', $3, now()), ($4, 'local', $5, now())`,
		[anna.id, `g-${word}`, `a-${word}`, carl.id, `l-${word}`]
	);
	await t.sql(
		`INSERT INTO claude_access (user_id, enabled, monthly_budget_usd, note, model, fallback_models, task_model, task_fallback_models, updated_at)
		 VALUES ($1, true, 12.34, 'friend', 'claude-sonnet-5-5', ARRAY['claude-opus-5-5','openrouter:gone/model'], NULL, ARRAY[]::text[], '2026-03-02T10:00:00Z'),
		        ($2, false, NULL, NULL, NULL, ARRAY[]::text[], 'openrouter:acme/one', ARRAY['claude-haiku-5-5'], '2026-03-02T10:00:00Z')`,
		[anna.id, carl.id]
	);
	await t.sql(`UPDATE sessions SET created_at = $4 WHERE user_id IN ($1, $2, $3)`, [
		anna.id,
		bert.id,
		carl.id,
		ago(3 * DAY)
	]);
	const task = t.id('task');
	await t.sql(
		`INSERT INTO ai_tasks (id, user_id, status, description, date, created_at, updated_at)
		 VALUES ($1, $2, 'pending', 'soup', '2026-03-05', '2026-03-05T12:00:00.5Z', '2026-03-05T12:00:00Z'),
		        ($3, $2, 'completed', 'bread', '2026-03-04', '2026-03-04T12:00:00Z', '2026-03-04T12:00:00Z')`,
		[task, anna.id, t.id('task-2')]
	);
	const usage = [
		[
			'u1',
			anna.id,
			'ai_task',
			'claude-opus-5-5',
			'succeeded',
			100,
			50,
			7,
			3,
			0.5,
			0.123456,
			null,
			task,
			0
		],
		['u2', anna.id, 'chat', 'claude-sonnet-5-5', 'reserved', 0, 0, 0, 0, 0.75, 0, null, null, 1],
		[
			'u3',
			anna.id,
			'chat',
			'openrouter:acme/one',
			'failed',
			10,
			0,
			0,
			0,
			0.2,
			0.01,
			'overloaded',
			null,
			2 * DAY
		],
		[
			'u4',
			anna.id,
			'chat',
			'claude-opus-5-5',
			'abandoned',
			0,
			0,
			0,
			0,
			0.2,
			0.2,
			null,
			null,
			40 * DAY
		],
		[
			'u5',
			carl.id,
			'chat',
			'openrouter:acme/one',
			'succeeded',
			5,
			5,
			0,
			0,
			0.1,
			0.000001,
			null,
			null,
			0
		],
		['u6', bert.id, 'chat', 'claude-opus-5-5', 'succeeded', 5, 5, 0, 0, 0.1, 0, null, null, 0],
		['u7', null, 'chat', 'claude-opus-5-5', 'succeeded', 5, 5, 0, 0, 0.1, 3.5, null, null, 0]
	] as const;
	for (const [name, ...row] of usage) {
		const age = row.pop() as number;
		await t.sql(
			`INSERT INTO claude_usage (id, user_id, feature, model, status, input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens, reserved_usd, cost_usd, error_code, ai_task_id, created_at)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
			[t.id(name), ...row, ago(age)]
		);
	}
	for (const [i, state] of ['queued', 'proposed', 'dismissed', 'dismissed'].entries()) {
		const id = t.id(`run-${i}`);
		const at = ago(i === 3 ? 40 * DAY : 60);
		await t.sql(
			`INSERT INTO ai_tasks (id, user_id, status, description, date, created_at, updated_at) VALUES ($1, $2, 'completed', 'x', '2026-03-01', '2026-03-01T00:00:00Z', $3)`,
			[id, carl.id, at]
		);
		await t.sql(
			`INSERT INTO claude_task_runs (task_id, user_id, state, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)`,
			[id, carl.id, state, at]
		);
	}
	return { word, anna, bert, carl };
}

scenario(
	'user list: search, filters, sorting and pages',
	async (t) => {
		await withCleanGlobals(t, async () => {
			const boss = await admin(t);
			const { word } = await people(t);
			await addModel(t, 'acme/one', { label: 'Acme One' });
			const list = (query: Record<string, string | number>) =>
				t.req(boss, 'GET', '/api/admin/users', { ...session, query });
			await list({ q: word });
			await list({ q: `  ${word.toUpperCase()}  ` });
			await list({ q: `${word}%` });
			await list({ q: `_${word}` });
			await list({ q: '\\' });
			await list({ q: '', limit: 1, offset: 0, sort: 'monthSpendUsd' });
			await list({ q: 'nobody at all' });
			for (const sort of [
				'createdAt',
				'lastActiveAt',
				'name',
				'email',
				'monthSpendUsd',
				'entryCount'
			]) {
				await list({ q: word, sort, order: 'asc' });
				await list({ q: word, sort, order: 'desc' });
			}
			for (const access of ['all', 'enabled', 'disabled']) await list({ q: word, access });
			await list({ q: word, limit: 2, offset: 1 });
			await list({ q: word, limit: '', offset: '', sort: '', order: '', access: '' });
			await list({ q: word, offset: 50 });
			for (const query of [
				{ limit: 0 },
				{ limit: 101 },
				{ limit: '1.5' },
				{ offset: -1 },
				{ offset: '1e30' },
				{ sort: 'id' },
				{ order: 'up' },
				{ access: 'none' },
				{ q: 'x'.repeat(101) }
			]) {
				await t.req(boss, 'GET', '/api/admin/users', { ...session, query, status: 400 });
			}
		});
	},
	options
);

scenario(
	'user detail and overview',
	async (t) => {
		await withCleanGlobals(t, async () => {
			const boss = await admin(t);
			const { anna, bert, carl } = await people(t);
			await t.req(boss, 'GET', '/api/admin/claude', session);
			await addModel(t, 'acme/one', { label: 'Acme One', supports_images: false });
			await addModel(t, 'acme/two', { label: 'Acme Two', enabled: false });
			await t.sql(
				`INSERT INTO app_settings (key, value) VALUES ('claude_enabled', 'true'), ('claude_default_models', '["openrouter:acme/one","claude-sonnet-5-5"]')`
			);
			for (const user of [anna, bert, carl, boss]) {
				await t.req(boss, 'GET', `/api/admin/users/${user.id}`, session);
			}
			await t.req(boss, 'GET', `/api/admin/users/${anna.id.toUpperCase()}`, session);
			await t.req(boss, 'GET', `/api/admin/users/${anna.id}`, { ...session, query: { days: 7 } });
			await t.req(boss, 'GET', `/api/admin/users/${anna.id}`, { ...session, query: { days: '' } });
			for (const days of [6, 91, 'x']) {
				await t.req(boss, 'GET', `/api/admin/users/${anna.id}`, {
					...session,
					query: { days },
					status: 400
				});
			}
			await t.req(boss, 'GET', '/api/admin/users/nope', { ...session, status: 400 });
			await t.req(boss, 'GET', `/api/admin/users/${t.id('missing')}`, { ...session, status: 404 });
			await t.req(boss, 'GET', '/api/admin/claude', session);
		});
	},
	options
);

scenario(
	'claude settings',
	async (t) => {
		await withCleanGlobals(t, async () => {
			const boss = await admin(t);
			await addModel(t, 'acme/one');
			await addModel(t, 'acme/off', { enabled: false });
			const patch = (body: unknown, status?: number) =>
				t.req(boss, 'PATCH', '/api/admin/claude', { ...session, body, status });
			await patch({ enabled: false });
			await patch({ enabled: true });
			await patch({ enabled: true });
			await patch({ defaultModels: ['claude-opus-5-5'] });
			await patch({
				defaultModels: ['openrouter:acme/one', 'claude-opus-5-5', 'openrouter:acme/one']
			});
			await patch({ defaultModels: ['openrouter:acme/one', 'claude-opus-5-5'] });
			await patch({ defaultModels: ['openrouter:acme/off'] }, 400);
			await patch({ defaultModels: ['openrouter:acme/missing'] }, 400);
			await patch({ enabled: false, defaultModels: ['openrouter:acme/missing'] }, 400);
			await t.sql(`UPDATE ai_models SET enabled = false WHERE id = 'openrouter:acme/one'`);
			await patch({ defaultModels: ['claude-sonnet-5-5', 'openrouter:acme/one'] });
			await patch({ enabled: false, defaultModels: ['claude-haiku-5-5'] });
			await patch({ chatMaxOutputTokens: 64_000 });
			await patch({ chatMaxOutputTokens: 64_000 });
			await patch({ chatMaxOutputTokens: 16_000 });
			await patch({
				enabled: true,
				defaultModels: ['claude-opus-5-5'],
				chatMaxOutputTokens: 128_000
			});
			await patch({ defaultModels: ['openrouter:acme/missing'], chatMaxOutputTokens: 20_001 }, 400);
			await t.req(boss, 'GET', '/api/admin/claude', session);
			await t.sql(`UPDATE app_settings SET value = '"5"' WHERE key = 'chat_max_output_tokens'`);
			await patch({ enabled: true });
			await patch({ chatMaxOutputTokens: 32_000 });
			for (const body of [
				{},
				[],
				{ enabled: 'true' },
				{ defaultModels: [] },
				{ defaultModels: ['gpt'] },
				{ defaultModels: 'claude-opus-5-5' },
				{ chatMaxOutputTokens: 15_999 },
				{ chatMaxOutputTokens: 128_001 },
				{ chatMaxOutputTokens: 32_000.5 },
				{ chatMaxOutputTokens: '32000' },
				{ chatMaxOutputTokens: null },
				{ defaultModels: Array(6).fill('claude-opus-5-5') }
			]) {
				await patch(body, 400);
			}
			await t.req(boss, 'PATCH', '/api/admin/claude', { ...session, raw: '{', status: 400 });
			await t.req(boss, 'GET', '/api/admin/claude', session);
		});
	},
	options
);

scenario(
	'claude access of one user',
	async (t) => {
		await withCleanGlobals(t, async () => {
			const boss = await admin(t);
			const user = await t.user({ empty: true });
			await addModel(t, 'acme/one');
			await addModel(t, 'acme/two');
			await addModel(t, 'acme/off', { enabled: false });
			const patch = (body: unknown, status?: number, id = user.id) =>
				t.req(boss, 'PATCH', `/api/admin/users/${id}/claude-access`, { ...session, body, status });
			await patch({ enabled: false });
			await patch({ note: '   ' });
			await patch({ fallbackModels: [] });
			await patch({ fallbackModels: ['claude-opus-5-5'] }, 400);
			await patch({ model: null, fallbackModels: ['claude-opus-5-5'] }, 400);
			await patch({ taskFallbackModels: ['claude-opus-5-5'] }, 400);
			await patch({ enabled: true, monthlyBudgetUsd: 12.5, note: '  hi  ' });
			await patch({ enabled: true });
			await patch({
				model: 'openrouter:acme/one',
				fallbackModels: ['claude-opus-5-5', 'openrouter:acme/one', 'claude-opus-5-5']
			});
			await patch({ model: 'claude-opus-5-5' });
			await patch({ model: 'openrouter:acme/off' }, 400);
			await patch({ fallbackModels: ['openrouter:acme/missing'] }, 400);
			await patch({ taskModel: 'openrouter:acme/two', taskFallbackModels: ['claude-haiku-5-5'] });
			await t.sql(`UPDATE ai_models SET enabled = false`);
			await patch({ note: 'still fine', monthlyBudgetUsd: 0 });
			await patch({ fallbackModels: ['openrouter:acme/two'] });
			await patch({ monthlyBudgetUsd: null, note: null });
			await patch({ taskModel: null });
			await patch({ model: null });
			await patch({ enabled: false });
			await patch({ enabled: true, monthlyBudgetUsd: 1000 });
			for (const body of [
				{},
				{ enabled: null },
				{ monthlyBudgetUsd: -1 },
				{ monthlyBudgetUsd: 1000.01 },
				{ monthlyBudgetUsd: 1.001 },
				{ monthlyBudgetUsd: '5' },
				{ note: 'x'.repeat(501) },
				{ model: 'gpt-5' },
				{ model: 'openrouter:acme/one:online' },
				{ fallbackModels: Array(5).fill('claude-opus-5-5') }
			]) {
				await patch(body, 400);
			}
			await patch({ enabled: true }, 400, 'nope');
			await patch({ enabled: true }, 404, t.id('missing'));
			await t.req(boss, 'GET', `/api/admin/users/${user.id}`, session);
		});
	},
	options
);
