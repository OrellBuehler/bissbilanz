import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../../helpers/mock-db';

const h = vi.hoisted(() => ({
	claimRun: vi.fn(),
	heartbeat: vi.fn(),
	listLoggedLedger: vi.fn(),
	supersedeIfProcessorChanged: vi.fn(),
	dismissRun: vi.fn(),
	dismissUnreadablePhotos: vi.fn(),
	retryOrDismissRun: vi.fn(),
	stopOrBlockRun: vi.fn(),
	supersedeRun: vi.fn(),
	supersedeOrStopRun: vi.fn(),
	requeueRun: vi.fn(),
	runTaskTool: vi.fn(),
	callClaude: vi.fn(),
	assertClaudeAllowed: vi.fn(),
	getAiTask: vi.fn(),
	listMealTypes: vi.fn(),
	getUserTimeZone: vi.fn(),
	loadTaskPhotos: vi.fn(),
	captureException: vi.fn(),
	captureMessage: vi.fn(),
	loggerInfo: vi.fn(),
	config: {
		model: 'claude-sonnet-5-5',
		maxIterations: 5,
		maxWebSearches: 3,
		maxWebFetches: 3,
		configured: true
	},
	fdc: { configured: false }
}));

const { db, queueResults, reset, getCalls } = createMockDB();

vi.mock('@sentry/sveltekit', () => ({
	captureException: h.captureException,
	captureMessage: h.captureMessage,
	addBreadcrumb: vi.fn(),
	logger: { info: h.loggerInfo }
}));
vi.mock('$lib/server/db', () => ({ getDB: () => db }));
vi.mock('$lib/server/claude/tasks/runs', () => ({
	MAX_FAILURES: 3,
	claimRun: h.claimRun,
	heartbeat: h.heartbeat,
	listLoggedLedger: h.listLoggedLedger,
	supersedeIfProcessorChanged: h.supersedeIfProcessorChanged
}));
vi.mock('$lib/server/claude/tasks/outcomes', () => ({
	dismissRun: h.dismissRun,
	dismissUnreadablePhotos: h.dismissUnreadablePhotos,
	retryOrDismissRun: h.retryOrDismissRun,
	stopOrBlockRun: h.stopOrBlockRun,
	supersedeRun: h.supersedeRun,
	supersedeOrStopRun: h.supersedeOrStopRun,
	requeueRun: h.requeueRun
}));
vi.mock('$lib/server/claude/tasks/tools', () => ({
	taskTools: (database: boolean, createFoods = true) => [
		...(database ? [{ name: 'search_nutrient_database' }] : []),
		{ name: createFoods ? 'create_food' : 'tool-without-create' }
	],
	isTerminalTool: (name: string) => name === 'complete_ai_task' || name === 'dismiss_ai_task',
	runTaskTool: h.runTaskTool
}));
vi.mock('$lib/server/claude/call', () => ({ callClaude: h.callClaude }));
vi.mock('$lib/server/claude/config', () => ({
	claudeConfig: () => h.config
}));
vi.mock('$lib/server/claude/capability', () => ({ assertClaudeAllowed: h.assertClaudeAllowed }));
vi.mock('$lib/server/ai-tasks', () => ({ getAiTask: h.getAiTask }));
vi.mock('$lib/server/meal-types', () => ({ listMealTypes: h.listMealTypes }));
vi.mock('$lib/server/preferences', () => ({ getUserTimeZone: h.getUserTimeZone }));
vi.mock('$lib/server/claude/tasks/photos', () => ({ loadTaskPhotos: h.loadTaskPhotos }));
vi.mock('$lib/server/fooddata-central', () => ({ isFdcConfigured: () => h.fdc.configured }));

const { processTask } = await import('$lib/server/claude/tasks/processor');
const { resetPausesForTests } = await import('$lib/server/claude/fallback');
const errors = await import('$lib/server/claude/errors');
const { CLAUDE_MODELS, isWebFetchAccepted, isWebFetchRejected, resetWebFetchForTests } =
	await import('$lib/server/claude/models');
const { historyForSwitch } = await import('$lib/server/claude/tasks/loop');
const { claudeAccess } = await import('$lib/server/schema');

const TASK_ID = 'task-1';
const USER_ID = 'user-1';
const run = (overrides: Record<string, unknown> = {}) => ({
	taskId: TASK_ID,
	userId: USER_ID,
	attempt: 1,
	failures: 0,
	mode: 'auto_log',
	...overrides
});
const task = (overrides: Record<string, unknown> = {}) => ({
	id: TASK_ID,
	status: 'pending',
	description: 'eggs',
	date: '2026-10-12',
	mealType: 'Breakfast',
	eatenAt: null,
	photoUrls: ['/uploads/a.webp'],
	...overrides
});
const response = (stopReason: string, content: Record<string, unknown>[] = []) => ({
	stop_reason: stopReason,
	content
});
const toolUse = (id = 'toolu_1', name = 'search_foods') => ({
	type: 'tool_use',
	id,
	name,
	input: { query: 'x' }
});

const options = () => ({ signal: new AbortController().signal, instanceId: 'inst' });
const fence = { taskId: TASK_ID, instance: 'inst', attempt: 1 };

beforeEach(() => {
	reset();
	h.config.maxWebSearches = 3;
	h.config.maxWebFetches = 3;
	h.fdc.configured = false;
	resetWebFetchForTests();
	resetPausesForTests();
	for (const fn of Object.values(h)) if (typeof fn === 'function') fn.mockReset();
	queueResults([[{ locale: 'de' }], [{ autoLog: true }]]);
	h.claimRun.mockResolvedValue(run());
	h.heartbeat.mockResolvedValue(true);
	h.listLoggedLedger.mockResolvedValue([]);
	h.getAiTask.mockResolvedValue(task());
	h.listMealTypes.mockResolvedValue([{ name: 'Brunch' }]);
	h.getUserTimeZone.mockResolvedValue('Europe/Zurich');
	h.loadTaskPhotos.mockResolvedValue(['PHOTO', null]);
	h.assertClaudeAllowed.mockResolvedValue(undefined);
	h.runTaskTool.mockResolvedValue({ content: '{"ok":true}', isError: false });
});

