import type { Scenario, User } from './scenario';
import type { Side } from './config';
import type { UpstreamReply } from './upstream';

export const CLAUDE_HOST = 'api.anthropic.com';

/** A server that calls the Messages API, faked by the scenario. */
export const CLAUDE_PROFILE = {
	name: 'claude',
	env: {
		ANTHROPIC_API_KEY: 'sk-ant-parity',
		CLAUDE_MODEL: 'claude-opus-5-5',
		CLAUDE_MAX_ITERATIONS: '6',
		CLAUDE_GLOBAL_MONTHLY_BUDGET_USD: '10000',
		CLAUDE_DEFAULT_USER_BUDGET_USD: '50'
	}
};

export type Block = Record<string, unknown>;

/** A request to the Messages API, as the fake reads it. */
export type ModelRequest = {
	model: string;
	max_tokens: number;
	system: { text: string }[];
	tools: { name?: string; type?: string }[];
	messages: { role: string; content: any }[];
	container?: string;
};

export type Turn =
	| Block[]
	| { content?: Block[]; stop?: string; model?: string; container?: string }
	| { error: number; type?: string; message?: string; headers?: Record<string, string> }
	| { raw: UpstreamReply }
	| ((request: ModelRequest, side: Side) => Turn | Promise<Turn>);

export const text = (value: string): Block => ({ type: 'text', text: value });
export const thinking = (): Block => ({ type: 'thinking', thinking: 'hm', signature: 'sig' });
export const use = (name: string, input: unknown, id?: string): Block => ({
	type: 'tool_use',
	id,
	name,
	input
});

/** The tool results of the last message, parsed. */
export const results = (request: ModelRequest): any[] => {
	const content = request.messages.at(-1)?.content;
	if (!Array.isArray(content)) return [];
	return content
		.filter((block) => block.type === 'tool_result')
		.map((block) =>
			block.content.startsWith('{') && block.content.endsWith('}')
				? JSON.parse(block.content)
				: block.content
		);
};

export const answer = async (
	turn: Turn,
	request: ModelRequest,
	side: Side,
	n: number
): Promise<UpstreamReply> => {
	if (typeof turn === 'function') return answer(await turn(request, side), request, side, n);
	if (!Array.isArray(turn)) {
		if ('raw' in turn) return turn.raw;
		if ('error' in turn) {
			return {
				status: turn.error,
				headers: { 'x-should-retry': 'false', ...turn.headers },
				json: {
					type: 'error',
					error: { type: turn.type ?? 'api_error', message: turn.message ?? 'failed' }
				}
			};
		}
	}
	const reply = Array.isArray(turn) ? { content: turn } : turn;
	const content = (reply.content ?? []).map((block, i) =>
		block.type === 'tool_use' && block.id === undefined
			? { ...block, id: `toolu_${n}_${i}` }
			: block
	);
	return {
		json: {
			id: `msg_${n}`,
			type: 'message',
			role: 'assistant',
			model: reply.model ?? request.model,
			content,
			stop_reason:
				reply.stop ?? (content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn'),
			stop_sequence: null,
			...(reply.container ? { container: { id: reply.container, expires_at: null } } : {}),
			usage: {
				input_tokens: 1000,
				output_tokens: 200,
				cache_creation_input_tokens: 0,
				cache_read_input_tokens: 0
			}
		}
	};
};

/**
 * Fakes the model for a serial scenario. Each conversation is a list of turns, chosen
 * by a marker in its first message; each server gets the turns of a conversation in
 * order, and a request past the last one is refused.
 */
export function conversations(t: Scenario, scripts: Record<string, Turn[]>) {
	const counts = new Map<string, number>();
	t.mock(CLAUDE_HOST, (call) => {
		const request = JSON.parse(Buffer.from(call.body, 'latin1').toString('utf8')) as ModelRequest;
		const first = JSON.stringify(request.messages[0]);
		const key = Object.keys(scripts).find((marker) => first.includes(marker)) ?? '';
		const n = counts.get(`${call.side} ${key}`) ?? 0;
		counts.set(`${call.side} ${key}`, n + 1);
		const turn = scripts[key]?.[n];
		return answer(turn ?? { error: 400, message: 'unscripted' }, request, call.side, n);
	});
}

/** One task of a user, run to the end. Returns the answer that created it. */
export async function runTask(
	t: Scenario,
	user: User,
	description: string,
	body: Record<string, unknown> = {},
	count = 1
) {
	const made = await t.req(user, 'POST', '/api/ai-tasks', {
		body: { description, date: '2026-03-10', ...body },
		status: 201
	});
	await settled(t, user, count);
	await t.req(user, 'GET', '/api/ai-tasks', { note: description });
	return made;
}

export const done = (summary = 'Logged it.') => [
	use('complete_ai_task', { resultSummary: summary })
];

/** A user whose tasks the server processes, with access to the model. */
export async function claudeUser(
	t: Scenario,
	options: { autoLog?: boolean; empty?: boolean; access?: boolean; locale?: string } = {}
) {
	const user = await t.user({ empty: options.empty });
	await t.sql(
		`INSERT INTO app_settings (key, value) VALUES ('claude_enabled', 'true')
		 ON CONFLICT (key) DO UPDATE SET value = 'true'`
	);
	await t.sql(
		`INSERT INTO user_preferences (user_id, ai_task_processor, ai_task_auto_log)
		 VALUES ($1, 'claude', $2)
		 ON CONFLICT (user_id) DO UPDATE SET ai_task_processor = 'claude', ai_task_auto_log = $2`,
		[user.id, options.autoLog ?? false]
	);
	if (options.access !== false) {
		await t.sql(`INSERT INTO claude_access (id, user_id, enabled) VALUES ($1, $2, true)`, [
			t.id(`access-${user.id}`),
			user.id
		]);
	}
	if (options.locale) {
		await t.sql(`UPDATE users SET locale = $2 WHERE id = $1`, [user.id, options.locale]);
	}
	return user;
}

/** Waits until no run or correction of the user is queued or running. */
export const settled = (t: Scenario, user: User, count = 1) =>
	t.until(
		'the processor settles',
		`SELECT 1 WHERE (SELECT count(*) FROM claude_task_runs WHERE user_id = $1) >= $2
		 AND NOT EXISTS (SELECT 1 FROM claude_task_runs WHERE user_id = $1 AND state IN ('queued', 'running'))
		 AND NOT EXISTS (SELECT 1 FROM claude_task_corrections WHERE user_id = $1 AND state IN ('queued', 'running'))`,
		[user.id, count]
	);

/** A turn that waits until both servers asked for it and the scenario lets it go. */
export const hold = (turn: Turn) => {
	const arrived = Promise.withResolvers<void>();
	const go = Promise.withResolvers<void>();
	let asked = 0;
	return {
		turn: async () => {
			if (++asked === 2) arrived.resolve();
			await go.promise;
			return turn;
		},
		arrived: arrived.promise,
		release: () => go.resolve()
	};
};

export const asked = async (t: Scenario, what: string, arrived: Promise<void>) => {
	const timer = Promise.withResolvers<boolean>();
	const timeout = setTimeout(() => timer.resolve(false), 8000);
	if (!(await Promise.race([arrived.then(() => true), timer.promise]))) {
		t.diffs.push(`${what}: the model was not asked`);
	}
	clearTimeout(timeout);
};
