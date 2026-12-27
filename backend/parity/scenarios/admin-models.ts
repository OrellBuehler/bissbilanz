import { ADMIN_PROFILE, addModel, admin, withCleanGlobals } from '../lib/admin';
import { scenario } from '../lib/scenario';

const options = { serial: true, profile: ADMIN_PROFILE };
const session = { as: 'session' as const };

const record = (id: string, extra: Record<string, unknown> = {}) => ({
	id,
	canonical_slug: `${id}-20260101`,
	name: `  Name of ${id} `,
	context_length: 200000,
	architecture: { input_modalities: ['text', 'image'] },
	pricing: {
		prompt: '0.000001',
		completion: '0.000004',
		input_cache_read: '0.0000001',
		input_cache_write: '-1'
	},
	top_provider: { context_length: 180000, max_completion_tokens: 32000 },
	supported_parameters: ['tools', 'reasoning_effort'],
	endpoints: ['/api/v1/messages'],
	...extra
});

const priced = (pricing: Record<string, unknown>) => ({
	pricing: { prompt: 0.000002, completion: '0.000008', ...pricing }
});

const listed = [
	record('acme/full'),
	record('acme/long', {
		...priced({
			input_cache_read: '',
			overrides: [{ min_prompt_tokens: 100000, prompt: '0.000004', completion: null }]
		}),
		name: '   ',
		top_provider: null,
		architecture: null,
		endpoints: null,
		supported_parameters: ['tools']
	}),
	record('acme/bare', {
		canonical_slug: null,
		name: null,
		...priced({ input_cache_write: '1e-6', request: '0', overrides: [] }),
		top_provider: { context_length: null, max_completion_tokens: 0 },
		architecture: {}
	}),
	record('acme/free', { pricing: { prompt: '-1', completion: '-1' } }),
	record('acme/unpriced', { pricing: { prompt: 'nan', completion: '1' } }),
	record('acme/fee', priced({ request: '0.01' })),
	record('acme/notools', { supported_parameters: null }),
	record('acme/chatonly', { endpoints: ['/api/v1/chat/completions'] }),
	record('acme/small', { context_length: 8000 }),
	record('acme/nowindow', { context_length: null, top_provider: {} }),
	record('acme/timed', priced({ overrides: [{ utc_start: '10:00', prompt: '1' }] })),
	record('acme/tiers', priced({ overrides: [{ min_prompt_tokens: 1 }, { min_prompt_tokens: 2 }] })),
	record('acme/nothreshold', priced({ overrides: [{ prompt: '0.000001' }] })),
	record('acme/halfthreshold', priced({ overrides: [{ min_prompt_tokens: 1.5 }] })),
	record('acme/broken', { context_length: '200000' }),
	record('acme/nopricing', { pricing: null })
];

scenario(
	'add models from openrouter',
	async (t) => {
		await withCleanGlobals(t, async () => {
			const boss = await admin(t);
			t.mock('openrouter.ai', () => ({ json: { data: [null, 'x', ...listed] } }));
			const add = (slug: unknown, status?: number) =>
				t.req(boss, 'POST', '/api/admin/ai-models', { ...session, body: { slug }, status });
			await add('acme/full', 201);
			await add('  acme/long  ', 201);
			await add('acme/bare-20260101', 400);
			await add('acme/bare', 201);
			await add('acme/full-20260101', 409);
			await add('acme/missing', 400);
			for (const slug of [
				'free',
				'unpriced',
				'fee',
				'notools',
				'chatonly',
				'small',
				'nowindow',
				'timed',
				'tiers',
				'nothreshold',
				'halfthreshold'
			]) {
				await add(`acme/${slug}`, 400);
			}
			await add('acme/broken', 502);
			await add('acme/nopricing', 502);
			for (const slug of [
				'',
				'Acme/Full',
				'acme/full:online',
				'acme',
				5,
				null,
				`a/${'b'.repeat(200)}`
			]) {
				await add(slug, 400);
			}
			await t.req(boss, 'GET', '/api/admin/ai-models', session);
			t.upstreamCalls();
		});
	},
	options
);

scenario(
	'openrouter failures and pages',
	async (t) => {
		await withCleanGlobals(t, async () => {
			const boss = await admin(t);
			const replies = [
				{ status: 500, json: { error: 'no' } },
				{ status: 401, json: {} },
				{ status: 200, body: 'not json' },
				{ status: 200, json: { data: {} } },
				{ status: 200, json: [] },
				{ drop: true },
				{ status: 201, json: { data: [record('acme/full')] } }
			];
			const next = { ts: 0, go: 0 };
			const filler = Array.from({ length: 1000 }, (_, i) => ({ id: `filler/${i}` }));
			t.mock('openrouter.ai', (call) => {
				if (next[call.side] < replies.length) return replies[next[call.side]++]!;
				const offset = Number(new URL(call.path, 'http://x').searchParams.get('offset'));
				return { json: { data: offset < 2000 ? filler : [record('acme/deep')] } };
			});
			for (let i = 0; i < replies.length; i++) {
				await t.req(boss, 'POST', '/api/admin/ai-models', {
					...session,
					body: { slug: 'acme/full' },
					status: i === replies.length - 1 ? 201 : 502
				});
			}
			await t.req(boss, 'POST', '/api/admin/ai-models', {
				...session,
				body: { slug: 'acme/deep' }
			});
			t.upstreamCalls();
		});
	},
	options
);

