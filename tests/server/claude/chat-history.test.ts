import { describe, expect, test, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { messagesApiViolations } from '../../helpers/messages-api';

vi.mock('$lib/server/db', () => ({ getDB: () => ({}) }));
vi.mock('$lib/server/claude/tasks/photos', () => ({ loadTaskPhotos: vi.fn() }));

const { MISSING_TOOL_RESULT, currentTurnStart, isUnexpectedRepair, repairMessages } =
	await import('$lib/server/claude/chat/transcript');
const { callableToolNames } = await import('$lib/server/claude/models');
const { truncate } = await import('$lib/server/claude/chat/tools');

type Message = Anthropic.MessageParam;
type Block = Anthropic.ContentBlockParam;

const user = (...content: Block[]): Message => ({ role: 'user', content });
const assistant = (...content: Block[]): Message => ({ role: 'assistant', content });
const text = (value: string): Block => ({ type: 'text', text: value });
const thinking = (signature = 'sig'): Block => ({ type: 'thinking', thinking: '', signature });
const call = (id: string, name = 'search_nutrient_database'): Block => ({
	type: 'tool_use',
	id,
	name,
	input: { query: 'skyr' }
});
const result = (id: string, content = '{"ok":true}'): Block => ({
	type: 'tool_result',
	tool_use_id: id,
	content
});
type ServerTool = 'web_search' | 'web_fetch' | 'code_execution';
const serverCall = (id: string, name: ServerTool = 'web_search'): Block => ({
	type: 'server_tool_use',
	id,
	name,
	input: { query: 'skyr vitamin b12' }
});
const serverResult = (id: string): Block =>
	({ type: 'web_search_tool_result', tool_use_id: id, content: [] }) as unknown as Block;
const tools = (names: string[]) =>
	names.map((name) => ({
		type: 'web_search_20250305',
		name
	})) as Anthropic.MessageCreateParams['tools'];
const question = user(text('<context>Today is 2026-11-18</context>'), text('Log my lunch'));

const valid: Array<[string, Message[]]> = [
	['a plain exchange', [question, assistant(thinking(), text('Done')), user(text('Thanks'))]],
	[
		'a tool loop',
		[
			question,
			assistant(thinking(), call('toolu_1')),
			user(result('toolu_1')),
			assistant(thinking('s2'), text('Logged')),
			user(text('Thanks'))
		]
	],
	[
		'a run stopped after its tool results, then a new message',
		[question, assistant(thinking(), call('toolu_1')), user(result('toolu_1')), user(text('and?'))]
	],
	['a paused turn the call continues', [question, assistant(thinking(), serverCall('srv_1'))]],
	[
		'a server tool waiting beside client calls, answered with tool results only',
		[question, assistant(thinking(), serverCall('srv_1'), call('toolu_1')), user(result('toolu_1'))]
	],
	[
		'the waiting server tool run on the next call',
		[
			question,
			assistant(thinking(), serverCall('srv_1'), call('toolu_1')),
			user(result('toolu_1')),
			assistant(serverResult('srv_1'), thinking('s2'), text('B12 found')),
			user(text('Thanks'))
		]
	],
	[
		'paused turns kept as sent',
		[
			question,
			assistant(thinking(), serverCall('srv_1')),
			assistant(serverResult('srv_1'), thinking('s2'), text('Found')),
			user(text('Thanks'))
		]
	],
	['string content', [{ role: 'user', content: 'Hello' }]]
];

describe('repairMessages', () => {
	test.each(valid)('passes %s through unchanged', (_name, messages) => {
		expect(messagesApiViolations(messages)).toEqual([]);
		const repaired = repairMessages(messages, new Set(['web_search', 'web_fetch']));
		expect(repaired.repairs).toEqual({});
		expect(repaired.messages).toHaveLength(messages.length);
		repaired.messages.forEach((message, index) => expect(message).toBe(messages[index]));
	});

	test('answers a client call nothing answered, ahead of the new message', () => {
		const messages = [question, assistant(thinking(), call('toolu_1')), user(text('and?'))];
		expect(messagesApiViolations(messages)).toEqual(['tool_use toolu_1 has no tool_result']);
		const repaired = repairMessages(messages);
		expect(repaired.repairs).toEqual({ missing_tool_result: 1 });
		expect(messagesApiViolations(repaired.messages)).toEqual([]);
		expect(repaired.messages[1]).toBe(messages[1]);
		expect(repaired.messages[2]!.content).toEqual([
			{ type: 'tool_result', tool_use_id: 'toolu_1', content: MISSING_TOOL_RESULT, is_error: true },
			text('and?')
		]);
	});

	test('answers the client calls of a paused turn kept before the one that ran its server tool', () => {
		const paused = assistant(thinking(), serverCall('srv_1'), call('toolu_1'));
		const continued = assistant(serverResult('srv_1'), thinking('s2'), call('toolu_2'));
		const messages = [question, paused, continued, user(result('toolu_2')), user(text('and?'))];
		expect(messagesApiViolations(messages)).toEqual(['tool_use toolu_1 has no tool_result']);
		const repaired = repairMessages(messages);
		expect(repaired.repairs).toEqual({ missing_tool_result: 1 });
		expect(messagesApiViolations(repaired.messages)).toEqual([]);
		expect(repaired.messages.slice(0, 3)).toEqual([question, paused, continued]);
		expect(repaired.messages[1]).toBe(paused);
		expect(repaired.messages[3]!.content).toEqual([
			result('toolu_2'),
			{ type: 'tool_result', tool_use_id: 'toolu_1', content: MISSING_TOOL_RESULT, is_error: true }
		]);
	});

	test('drops a waiting server tool once a new message follows its turn', () => {
		const messages = [
			question,
			assistant(thinking(), text('Checking'), serverCall('srv_1', 'web_fetch'), call('toolu_1')),
			user(result('toolu_1')),
			user(text('careful, it is a new day now'))
		];
		expect(messagesApiViolations(messages)).toEqual([
			'turn 2: server tool srv_1 is waiting but more than tool results follow'
		]);
		const repaired = repairMessages(messages);
		expect(repaired.repairs).toEqual({ waiting_server_tool: 1 });
		expect(messagesApiViolations(repaired.messages)).toEqual([]);
		expect(repaired.messages[1]!.content).toEqual([thinking(), text('Checking'), call('toolu_1')]);
		expect(repaired.messages.slice(2)).toEqual(messages.slice(2));
	});

	test('drops results that answer no call of the turn before, and duplicates', () => {
		const messages = [
			user(result('toolu_0'), text('Hi')),
			assistant(call('toolu_1')),
			user(result('toolu_1'), result('toolu_9')),
			user(result('toolu_1'), text('and?'))
		];
		expect(messagesApiViolations(messages)).toHaveLength(3);
		const repaired = repairMessages(messages);
		expect(repaired.repairs).toEqual({ orphan_tool_result: 3 });
		expect(messagesApiViolations(repaired.messages)).toEqual([]);
		expect(repaired.messages.map((message) => message.content)).toEqual([
			[text('Hi')],
			[call('toolu_1')],
			[result('toolu_1')],
			[text('and?')]
		]);
	});

	test('puts tool results ahead of text in the merged user turn', () => {
		const messages = [
			question,
			assistant(call('toolu_1')),
			user(text('and?')),
			user(result('toolu_1'))
		];
		expect(messagesApiViolations(messages)).toEqual([
			'turn 2: tool_result toolu_1 after other content'
		]);
		const repaired = repairMessages(messages);
		expect(repaired.repairs).toEqual({ tool_result_order: 1 });
		expect(messagesApiViolations(repaired.messages)).toEqual([]);
		expect(repaired.messages.slice(2).map((message) => message.content)).toEqual([
			[result('toolu_1'), text('and?')]
		]);
	});

	test('drops empty text blocks and a turn left empty by it', () => {
		const messages = [
			question,
			assistant(thinking(), text(''), call('toolu_1')),
			user(result('toolu_1')),
			assistant(text('')),
			user(text('and?'))
		];
		expect(messagesApiViolations(messages)).toEqual([
			'turn 1: empty text block',
			'turn 3: empty text block'
		]);
		const repaired = repairMessages(messages);
		expect(repaired.repairs).toEqual({ empty_text: 2 });
		expect(messagesApiViolations(repaired.messages)).toEqual([]);
		expect(repaired.messages.map((message) => message.content)).toEqual([
			question.content,
			[thinking(), call('toolu_1')],
			[result('toolu_1')],
			[text('and?')]
		]);
	});

	test('turns a lone surrogate half in a tool result into a replacement character', () => {
		const cut = `{"name":"Banana \uD83C`;
		const parts = { type: 'text' as const, text: `x\uDF4C` };
		const messages = [
			question,
			assistant(call('toolu_1'), call('toolu_2')),
			user(result('toolu_1', cut), {
				type: 'tool_result',
				tool_use_id: 'toolu_2',
				content: [parts, { type: 'text', text: '🍌' }]
			})
		];
		const repaired = repairMessages(messages);
		expect(repaired.repairs).toEqual({ lone_surrogate: 2 });
		expect(repaired.messages[2]!.content).toEqual([
			result('toolu_1', '{"name":"Banana \uFFFD'),
			{ type: 'tool_result', tool_use_id: 'toolu_2', content: [text('x\uFFFD'), text('🍌')] }
		]);
		expect(
			repairMessages([question, assistant(call('t')), user(result('t', '🍌'))]).repairs
		).toEqual({});
	});

	test('turns a lone surrogate half in any text block into a replacement character', () => {
		const messages = [
			user(text('<context>Today is 2026-11-18</context>'), text('Log my banana \uD83C')),
			assistant(thinking(), text('Logged \uDF4C'))
		];
		const repaired = repairMessages([...messages, user(text('Thanks'))]);
		expect(repaired.repairs).toEqual({ lone_surrogate: 2 });
		expect(repaired.messages.map((message) => message.content)).toEqual([
			[text('<context>Today is 2026-11-18</context>'), text('Log my banana \uFFFD')],
			[thinking(), text('Logged \uFFFD')],
			[text('Thanks')]
		]);
	});

	test('drops a waiting server tool the request no longer offers, and only then', () => {
		const messages = [
			question,
			assistant(thinking(), serverCall('srv_1', 'web_fetch'), call('toolu_1')),
			user(result('toolu_1'))
		];
		const withoutFetch = ['web_search'];
		expect(messagesApiViolations(messages, tools(withoutFetch))).toEqual([
			'server tool srv_1 is waiting but no web_fetch tool was provided'
		]);
		const repaired = repairMessages(messages, new Set(withoutFetch));
		expect(repaired.repairs).toEqual({ undefined_server_tool: 1 });
		expect(messagesApiViolations(repaired.messages, tools(withoutFetch))).toEqual([]);
		expect(repaired.messages[1]!.content).toEqual([thinking(), call('toolu_1')]);
		expect(repaired.messages[2]).toBe(messages[2]);

		const offered = repairMessages(messages, new Set(['web_search', 'web_fetch']));
		expect(offered.repairs).toEqual({});
		expect(offered.messages[1]).toBe(messages[1]);
		const answered = [
			question,
			assistant(serverCall('srv_1', 'web_fetch'), serverResult('srv_1'), call('toolu_1')),
			user(result('toolu_1'))
		];
		expect(repairMessages(answered, new Set(withoutFetch)).repairs).toEqual({});
	});

	describe('code the newer web tools run without a declared tool', () => {
		const FILTERING = [
			{ type: 'web_search_20260209', name: 'web_search' }
		] as Anthropic.ToolUnion[];
		const DIRECT = [{ type: 'web_search_20250305', name: 'web_search' }] as Anthropic.ToolUnion[];
		const waiting = [
			question,
			assistant(thinking(), serverCall('srv_1', 'code_execution'), call('toolu_1')),
			user(result('toolu_1'))
		];
		const codeResult = {
			type: 'code_execution_tool_result',
			tool_use_id: 'srv_1',
			content: {
				type: 'code_execution_result',
				stdout: '',
				stderr: '',
				return_code: 0,
				content: []
			}
		} as unknown as Block;

		test('is resumed while the request has such a web tool, and only then', () => {
			expect(messagesApiViolations(waiting, FILTERING)).toEqual([]);
			const resumed = repairMessages(waiting, callableToolNames(FILTERING));
			expect(resumed.repairs).toEqual({});
			expect(resumed.messages[1]).toBe(waiting[1]);

			expect(messagesApiViolations(waiting, DIRECT)).toHaveLength(1);
			const dropped = repairMessages(waiting, callableToolNames(DIRECT));
			expect(dropped.repairs).toEqual({ undefined_server_tool: 1 });
			expect(messagesApiViolations(dropped.messages, DIRECT)).toEqual([]);
		});

		test('stays once a later turn has its result, whatever the request offers then', () => {
			const answered = [...waiting, assistant(codeResult, text('Found')), user(text('Thanks'))];
			for (const offered of [FILTERING, DIRECT, []]) {
				const { messages, repairs } = repairMessages(answered, callableToolNames(offered));
				expect(repairs).toEqual({});
				messages.forEach((message, index) => expect(message).toBe(answered[index]));
			}
		});

		test('is dropped once the conversation went on without its result', () => {
			const wentOn = [...waiting, assistant(text('Logged')), user(text('Thanks'))];
			expect(messagesApiViolations(wentOn, FILTERING)).toHaveLength(1);
			const { messages, repairs } = repairMessages(wentOn, callableToolNames(FILTERING));
			expect(repairs).toEqual({ waiting_server_tool: 1 });
			expect(isUnexpectedRepair(repairs)).toBe(false);
			expect(messagesApiViolations(messages, FILTERING)).toEqual([]);
			expect(messages[1]!.content).toEqual([thinking(), call('toolu_1')]);
		});
	});

	test('repairs the same history the same way, call after call', () => {
		const stored = () => [
			question,
			assistant(thinking(), text(''), serverCall('srv_1'), call('toolu_1')),
			assistant(serverResult('srv_1'), text('Found \uD83C')),
			user(text('and?'))
		];
		const first = repairMessages(stored());
		const second = repairMessages(stored());
		expect(first.repairs).toEqual({ empty_text: 1, lone_surrogate: 1, missing_tool_result: 1 });
		expect(JSON.stringify(second)).toBe(JSON.stringify(first));
		expect(repairMessages(first.messages).repairs).toEqual({});
	});
});

describe('currentTurnStart', () => {
	test.each([
		['an empty transcript', [], 0],
		['a new message', [question], 1],
		[
			'a finished exchange and a new message',
			[question, assistant(text('Hi')), user(text('Next'))],
			3
		],
		[
			'a tool loop in progress',
			[question, assistant(thinking(), call('toolu_1')), user(result('toolu_1'))],
			1
		],
		[
			'a message sent after a stopped tool loop',
			[question, assistant(call('toolu_1')), user(result('toolu_1')), user(text('and?'))],
			4
		],
		['only tool results', [user(result('toolu_1'))], 0]
	] as Array<[string, Message[], number]>)(
		'is right after the last message for %s',
		(_name, raw, start) => {
			expect(currentTurnStart(raw as never)).toBe(start);
		}
	);
});

describe('truncate', () => {
	test('never cuts an emoji in half', () => {
		const text = `${'x'.repeat(11_999)}🍌${'y'.repeat(100)}`;
		const cut = truncate(text);
		expect(cut.startsWith(`${'x'.repeat(11_999)}\n[truncated: 102 more characters`)).toBe(true);
		expect(cut).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
		expect(truncate(`${'x'.repeat(11_998)}🍌${'y'.repeat(100)}`)).toContain(
			`${'x'.repeat(11_998)}🍌\n[truncated: 100 more characters`
		);
	});
});