describe('claiming', () => {
	test('stops when the run was not claimable and supersedes if the processor changed', async () => {
		h.claimRun.mockResolvedValue(undefined);
		await processTask(TASK_ID, options());
		expect(h.supersedeIfProcessorChanged).toHaveBeenCalledWith(TASK_ID);
		expect(h.callClaude).not.toHaveBeenCalled();
	});

	test('dismisses without calling the API once failures are exhausted', async () => {
		h.claimRun.mockResolvedValue(run({ failures: 3 }));
		await processTask(TASK_ID, options());
		expect(h.dismissRun).toHaveBeenCalledWith(
			expect.objectContaining({ fence, locale: 'de' }),
			'claude_error',
			'lease_expired'
		);
		expect(h.callClaude).not.toHaveBeenCalled();
	});

	test('supersedes when the task is gone or no longer pending', async () => {
		h.getAiTask.mockResolvedValue(task({ status: 'completed' }));
		await processTask(TASK_ID, options());
		expect(h.supersedeRun).toHaveBeenCalledTimes(1);
		expect(h.callClaude).not.toHaveBeenCalled();
	});
});

describe('server tools', () => {
	const finish = () => {
		h.callClaude.mockResolvedValueOnce(
			response('tool_use', [toolUse('toolu_c', 'complete_ai_task')])
		);
		h.runTaskTool.mockResolvedValue({ content: '{}', isError: false, outcome: 'completed' });
	};
	const toolsOfFirstCall = () => h.callClaude.mock.calls[0]![0].params.tools;
	const webFetch = (type: string) => ({
		type,
		name: 'web_fetch',
		max_uses: 3,
		max_content_tokens: 10_000,
		url_sources: { client_tool_results: { type: 'none' } }
	});

	test("follows the user's assistant options in the tools and the system prompt", async () => {
		queueResults([
			[{ locale: 'de' }],
			[
				{
					autoLog: true,
					researchNutrients: false,
					webResearch: false,
					realServings: false,
					createFoods: false
				}
			]
		]);
		finish();
		await processTask(TASK_ID, options());
		const [call] = h.callClaude.mock.calls[0]!;
		expect(call.params.tools).toEqual([{ name: 'tool-without-create' }]);
		expect(call.params.system[0].text).toContain('switched off for this user');
	});

	test('logs how often each tool was used when the run ends', async () => {
		h.callClaude
			.mockResolvedValueOnce(
				response('tool_use', [
					{ type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: {} },
					toolUse('toolu_1', 'search_foods'),
					toolUse('toolu_2', 'search_foods')
				])
			)
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		h.runTaskTool.mockImplementation(async (name: string) =>
			name === 'complete_ai_task'
				? { content: '{}', isError: false, outcome: 'completed' }
				: { content: '{}', isError: false }
		);
		await processTask(TASK_ID, options());
		expect(h.loggerInfo).toHaveBeenCalledWith('Claude run finished', {
			feature: 'ai_task',
			taskId: TASK_ID,
			tools: JSON.stringify({ web_search: 1, search_foods: 2, complete_ai_task: 1 })
		});
	});

	test('a user without options gets every option on', async () => {
		finish();
		await processTask(TASK_ID, options());
		const [call] = h.callClaude.mock.calls[0]!;
		expect(call.params.tools.map((tool: { name: string }) => tool.name)).toEqual([
			'web_search',
			'web_fetch',
			'create_food'
		]);
		const system = call.params.system[0].text as string;
		expect(system).toContain('The user wants the vitamins and minerals');
		expect(system).toContain('A single-serve container is one serving');
	});

	test('puts the capped web search and web fetch in front of the task tools', async () => {
		finish();
		await processTask(TASK_ID, options());
		expect(toolsOfFirstCall()).toEqual([
			{ type: 'web_search_20260209', name: 'web_search', max_uses: 3 },
			webFetch('web_fetch_20260209'),
			{ name: 'create_food' }
		]);
	});

	test.each([
		[0, 0, []],
		[0, 3, ['web_fetch']],
		[3, 0, ['web_search']]
	])('with %s searches and %s fetches declares %j', async (searches, fetches, names) => {
		h.config.maxWebSearches = searches;
		h.config.maxWebFetches = fetches;
		finish();
		await processTask(TASK_ID, options());
		expect(toolsOfFirstCall().map((tool: { name: string }) => tool.name)).toEqual([
			...names,
			'create_food'
		]);
	});

	test('gives Haiku 5.5 the basic web search and no web fetch', async () => {
		queueResults([[{ locale: 'de' }], [{ autoLog: true }], [{ model: 'claude-haiku-5-5' }]]);
		finish();
		await processTask(TASK_ID, options());
		expect(toolsOfFirstCall()).toEqual([
			{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 },
			{ name: 'create_food' }
		]);
	});

	test('hands the task tools the run signal and a fresh record list', async () => {
		h.callClaude
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_a')]))
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		h.runTaskTool
			.mockResolvedValueOnce({ content: 'one', isError: false })
			.mockResolvedValueOnce({ content: '{}', isError: false, outcome: 'completed' });
		await processTask(TASK_ID, options());
		const ctx = h.runTaskTool.mock.calls[0]![2];
		expect(ctx.signal).toBeInstanceOf(AbortSignal);
		expect(ctx.nutrientRecords).toEqual(new Set());
	});

	test('declares the nutrient database tools only when FoodData Central is configured', async () => {
		finish();
		await processTask(TASK_ID, options());
		expect(toolsOfFirstCall().at(-2).name).toBe('web_fetch');
		reset();
		queueResults([[{ locale: 'de' }], [{ autoLog: true }]]);
		h.fdc.configured = true;
		finish();
		await processTask(TASK_ID, options());
		expect(h.callClaude.mock.calls[1]![0].params.tools.slice(-2)).toEqual([
			{ name: 'search_nutrient_database' },
			{ name: 'create_food' }
		]);
	});

	test('passes the container of a response on to the following calls', async () => {
		h.callClaude
			.mockResolvedValueOnce({ ...response('pause_turn'), container: { id: 'container_1' } })
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_a')]))
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		h.runTaskTool
			.mockResolvedValueOnce({ content: 'one', isError: false })
			.mockResolvedValueOnce({ content: '{}', isError: false, outcome: 'completed' });
		await processTask(TASK_ID, options());
		const containers = h.callClaude.mock.calls.map((call) => call[0].params.container);
		expect(containers).toEqual([undefined, 'container_1', 'container_1']);
	});

	test('answers only the client tools when a fetch waits on them and keeps its late result', async () => {
		const pending = {
			type: 'server_tool_use',
			id: 'srvtoolu_1',
			name: 'web_fetch',
			input: { url: 'https://example.com/pear' }
		};
		const fetched = [
			{
				type: 'web_fetch_tool_result',
				tool_use_id: 'srvtoolu_1',
				content: {
					type: 'web_fetch_result',
					url: 'https://example.com/pear',
					content: {
						type: 'document',
						source: { type: 'text', media_type: 'text/plain', data: 'Vitamin C 4 mg' }
					},
					retrieved_at: '2026-11-12T10:00:00Z'
				}
			},
			toolUse('toolu_c', 'complete_ai_task')
		];
		h.callClaude
			.mockResolvedValueOnce(response('tool_use', [pending, toolUse('toolu_a')]))
			.mockResolvedValueOnce(response('tool_use', fetched))
			.mockResolvedValueOnce(response('refusal'));
		h.runTaskTool
			.mockResolvedValueOnce({ content: 'one', isError: false })
			.mockResolvedValueOnce({ content: '{"error":"bad"}', isError: true });
		await processTask(TASK_ID, options());
		const second = h.callClaude.mock.calls[1]![0].params.messages;
		expect(second[1]).toEqual({ role: 'assistant', content: [pending, toolUse('toolu_a')] });
		expect(second[2].content).toEqual([
			{
				type: 'tool_result',
				tool_use_id: 'toolu_a',
				content: 'one',
				cache_control: { type: 'ephemeral' }
			}
		]);
		const third = h.callClaude.mock.calls[2]![0].params.messages;
		expect(third[3]).toEqual({ role: 'assistant', content: fetched });
	});
});