scenario(
	'update, refresh and delete a model',
	async (t) => {
		await withCleanGlobals(t, async () => {
			const boss = await admin(t);
			const a = await t.user({ empty: true });
			const b = await t.user({ empty: true });
			let records = [record('acme/full'), record('acme/other')];
			t.mock('openrouter.ai', () => ({ json: { data: records } }));
			const one = await addModel(t, 'acme/full', {
				long_prompt_above_tokens: 1000,
				long_input_usd_per_mtok: 2,
				long_output_usd_per_mtok: 3,
				long_cache_read_usd_per_mtok: 4,
				long_cache_write_usd_per_mtok: 5,
				max_output_tokens: 100
			});
			const two = await addModel(t, 'acme/other', { label: 'Other' });
			const gone = await addModel(t, 'acme/gone', { long_prompt_above_tokens: 5 });
			await t.req(boss, 'GET', '/api/admin/ai-models', session);
			const patch = (body: unknown, status?: number) =>
				t.req(boss, 'PATCH', '/api/admin/ai-models', { ...session, body, status });
			await patch({ id: one, label: 'acme/full' });
			await patch({ id: one, enabled: true, inputUsdPerMtok: 1 });
			await patch({ id: one, label: '  Renamed  ' });
			await patch({ id: one, inputUsdPerMtok: 3.1234567, cacheWriteUsdPerMtok: 0 });
			await patch({ id: one, outputUsdPerMtok: 10000, cacheReadUsdPerMtok: 1e-7 });
			await patch({ id: one, enabled: false });
			await patch({ id: one, enabled: true });
			await t.sql(
				`INSERT INTO claude_access (user_id, enabled, model, fallback_models, task_model, task_fallback_models, updated_at)
				 VALUES ($1, true, $3, ARRAY[$4]::text[], NULL, ARRAY[]::text[], now()), ($2, false, NULL, ARRAY[]::text[], $3, ARRAY[$4, $3]::text[], now())`,
				[a.id, b.id, one, two]
			);
			await t.sql(
				`INSERT INTO app_settings (key, value) VALUES ('claude_default_models', $1::text::jsonb)`,
				[JSON.stringify([two])]
			);
			await t.req(boss, 'GET', '/api/admin/ai-models', session);
			await patch({ id: one, enabled: false });
			await patch({ id: two, enabled: false }, 409);
			await patch({ id: two, label: 'Still default' });
			await patch({ id: 'openrouter:acme/missing', enabled: true }, 404);
			for (const body of [
				{},
				{ id: one },
				{ id: 'claude-opus-4-8', enabled: true },
				{ id: one, label: '  ' },
				{ id: one, label: 'x'.repeat(121) },
				{ id: one, inputUsdPerMtok: -1 },
				{ id: one, inputUsdPerMtok: 10001 },
				{ id: one, inputUsdPerMtok: '1' },
				{ id: one, enabled: 1 }
			]) {
				await patch(body, 400);
			}

			const refresh = (id: unknown, status?: number) =>
				t.req(boss, 'POST', '/api/admin/ai-models/refresh', { ...session, body: { id }, status });
			await refresh(one);
			await refresh(two);
			await refresh(gone, 409);
			await refresh('openrouter:acme/missing', 404);
			await refresh('nope', 400);
			records = [record('acme/full', { supported_parameters: [] })];
			await refresh(one, 409);
			records = [record('acme/full', { context_length: 'x' })];
			await refresh(one, 502);

			const remove = (id: string | undefined, status?: number) =>
				t.req(boss, 'DELETE', '/api/admin/ai-models', { ...session, query: { id }, status });
			await remove(undefined, 400);
			await remove('nope', 400);
			await remove('openrouter:acme/missing', 404);
			await remove(two, 409);
			await remove(one, 409);
			await t.sql(
				`UPDATE claude_access SET model = NULL, task_model = NULL, task_fallback_models = ARRAY[]::text[] WHERE user_id = $1`,
				[b.id]
			);
			await remove(one, 409);
			await t.sql(`DELETE FROM claude_access WHERE user_id IN ($1, $2)`, [a.id, b.id]);
			await remove(one, 204);
			await remove(one, 404);
			await remove(gone, 204);
			await t.req(boss, 'GET', '/api/admin/ai-models', session);
			t.upstreamCalls();
		});
	},
	options
);
