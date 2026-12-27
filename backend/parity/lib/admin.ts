import type { Scenario, User } from './scenario';

export const ADMIN_PROFILE = {
	name: 'admin',
	env: {
		ANTHROPIC_API_KEY: 'sk-ant-parity',
		OPENROUTER_API_KEY: 'sk-or-parity',
		CLAUDE_MODEL: 'claude-opus-5-5',
		CLAUDE_GLOBAL_MONTHLY_BUDGET_USD: '123.45',
		CLAUDE_DEFAULT_USER_BUDGET_USD: '7.5'
	}
};

export const GLOBALS = ['ai_models', 'app_settings', 'admin_audit_log'];

/** Admin changes are global; every admin scenario starts and ends without any. */
export async function withCleanGlobals(t: Scenario, run: () => Promise<void>) {
	const clean = async () => {
		for (const table of GLOBALS) await t.sql(`DELETE FROM ${table}`);
	};
	await clean();
	try {
		await run();
		await t.compareRows(GLOBALS);
	} finally {
		await clean();
	}
}

export async function addModel(t: Scenario, slug: string, values: Record<string, unknown> = {}) {
	const row = {
		id: `openrouter:${slug}`,
		provider: 'openrouter',
		provider_model: slug,
		label: slug,
		input_usd_per_mtok: 1,
		output_usd_per_mtok: 2,
		cache_read_usd_per_mtok: 0.1,
		cache_write_usd_per_mtok: 1.25,
		context_length: 200000,
		supports_tools: true,
		supports_images: true,
		prices_updated_at: '2026-03-01T10:00:00.123Z',
		created_at: '2026-03-01T10:00:00.123Z',
		updated_at: '2026-03-01T10:00:00.123456Z',
		...values
	};
	const keys = Object.keys(row);
	await t.sql(
		`INSERT INTO ai_models (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
		Object.values(row)
	);
	return row.id;
}

export const admin = async (t: Scenario): Promise<User> => {
	const user = await t.user({ empty: true, admin: true });
	await t.sql(`UPDATE users SET email = 'admin@parity.test', name = 'Admin' WHERE id = $1`, [
		user.id
	]);
	return user;
};

const FUZZ_SLUGS = ['acme/one', 'acme/two', 'acme/new'];

/** What the random requests on /api/admin need: models, OpenRouter and fitting values. */
export async function adminFuzz(t: Scenario, users: User[]) {
	const models = await Promise.all([addModel(t, 'acme/one'), addModel(t, 'acme/two')]);
	t.mock('openrouter.ai', () => ({
		json: {
			data: FUZZ_SLUGS.map((id) => ({
				id,
				context_length: 200000,
				pricing: { prompt: '0.000001', completion: '0.000002' },
				supported_parameters: ['tools']
			}))
		}
	}));
	const listed = [...models, 'openrouter:acme/new', 'claude-opus-5-5', 'claude-sonnet-5-5', 'gpt'];
	return {
		adminId: users.map((user) => user.id),
		id: [...models, 'openrouter:acme/new'],
		slug: FUZZ_SLUGS,
		model: listed,
		taskModel: listed,
		fallbackModels: listed,
		taskFallbackModels: listed,
		defaultModels: listed
	};
}