describe('when the API rejects web fetch', () => {
	const rejected = () =>
		new errors.ClaudeApiError({ kind: 'invalid_request', status: 400, retryable: false });
	const toolNames = (call: number) =>
		h.callClaude.mock.calls[call]![0].params.tools.map((tool: { name: string }) => tool.name);
	const finished = () =>
		h.runTaskTool.mockResolvedValue({ content: '{}', isError: false, outcome: 'completed' });

	test('retries a rejected first call once without web fetch and keeps it off', async () => {
		h.callClaude
			.mockRejectedValueOnce(rejected())
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		finished();
		await processTask(TASK_ID, options());
		expect(toolNames(0)).toEqual(['web_search', 'web_fetch', 'create_food']);
		const expected = h.callClaude.mock.calls[0]![0].expectedRejection;
		expect(expected(rejected())).toBe(true);
		expect(
			expected(new errors.ClaudeApiError({ kind: 'auth', status: 401, retryable: false }))
		).toBe(false);
		expect(toolNames(1)).toEqual(['web_search', 'create_food']);
		expect(h.callClaude.mock.calls[1]![0].expectedRejection).toBeUndefined();
		expect(h.dismissRun).not.toHaveBeenCalled();
		expect(isWebFetchRejected()).toBe(true);
		expect(h.captureMessage).toHaveBeenCalledTimes(1);
		expect(h.captureMessage).toHaveBeenCalledWith(
			expect.stringContaining('web_fetch_20260209'),
			expect.objectContaining({ level: 'warning' })
		);

		reset();
		queueResults([[{ locale: 'de' }], [{ autoLog: true }]]);
		h.callClaude.mockResolvedValueOnce(
			response('tool_use', [toolUse('toolu_c', 'complete_ai_task')])
		);
		await processTask(TASK_ID, options());
		expect(toolNames(2)).toEqual(['web_search', 'create_food']);
		expect(h.captureMessage).toHaveBeenCalledTimes(1);
	});

	test('a later 400 does not disable fetch once a request with it was accepted', async () => {
		h.callClaude
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_a')]))
			.mockRejectedValueOnce(rejected());
		h.runTaskTool.mockResolvedValueOnce({ content: 'one', isError: false });
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(2);
		expect(h.callClaude.mock.calls[0]![0].expectedRejection).toBeTypeOf('function');
		expect(h.callClaude.mock.calls[1]![0].expectedRejection).toBeUndefined();
		expect(isWebFetchAccepted()).toBe(true);
		expect(isWebFetchRejected()).toBe(false);
		expect(h.dismissRun).toHaveBeenCalledWith(
			expect.anything(),
			'claude_error',
			'invalid_request 400'
		);

		reset();
		queueResults([[{ locale: 'de' }], [{ autoLog: true }]]);
		h.callClaude.mockRejectedValueOnce(rejected());
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(3);
		expect(toolNames(2)).toEqual(['web_search', 'web_fetch', 'create_food']);
		expect(h.captureMessage).not.toHaveBeenCalled();
	});

	test.each([
		['after pause_turn', { ...response('pause_turn'), container: { id: 'container_1' } }],
		[
			'with a pending server tool call',
			response('tool_use', [
				{
					type: 'server_tool_use',
					id: 'srvtoolu_1',
					name: 'web_fetch',
					input: { url: 'https://ex' }
				},
				toolUse('toolu_a')
			])
		]
	])('a continuation 400 %s is not retried without fetch', async (_label, first) => {
		h.callClaude.mockResolvedValueOnce(first).mockRejectedValueOnce(rejected());
		h.runTaskTool.mockResolvedValueOnce({ content: 'one', isError: false });
		h.assertClaudeAllowed.mockImplementation(async () => {
			resetWebFetchForTests();
		});
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(2);
		expect(toolNames(1)).toEqual(['web_search', 'web_fetch', 'create_food']);
		expect(h.callClaude.mock.calls[1]![0].expectedRejection).toBeUndefined();
		expect(isWebFetchRejected()).toBe(false);
	});

	test('behaves as before when the call fails without web fetch too', async () => {
		h.callClaude.mockRejectedValueOnce(rejected()).mockRejectedValueOnce(rejected());
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(2);
		expect(h.dismissRun).toHaveBeenCalledWith(
			expect.anything(),
			'claude_error',
			'invalid_request 400'
		);
		expect(isWebFetchRejected()).toBe(false);
		expect(h.captureMessage).not.toHaveBeenCalled();
	});

	test.each([
		[
			'a retryable failure',
			new errors.ClaudeApiError({ kind: 'server', status: 529, retryable: true })
		],
		[
			'a 404',
			new errors.ClaudeApiError({ kind: 'invalid_request', status: 404, retryable: false })
		],
		['an auth failure', new errors.ClaudeApiError({ kind: 'auth', status: 401, retryable: false })]
	])('does not retry %s', async (_label, error) => {
		h.callClaude.mockRejectedValueOnce(error);
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(1);
		expect(isWebFetchRejected()).toBe(false);
	});

	test('does not retry a rejected call that declared no web fetch', async () => {
		h.config.maxWebFetches = 0;
		h.callClaude.mockRejectedValueOnce(rejected());
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(1);
		expect(h.dismissRun).toHaveBeenCalledWith(
			expect.anything(),
			'claude_error',
			'invalid_request 400'
		);
	});
});

describe('limits', () => {
	test('refuses a sixth new food in one run', async () => {
		const creates = Array.from({ length: 6 }, (_, i) => toolUse(`toolu_${i}`, 'create_food'));
		h.callClaude
			.mockResolvedValueOnce(response('tool_use', creates))
			.mockResolvedValueOnce(response('refusal'));
		h.runTaskTool.mockImplementation(
			async (_name: string, _input: unknown, ctx: { createdFoods: Map<string, unknown> }) => {
				ctx.createdFoods.set(`food-${ctx.createdFoods.size}`, {});
				return { content: '{}', isError: false };
			}
		);
		await processTask(TASK_ID, options());
		expect(h.runTaskTool).toHaveBeenCalledTimes(5);
		const results = h.callClaude.mock.calls[1]![0].params.messages[2].content;
		expect(results[5]).toMatchObject({ tool_use_id: 'toolu_5', is_error: true });
		expect(results[5].content).toContain('Too many new foods');
	});

	test('re-sends the request when a reply is cut off inside a server tool call', async () => {
		const cutOff = [
			{ type: 'text', text: 'Looking it up' },
			{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_fetch', input: { url: 'https://ex' } }
		];
		h.callClaude
			.mockResolvedValueOnce(response('max_tokens', cutOff))
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		h.runTaskTool.mockResolvedValue({ content: '{}', isError: false, outcome: 'completed' });
		await processTask(TASK_ID, options());
		const [first, second] = h.callClaude.mock.calls.map((call) => call[0].params.messages);
		expect(second).toEqual(first);
		expect(second).toHaveLength(1);
		expect(h.dismissRun).not.toHaveBeenCalled();
	});

	test('gives up when the re-sent request is cut off the same way', async () => {
		const cutOff = [
			{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'x' } }
		];
		h.callClaude.mockResolvedValue(response('max_tokens', cutOff));
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(2);
		expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_incomplete');
	});

	test('discards a reply that broke a tool schema and re-sends the request', async () => {
		h.callClaude
			.mockResolvedValueOnce(
				response('schema_enforcement_failed', [toolUse('toolu_x', 'complete_ai_task')])
			)
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		h.runTaskTool.mockResolvedValue({ content: '{}', isError: false, outcome: 'completed' });
		await processTask(TASK_ID, options());
		const [first, second] = h.callClaude.mock.calls.map((call) => call[0].params.messages);
		expect(second).toEqual(first);
		expect(h.callClaude).toHaveBeenCalledTimes(2);
		expect(h.runTaskTool).toHaveBeenCalledTimes(1);
		expect(h.dismissRun).not.toHaveBeenCalled();
	});

	test('gives up when the re-sent request breaks the schema again', async () => {
		h.callClaude.mockResolvedValue(
			response('schema_enforcement_failed', [toolUse('toolu_x', 'complete_ai_task')])
		);
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(2);
		expect(h.runTaskTool).not.toHaveBeenCalled();
		expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_incomplete');
	});

	test('a cut-off retry does not use up the end-of-turn nudge', async () => {
		const cutOff = [
			{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'x' } }
		];
		h.callClaude
			.mockResolvedValueOnce(response('max_tokens', cutOff))
			.mockResolvedValueOnce(response('end_turn', [{ type: 'text', text: 'done' }]))
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		h.runTaskTool.mockResolvedValue({ content: '{}', isError: false, outcome: 'completed' });
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(3);
		expect(h.callClaude.mock.calls[2]![0].params.messages.at(-1).content[0].text).toContain(
			'not finished'
		);
		expect(h.dismissRun).not.toHaveBeenCalled();
	});

	test('a cut-off reply whose server tool calls all have results is nudged as before', async () => {
		const complete = [
			{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'x' } },
			{ type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] },
			{ type: 'text', text: 'long' }
		];
		h.callClaude
			.mockResolvedValueOnce(response('max_tokens', complete))
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		h.runTaskTool.mockResolvedValue({ content: '{}', isError: false, outcome: 'completed' });
		await processTask(TASK_ID, options());
		const messages = h.callClaude.mock.calls[1]![0].params.messages;
		expect(messages[1]).toEqual({ role: 'assistant', content: complete });
		expect(messages[2].content[0].text).toContain('cut off');
	});
});

describe('model', () => {
	const twoCalls = () => {
		h.callClaude
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_a')]))
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		h.runTaskTool
			.mockResolvedValueOnce({ content: 'one', isError: false })
			.mockResolvedValueOnce({ content: '{}', isError: false, outcome: 'completed' });
	};
	const models = () => h.callClaude.mock.calls.map((call) => call[0].model);
	const accessReads = () =>
		getCalls().filter((call) => call.method === 'from' && call.args[0] === claudeAccess);

	test('without a stored model every call uses the server default', async () => {
		twoCalls();
		await processTask(TASK_ID, options());
		expect(models()).toEqual(['claude-sonnet-5-5', 'claude-sonnet-5-5']);
	});

	test('the stored model is resolved once and used for every call of the run', async () => {
		queueResults([[{ locale: 'de' }], [{ autoLog: true }], [{ model: 'claude-opus-5-5' }]]);
		twoCalls();
		await processTask(TASK_ID, options());
		expect(models()).toEqual(['claude-opus-5-5', 'claude-opus-5-5']);
		expect(accessReads()).toHaveLength(1);
	});

	test('a stored model no longer in the list falls back to the default', async () => {
		queueResults([[{ locale: 'de' }], [{ autoLog: true }], [{ model: 'claude-fable-5-1' }]]);
		twoCalls();
		await processTask(TASK_ID, options());
		expect(models()).toEqual(['claude-sonnet-5-5', 'claude-sonnet-5-5']);
	});

	test.each(CLAUDE_MODELS.map((model) => model.id))(
		'a refusal from %s dismisses the task',
		async (model) => {
			queueResults([[{ locale: 'de' }], [{ autoLog: true }], [{ model }]]);
			h.callClaude.mockResolvedValueOnce(response('refusal'));
			await processTask(TASK_ID, options());
			expect(h.callClaude.mock.calls[0]![0].model).toBe(model);
			expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_refused');
		}
	);
});

describe('photos', () => {
	test('sends all ten photos in order as image blocks and reserves for each of them', async () => {
		const photos = Array.from({ length: 10 }, (_, index) => `PHOTO-${index}`);
		h.loadTaskPhotos.mockResolvedValue(photos);
		h.callClaude.mockResolvedValueOnce(
			response('tool_use', [toolUse('toolu_a', 'complete_ai_task')])
		);
		h.runTaskTool.mockResolvedValueOnce({
			content: '{"success":true}',
			isError: false,
			outcome: 'completed'
		});

		await processTask(TASK_ID, options());

		const first = h.callClaude.mock.calls[0]![0];
		expect(first.imageCount).toBe(10);
		const content = first.params.messages[0].content;
		expect(content.map((block: { type: string }) => block.type)).toEqual([
			...Array.from({ length: 10 }, () => 'image'),
			'text'
		]);
		expect(
			content.slice(0, 10).map((block: { source: { data: string } }) => block.source.data)
		).toEqual(photos);
		expect(content[10].text).toContain('Photos: 10 attached');
	});

	test('keeps the order of the photos that could be read and names the ones that could not', async () => {
		h.loadTaskPhotos.mockResolvedValue(['A', null, 'C', 'D', null, 'F', 'G', 'H', 'I', 'J']);
		h.callClaude.mockResolvedValueOnce(
			response('tool_use', [toolUse('toolu_a', 'complete_ai_task')])
		);
		h.runTaskTool.mockResolvedValueOnce({
			content: '{"success":true}',
			isError: false,
			outcome: 'completed'
		});

		await processTask(TASK_ID, options());

		const first = h.callClaude.mock.calls[0]![0];
		expect(first.imageCount).toBe(8);
		const content = first.params.messages[0].content;
		expect(
			content.slice(0, 8).map((block: { source: { data: string } }) => block.source.data)
		).toEqual(['A', 'C', 'D', 'F', 'G', 'H', 'I', 'J']);
		expect(content[8].text).toContain('Photos: 8 attached');
		expect(content[8].text).toContain('Photo 2 is unavailable.');
		expect(content[8].text).toContain('Photo 5 is unavailable.');
	});
});

describe('the loop', () => {
	test('sends the task, runs tools and ends on a terminal tool', async () => {
		h.getAiTask.mockResolvedValue(task({ mealType: null }));
		h.callClaude
			.mockResolvedValueOnce(
				response('tool_use', [{ type: 'thinking' }, toolUse('toolu_a'), toolUse('toolu_b')])
			)
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		h.runTaskTool
			.mockResolvedValueOnce({ content: 'one', isError: false })
			.mockResolvedValueOnce({ content: 'two', isError: true })
			.mockResolvedValueOnce({ content: '{"success":true}', isError: false, outcome: 'completed' });

		await processTask(TASK_ID, options());

		expect(h.callClaude).toHaveBeenCalledTimes(2);
		const first = h.callClaude.mock.calls[0]![0];
		expect(first).toMatchObject({
			userId: USER_ID,
			feature: 'ai_task',
			aiTaskId: TASK_ID,
			imageCount: 1
		});
		const userContent = first.params.messages[0].content;
		expect(userContent.map((block: { type: string }) => block.type)).toEqual(['image', 'text']);
		expect(userContent[1].text).toContain('Language: German');
		expect(userContent[1].text).toContain('Brunch');
		expect(userContent[1].cache_control).toEqual({ type: 'ephemeral' });
		const second = h.callClaude.mock.calls[1]![0].params.messages;
		expect(second).toHaveLength(3);
		expect(second[1]).toEqual({
			role: 'assistant',
			content: [{ type: 'thinking' }, toolUse('toolu_a'), toolUse('toolu_b')]
		});
		expect(second[2].content).toEqual([
			{ type: 'tool_result', tool_use_id: 'toolu_a', content: 'one' },
			{
				type: 'tool_result',
				tool_use_id: 'toolu_b',
				content: 'two',
				is_error: true,
				cache_control: { type: 'ephemeral' }
			}
		]);
		expect(second[0].content.at(-1)).not.toHaveProperty('cache_control');
		expect(h.dismissRun).not.toHaveBeenCalled();
		expect(h.retryOrDismissRun).not.toHaveBeenCalled();
	});

	test('review mode comes from the claimed run', async () => {
		h.claimRun.mockResolvedValue(run({ mode: 'review' }));
		h.callClaude.mockResolvedValueOnce(response('tool_use', [toolUse('t', 'dismiss_ai_task')]));
		h.runTaskTool.mockResolvedValue({ content: '{}', isError: false, outcome: 'dismissed' });
		await processTask(TASK_ID, options());
		expect(h.callClaude.mock.calls[0]![0].params.messages[0].content.at(-1).text).toContain(
			'Mode: REVIEW'
		);
		expect(h.runTaskTool.mock.calls[0]![2].mode).toBe('review');
	});

	test('derives the mode from the preference when the run has none', async () => {
		h.claimRun.mockResolvedValue(run({ mode: null }));
		queueResults([[{ locale: null }], [{ autoLog: false }]]);
		h.callClaude.mockResolvedValueOnce(response('refusal'));
		await processTask(TASK_ID, options());
		expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_refused');
	});

	test('dismisses a refusal before looking at the content', async () => {
		h.callClaude.mockResolvedValueOnce(response('refusal', [toolUse()]));
		await processTask(TASK_ID, options());
		expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_refused');
		expect(h.runTaskTool).not.toHaveBeenCalled();
	});

	test('re-gates before every call and before running tools', async () => {
		h.callClaude.mockResolvedValue(response('tool_use', [toolUse()]));
		h.callClaude.mockResolvedValueOnce(response('tool_use', [toolUse()]));
		h.assertClaudeAllowed
			.mockResolvedValueOnce(undefined)
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce(new errors.ClaudeGateError('user_budget_exhausted'));
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(1);
		expect(h.stopOrBlockRun).toHaveBeenCalledWith(
			expect.anything(),
			'auto_log',
			'user_budget_exhausted',
			null
		);
	});

	test('passes the reservation a budget gate refused on to the block', async () => {
		h.callClaude.mockRejectedValueOnce(
			new errors.ClaudeGateError('user_budget_exhausted', 1.570523)
		);
		await processTask(TASK_ID, options());
		expect(h.stopOrBlockRun).toHaveBeenCalledWith(
			expect.anything(),
			'auto_log',
			'user_budget_exhausted',
			1.570523
		);
	});

	test('supersedes when the task is resolved between calls', async () => {
		h.callClaude.mockResolvedValue(response('tool_use', [toolUse()]));
		h.getAiTask.mockResolvedValueOnce(task()).mockResolvedValueOnce(task({ status: 'dismissed' }));
		await processTask(TASK_ID, options());
		expect(h.supersedeRun).toHaveBeenCalledTimes(1);
		expect(h.runTaskTool).not.toHaveBeenCalled();
	});

	test('answers every tool call of a truncated reply with an error and executes none', async () => {
		h.callClaude
			.mockResolvedValueOnce(response('max_tokens', [toolUse('toolu_a'), toolUse('toolu_b')]))
			.mockResolvedValueOnce(response('end_turn'));
		await processTask(TASK_ID, options());
		const next = h.callClaude.mock.calls[1]![0].params.messages[2].content;
		expect(next).toHaveLength(2);
		expect(next[0]).toMatchObject({ tool_use_id: 'toolu_a', is_error: true });
		expect(next[0].content).toContain('cut off');
		expect(h.runTaskTool).not.toHaveBeenCalled();
		expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_incomplete');
	});

	test('nudges once with text for a truncated reply without tool calls', async () => {
		h.callClaude
			.mockResolvedValueOnce(response('max_tokens', [{ type: 'text', text: 'long' }]))
			.mockResolvedValueOnce(response('tool_use', [toolUse('t', 'dismiss_ai_task')]));
		h.runTaskTool.mockResolvedValue({ content: '{}', isError: false, outcome: 'dismissed' });
		await processTask(TASK_ID, options());
		const nudge = h.callClaude.mock.calls[1]![0].params.messages[2].content;
		expect(nudge).toEqual([
			expect.objectContaining({ type: 'text', text: expect.stringContaining('cut off') })
		]);
		expect(h.dismissRun).not.toHaveBeenCalled();
	});

	test('nudges once after end_turn and gives up the second time', async () => {
		h.callClaude.mockResolvedValue(response('end_turn', [{ type: 'text', text: 'done' }]));
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(2);
		expect(h.callClaude.mock.calls[1]![0].params.messages[2].content[0].text).toContain(
			'not finished'
		);
		expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_incomplete');
	});

	test.each(['stop_sequence', 'model_context_window_exceeded'])(
		'treats %s as unfinished',
		async (reason) => {
			h.callClaude.mockResolvedValueOnce(response(reason));
			await processTask(TASK_ID, options());
			expect(h.callClaude).toHaveBeenCalledTimes(1);
			expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_incomplete');
		}
	);

	test('continues a paused turn with the assistant content unchanged', async () => {
		const serverBlocks = [
			{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'skyr' } },
			{ type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] }
		];
		h.callClaude
			.mockResolvedValueOnce(response('pause_turn', serverBlocks))
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		h.runTaskTool.mockResolvedValue({ content: '{}', isError: false, outcome: 'completed' });
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(2);
		const messages = h.callClaude.mock.calls[1]![0].params.messages;
		expect(messages[1]).toEqual({ role: 'assistant', content: serverBlocks });
		expect(h.dismissRun).not.toHaveBeenCalled();
	});

	test('keeps server tool blocks next to tool_use blocks in the assistant message', async () => {
		const content = [
			{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'q' } },
			{ type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] },
			toolUse('toolu_a', 'search_foods')
		];
		h.callClaude
			.mockResolvedValueOnce(response('tool_use', content))
			.mockResolvedValueOnce(response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]));
		h.runTaskTool
			.mockResolvedValueOnce({ content: 'one', isError: false })
			.mockResolvedValueOnce({ content: '{}', isError: false, outcome: 'completed' });
		await processTask(TASK_ID, options());
		const messages = h.callClaude.mock.calls[1]![0].params.messages;
		expect(messages[1]).toEqual({ role: 'assistant', content });
		expect(messages[2].content).toHaveLength(1);
		expect(messages[2].content[0]).toMatchObject({ tool_use_id: 'toolu_a' });
	});

	test('treats tool_use without tool blocks as unfinished', async () => {
		h.callClaude.mockResolvedValueOnce(response('tool_use', [{ type: 'text', text: 'hm' }]));
		await processTask(TASK_ID, options());
		expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_incomplete');
	});

	test('answers a terminal tool with an error when an earlier call in the batch failed', async () => {
		h.callClaude
			.mockResolvedValueOnce(
				response('tool_use', [
					toolUse('toolu_a', 'log_food'),
					toolUse('toolu_b', 'complete_ai_task')
				])
			)
			.mockResolvedValueOnce(response('refusal'));
		h.runTaskTool.mockResolvedValueOnce({ content: '{"error":"bad"}', isError: true });
		await processTask(TASK_ID, options());
		expect(h.runTaskTool).toHaveBeenCalledTimes(1);
		const results = h.callClaude.mock.calls[1]![0].params.messages[2].content;
		expect(results[1]).toMatchObject({ tool_use_id: 'toolu_b', is_error: true });
		expect(results[1].content).toContain('Fix the failed call first');
	});

	test('caps the tool calls of one response', async () => {
		const blocks = Array.from({ length: 22 }, (_, i) => toolUse(`toolu_${i}`));
		h.callClaude
			.mockResolvedValueOnce(response('tool_use', blocks))
			.mockResolvedValueOnce(response('refusal'));
		await processTask(TASK_ID, options());
		expect(h.runTaskTool).toHaveBeenCalledTimes(20);
		const results = h.callClaude.mock.calls[1]![0].params.messages[2].content;
		expect(results).toHaveLength(22);
		expect(results[21]).toMatchObject({ is_error: true });
		expect(results[21].content).toContain('Too many tool calls');
	});

	test('caps log_food calls per run', async () => {
		const logs = Array.from({ length: 16 }, (_, i) => toolUse(`toolu_${i}`, 'log_food'));
		h.callClaude
			.mockResolvedValueOnce(response('tool_use', logs))
			.mockResolvedValueOnce(response('tool_use', logs))
			.mockResolvedValueOnce(response('refusal'));
		await processTask(TASK_ID, options());
		expect(h.runTaskTool).toHaveBeenCalledTimes(30);
		const results = h.callClaude.mock.calls[2]![0].params.messages[4].content;
		expect(results.slice(-2).every((block: { is_error?: boolean }) => block.is_error)).toBe(true);
		expect(results.at(-1).content).toContain('Too many log_food calls');
	});

	test('never appends an empty assistant turn', async () => {
		h.callClaude
			.mockResolvedValueOnce(response('end_turn', []))
			.mockResolvedValueOnce(response('refusal'));
		await processTask(TASK_ID, options());
		const messages = h.callClaude.mock.calls[1]![0].params.messages;
		expect(messages.map((message: { role: string }) => message.role)).toEqual(['user', 'user']);
		expect(messages[1].content[0].text).toContain('not finished');
	});

	test('stops after the iteration cap', async () => {
		h.callClaude.mockResolvedValue(response('tool_use', [toolUse()]));
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(5);
		expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_incomplete');
	});

	test('throws an abort between tools when the signal fired', async () => {
		const controller = new AbortController();
		h.callClaude.mockResolvedValueOnce(response('tool_use', [toolUse()]));
		controller.abort();
		h.assertClaudeAllowed.mockResolvedValue(undefined);
		const result = await processTask(TASK_ID, { signal: controller.signal, instanceId: 'inst' });
		expect(h.runTaskTool).not.toHaveBeenCalled();
		expect(h.requeueRun).toHaveBeenCalledTimes(1);
		expect(result).toBe('requeued');
	});
});

describe('failures', () => {
	const fail = async (error: unknown) => {
		h.callClaude.mockRejectedValueOnce(error);
		await processTask(TASK_ID, options());
	};

	test('a processor change supersedes the run unless entries were logged', async () => {
		await fail(new errors.ClaudeProcessorChangedError());
		expect(h.supersedeOrStopRun).toHaveBeenCalledWith(expect.anything(), 'auto_log');
	});

	test('a closed gate blocks or stops', async () => {
		await fail(new errors.ClaudeGateError('disabled'));
		expect(h.stopOrBlockRun).toHaveBeenCalledWith(expect.anything(), 'auto_log', 'disabled', null);
	});

	test('an abort reports the gate that closed', async () => {
		h.assertClaudeAllowed
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce(new errors.ClaudeGateError('no_access'));
		await fail(new errors.ClaudeAbortedError());
		expect(h.stopOrBlockRun).toHaveBeenCalledWith(expect.anything(), 'auto_log', 'no_access');
	});

	test('an abort caused by a processor change supersedes', async () => {
		h.assertClaudeAllowed
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce(new errors.ClaudeProcessorChangedError());
		await fail(new errors.ClaudeAbortedError());
		expect(h.supersedeOrStopRun).toHaveBeenCalledWith(expect.anything(), 'auto_log');
	});

	test('an abort with every gate open requeues the run instead of blocking it', async () => {
		h.callClaude.mockRejectedValueOnce(new errors.ClaudeAbortedError());
		await expect(processTask(TASK_ID, options())).resolves.toBe('requeued');
		expect(h.requeueRun).toHaveBeenCalledTimes(1);
		expect(h.stopOrBlockRun).not.toHaveBeenCalled();
		expect(h.retryOrDismissRun).not.toHaveBeenCalled();
	});

	test('an unexpected error while checking the gate after an abort surfaces', async () => {
		h.assertClaudeAllowed
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce(new Error('db down'));
		h.callClaude.mockRejectedValueOnce(new errors.ClaudeAbortedError());
		await expect(processTask(TASK_ID, options())).rejects.toThrow('db down');
	});

	test('retryable API errors go through the retry path with a sanitized detail', async () => {
		await fail(new errors.ClaudeApiError({ kind: 'rate_limited', status: 429, retryable: true }));
		expect(h.retryOrDismissRun).toHaveBeenCalledWith(expect.anything(), 0, 'rate_limited 429');
	});

	test('non-retryable API errors dismiss', async () => {
		await fail(new errors.ClaudeApiError({ kind: 'auth', retryable: false }));
		expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_error', 'auth');
	});

	test('unexpected errors are reported and count as a failed attempt', async () => {
		await fail(new TypeError('boom'));
		expect(h.captureException).toHaveBeenCalledWith(expect.any(TypeError), expect.anything());
		expect(h.retryOrDismissRun).toHaveBeenCalledWith(expect.anything(), 0, 'unexpected');
	});

	test('a lost lease during the failure handling is silent', async () => {
		h.stopOrBlockRun.mockRejectedValueOnce(new errors.LeaseLostError());
		await fail(new errors.ClaudeGateError('disabled'));
		expect(h.captureException).not.toHaveBeenCalled();
	});

	test('a lost lease inside the loop is silent', async () => {
		await fail(new errors.LeaseLostError());
		expect(h.retryOrDismissRun).not.toHaveBeenCalled();
		expect(h.dismissRun).not.toHaveBeenCalled();
	});

	test('other errors while handling a failure surface to the executor', async () => {
		h.stopOrBlockRun.mockRejectedValueOnce(new Error('db down'));
		h.callClaude.mockRejectedValueOnce(new errors.ClaudeGateError('disabled'));
		await expect(processTask(TASK_ID, options())).rejects.toThrow('db down');
	});
});

describe('heartbeat', () => {
	test('aborts the call and writes nothing when the lease is gone', async () => {
		h.heartbeat.mockResolvedValue(false);
		h.callClaude.mockImplementation(
			(call: { signal: AbortSignal }) =>
				new Promise((_resolve, reject) => {
					call.signal.addEventListener('abort', () => reject(new errors.ClaudeAbortedError()));
				})
		);
		await processTask(TASK_ID, { ...options(), heartbeatMs: 5 });
		expect(h.heartbeat).toHaveBeenCalledWith(fence);
		expect(h.stopOrBlockRun).not.toHaveBeenCalled();
		expect(h.retryOrDismissRun).not.toHaveBeenCalled();
	});

	test('reports a failing heartbeat and keeps working', async () => {
		h.heartbeat.mockRejectedValue(new Error('db blip'));
		h.callClaude.mockImplementation(async () => {
			await new Promise((resolve) => setTimeout(resolve, 40));
			return response('refusal');
		});
		await processTask(TASK_ID, { ...options(), heartbeatMs: 5 });
		expect(h.captureException).toHaveBeenCalledWith(expect.any(Error), expect.anything());
		expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_refused');
	});
});

describe('task model', () => {
	test('the task model of the access row runs the task when it is set', async () => {
		queueResults([
			[{ locale: 'de' }],
			[{ autoLog: true }],
			[{ model: 'claude-opus-5-5', taskModel: 'claude-haiku-5-5' }]
		]);
		h.callClaude.mockResolvedValueOnce(response('refusal'));
		await processTask(TASK_ID, options());
		expect(h.callClaude.mock.calls[0]![0].model).toBe('claude-haiku-5-5');
	});

	test('photos the model cannot read dismiss the task with that reason', async () => {
		h.callClaude.mockRejectedValueOnce(
			new errors.ClaudeApiError({
				kind: 'invalid_request',
				retryable: false,
				topic: 'images_unsupported'
			})
		);
		await processTask(TASK_ID, options());
		expect(h.dismissUnreadablePhotos).toHaveBeenCalledWith(
			expect.objectContaining({ taskId: TASK_ID })
		);
		expect(h.dismissRun).not.toHaveBeenCalled();
		expect(h.captureException).not.toHaveBeenCalled();
	});
});

describe('fallback models', () => {
	const failure = (
		kind: ConstructorParameters<typeof errors.ClaudeApiError>[0]['kind'],
		extra: Partial<ConstructorParameters<typeof errors.ClaudeApiError>[0]> = {}
	) => new errors.ClaudeApiError({ kind, retryable: kind === 'server', ...extra });
	const withModels = (access: Record<string, unknown>) =>
		queueResults([[{ locale: 'de' }], [{ autoLog: true }], [access]]);
	const requests = () => h.callClaude.mock.calls.map((call) => call[0]);
	const finish = () => response('tool_use', [toolUse('toolu_c', 'complete_ai_task')]);

	test('the task list is used in its order until one model answers', async () => {
		withModels({
			model: 'claude-opus-5-5',
			fallbackModels: ['claude-fable-5-2'],
			taskModel: 'claude-sonnet-5-5',
			taskFallbackModels: ['claude-haiku-5-5', 'claude-opus-5-5']
		});
		h.callClaude
			.mockRejectedValueOnce(failure('server', { status: 529 }))
			.mockRejectedValueOnce(failure('rate_limited', { status: 429 }))
			.mockResolvedValueOnce(finish());
		h.runTaskTool.mockResolvedValue({ content: '{}', isError: false, outcome: 'completed' });
		await processTask(TASK_ID, options());
		expect(requests().map((request) => request.model)).toEqual([
			'claude-sonnet-5-5',
			'claude-haiku-5-5',
			'claude-opus-5-5'
		]);
		expect(h.retryOrDismissRun).not.toHaveBeenCalled();
		expect(h.dismissRun).not.toHaveBeenCalled();
	});

	test('a switch in the middle keeps the calls and results, not the thinking and web tools', async () => {
		withModels({ model: 'claude-sonnet-5-5', fallbackModels: ['claude-haiku-5-5'] });
		h.callClaude
			.mockResolvedValueOnce({
				...response('tool_use', [
					{ type: 'thinking', thinking: 'hm', signature: 'sig' },
					{ type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: { query: 'x' } },
					{ type: 'web_search_tool_result', tool_use_id: 'srv_1', content: [] },
					{ type: 'text', text: 'Found it', citations: [{ type: 'web_search_result_location' }] },
					toolUse('toolu_a')
				]),
				container: { id: 'cont_1' }
			})
			.mockRejectedValueOnce(failure('server', { status: 529 }))
			.mockResolvedValueOnce(finish());
		h.runTaskTool
			.mockResolvedValueOnce({ content: 'one', isError: false })
			.mockResolvedValueOnce({ content: '{}', isError: false, outcome: 'completed' });
		await processTask(TASK_ID, options());
		const [, failed, switched] = requests();
		expect(failed!.params.container).toBe('cont_1');
		expect(switched!.model).toBe('claude-haiku-5-5');
		expect(switched!.params).not.toHaveProperty('container');
		expect(switched!.params.messages[1]).toEqual({
			role: 'assistant',
			content: [{ type: 'text', text: 'Found it' }, toolUse('toolu_a')]
		});
		expect(switched!.params.messages[2].content[0]).toMatchObject({
			type: 'tool_result',
			tool_use_id: 'toolu_a',
			content: 'one'
		});
		expect(h.runTaskTool).toHaveBeenCalledTimes(2);
	});

	test('fails like before when every model failed', async () => {
		withModels({ model: 'claude-sonnet-5-5', fallbackModels: ['claude-haiku-5-5'] });
		h.callClaude.mockRejectedValue(failure('server', { status: 529 }));
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(2);
		expect(h.retryOrDismissRun).toHaveBeenCalledTimes(1);
	});

	test('checks the gates before the next model is asked', async () => {
		withModels({ model: 'claude-sonnet-5-5', fallbackModels: ['claude-haiku-5-5'] });
		h.callClaude.mockImplementationOnce(async () => {
			h.assertClaudeAllowed.mockRejectedValue(new errors.ClaudeGateError('disabled'));
			throw failure('server', { status: 529 });
		});
		await processTask(TASK_ID, options());
		expect(h.callClaude).toHaveBeenCalledTimes(1);
	});
});

describe('historyForSwitch', () => {
	const user = (text: string) => ({ role: 'user' as const, content: text });

	test('drops a paused turn at the end and turns that held nothing else', () => {
		const paused = {
			role: 'assistant' as const,
			content: [
				{ type: 'server_tool_use' as const, id: 's', name: 'web_search' as const, input: {} }
			]
		};
		expect(historyForSwitch([user('a'), paused])).toEqual([user('a')]);
		expect(historyForSwitch([user('a'), paused, user('b')])).toEqual([user('a'), user('b')]);
	});
});

describe('a provider that declines as an error', () => {
	test('dismisses the task as refused, like a refusal stop reason', async () => {
		h.callClaude.mockRejectedValueOnce(
			new errors.ClaudeApiError({
				kind: 'invalid_request',
				status: 403,
				retryable: false,
				topic: 'refusal'
			})
		);
		await processTask(TASK_ID, options());
		expect(h.dismissRun).toHaveBeenCalledWith(expect.anything(), 'claude_refused');
		expect(h.retryOrDismissRun).not.toHaveBeenCalled();
		expect(h.captureException).not.toHaveBeenCalled();
	});
});
