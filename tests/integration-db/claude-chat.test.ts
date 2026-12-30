import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { and, asc, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
	chatConversations,
	chatEvents,
	chatMessages,
	chatQueuedMessages,
	chatRawMessages,
	chatRuns,
	chatToolCalls,
	claudeAccess,
	claudeUsage,
	foodEntries,
	foods,
	userPreferences,
	users
} from '$lib/server/schema';
import * as schema from '$lib/server/schema';
import { setChatMaxOutputTokens } from '$lib/server/claude/settings';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	runTestMigrations,
	unzipStream
} from './helpers';
import {
	abortable,
	claudeConfigMock,
	message,
	openPool,
	resetClaudeTestConfig,
	seedUser,
	setKillSwitch,
	textBlock,
	thinkingBlock,
	toolUse,
	type PoolDB
} from './claude-helpers';
import { messagesApiViolations } from '../helpers/messages-api';

vi.mock('@sentry/sveltekit', async (importOriginal) => ({
	...(await importOriginal<typeof import('@sentry/sveltekit')>()),
	captureException: vi.fn(),
	captureMessage: vi.fn(),
	addBreadcrumb: vi.fn()
}));

const DB_NAME = `test_claude_chat_${randomUUID().replaceAll('-', '')}`;
let dbUrl: string;
let db: PoolDB;
let closePool: () => Promise<void>;
let callModule: typeof import('$lib/server/claude/call');
let service: typeof import('$lib/server/claude/chat/service');
let executor: typeof import('$lib/server/claude/chat/executor');
let events: typeof import('$lib/server/claude/chat/events');
let finalize: typeof import('$lib/server/claude/chat/finalize');
let store: typeof import('$lib/server/claude/chat/store');
let account: typeof import('$lib/server/account');
let exporter: typeof import('$lib/server/export');

type StreamOptions = {
	signal?: AbortSignal;
	onText?: (delta: string) => void;
	onBlock?: (block: Anthropic.ContentBlock) => void;
};
type Step =
	| Anthropic.Message
	| Error
	| ((
			params: Anthropic.MessageCreateParamsNonStreaming,
			options: StreamOptions
	  ) => Promise<Anthropic.Message> | Anthropic.Message);

function fakeClaude(steps: Step[]) {
	const queue = [...steps];
	const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
	const replay = (response: Anthropic.Message, options: StreamOptions) => {
		for (const block of response.content) {
			if (block.type === 'text') {
				const half = Math.ceil(block.text.length / 2);
				options.onText?.(block.text.slice(0, half));
				options.onText?.(block.text.slice(half));
			}
			options.onBlock?.(block);
		}
		return response;
	};
	const fake = {
		calls,
		queue,
		messages: {
			async create(): Promise<Anthropic.Message> {
				throw new Error('chat must stream');
			},
			async stream(
				params: Anthropic.MessageCreateParamsNonStreaming,
				options: StreamOptions
			): Promise<Anthropic.Message> {
				calls.push(structuredClone(params));
				const step = queue.shift();
				if (!step) throw new Error('Fake Claude client has no more scripted responses');
				if (step instanceof Error) throw step;
				const response = typeof step === 'function' ? await step(params, options) : step;
				return replay(response, options);
			}
		}
	};
	callModule.setClaudeClientForTests(fake);
	return fake;
}

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	const pool = openPool(dbUrl, 6);
	db = pool.db;
	closePool = async () => {
		await pool.client.end();
	};
	vi.doMock('$lib/server/db', () => ({
		...schema,
		getDB: () => db,
		withDbRetry: <T>(fn: () => Promise<T>) => fn(),
		isTransientDbError: () => false
	}));
	vi.doMock('$lib/server/claude/config', claudeConfigMock);
	callModule = await import('$lib/server/claude/call');
	service = await import('$lib/server/claude/chat/service');
	executor = await import('$lib/server/claude/chat/executor');
	events = await import('$lib/server/claude/chat/events');
	finalize = await import('$lib/server/claude/chat/finalize');
	store = await import('$lib/server/claude/chat/store');
	account = await import('$lib/server/account');
	exporter = await import('$lib/server/export');
	executor.followChatQueues();
});

afterAll(async () => {
	callModule?.setClaudeClientForTests(null);
	await closePool?.();
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

beforeEach(async () => {
	resetClaudeTestConfig();
	await executor.settleChatRunsForTests();
	await db.delete(claudeUsage);
	await db.delete(users);
	await setKillSwitch(db, true);
});

const newConversation = async (userId: string) => {
	const result = await store.createConversation(userId, {});
	if ('conflict' in result) throw new Error('conflict');
	return result.conversation;
};

const send = async (
	userId: string,
	conversationId: string,
	text = 'How am I doing today?',
	id = randomUUID()
) => {
	const result = await service.postMessage(userId, conversationId, {
		id,
		text,
		context: { date: '2026-11-18', timezone: 'Europe/Zurich', locale: 'en' }
	});
	await executor.settleChatRunsForTests();
	return result;
};

const runOf = async (runId: string) => {
	const [run] = await db.select().from(chatRuns).where(eq(chatRuns.id, runId));
	return run!;
};

const eventsOf = async (conversationId: string) =>
	(
		await db
			.select()
			.from(chatEvents)
			.where(eq(chatEvents.conversationId, conversationId))
			.orderBy(asc(chatEvents.seq))
	).map(events.toEventRecord);

const rawOf = async (conversationId: string) =>
	db
		.select()
		.from(chatRawMessages)
		.where(eq(chatRawMessages.conversationId, conversationId))
		.orderBy(asc(chatRawMessages.position));

const seedFood = async (userId: string, values: Partial<typeof foods.$inferInsert> = {}) => {
	const [food] = await db
		.insert(foods)
		.values({
			userId,
			name: 'Greek yogurt',
			servingSize: 100,
			servingUnit: 'g',
			calories: 60,
			protein: 10,
			carbs: 4,
			fat: 0.5,
			fiber: 0,
			...values
		})
		.returning();
	return food!;
};

const seedEntry = async (userId: string, foodId: string, date = '2026-11-18') => {
	const [entry] = await db
		.insert(foodEntries)
		.values({ userId, foodId, date, mealType: 'Breakfast', servings: 2 })
		.returning();
	return entry!;
};

const toolResultsOf = (params: Anthropic.MessageCreateParamsNonStreaming) =>
	params.messages
		.flatMap((m) => (typeof m.content === 'string' ? [] : m.content))
		.filter((block): block is Anthropic.ToolResultBlockParam => block.type === 'tool_result');

describe('a plain question', () => {
	it('streams the answer, persists it and settles the usage', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([
			message([thinkingBlock(), textBlock('You are on track.')], 'end_turn')
		]);

		const accepted = await send(user.id, conversation.id);
		expect(accepted.run.status).toBe('queued');
		const run = await runOf(accepted.run.id);
		expect(run.status).toBe('completed');
		expect(run.reason).toBeNull();

		const [assistant] = await db
			.select()
			.from(chatMessages)
			.where(
				and(eq(chatMessages.conversationId, conversation.id), eq(chatMessages.role, 'assistant'))
			);
		expect(assistant!.status).toBe('completed');
		expect(assistant!.parts).toEqual([{ type: 'text', text: 'You are on track.' }]);

		const log = await eventsOf(conversation.id);
		expect(log.map((event) => event.type)).toEqual([
			'message_created',
			'run_started',
			'text_delta',
			'message_completed',
			'run_finished'
		]);
		expect(log.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5]);
		expect(log[2]).toMatchObject({ type: 'text_delta', partIndex: 0, text: 'You are on track.' });
		const finished = log.at(-1) as Extract<(typeof log)[number], { type: 'run_finished' }>;
		expect(finished.status).toBe('completed');
		expect(finished.changed).toEqual([]);
		expect(finished.capability.available).toBe(true);

		const [usage] = await db.select().from(claudeUsage);
		expect(usage).toMatchObject({
			feature: 'chat',
			status: 'succeeded',
			chatConversationId: conversation.id,
			aiTaskId: null
		});

		const request = fake.calls[0]!;
		expect(request.stream).toBeUndefined();
		const userTurn = request.messages[0]!;
		expect(userTurn.role).toBe('user');
		const texts = (userTurn.content as Anthropic.TextBlockParam[]).map((block) => block.text);
		expect(texts[0]).toContain('Day open in the app: 2026-11-18');
		expect(texts[0]).toContain('Reply language: English');
		expect(texts[1]).toBe('How am I doing today?');
		const tools = request.tools!.map((tool) => (tool as { name: string }).name);
		expect(tools).toContain('log_food');
		expect(tools).toContain('web_search');
		expect(tools).not.toContain('complete_ai_task');
		expect(tools).not.toContain('set_food_labels_batch');
		expect(request.max_tokens).toBe(64_000);

		const raw = await rawOf(conversation.id);
		expect(raw.map((row) => row.role)).toEqual(['user', 'assistant']);
		expect(raw[1]!.content).toBe(JSON.stringify([thinkingBlock(), textBlock('You are on track.')]));

		const [stored] = await db
			.select()
			.from(chatConversations)
			.where(eq(chatConversations.id, conversation.id));
		expect(stored!.title).toBe('How am I doing today?');
	});

	it('returns the stored message and run when the same message id is sent again', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		fakeClaude([message([textBlock('Hi')], 'end_turn')]);
		const id = randomUUID();
		const first = await send(user.id, conversation.id, 'Hello', id);
		const again = await send(user.id, conversation.id, 'Hello', id);
		expect(again.message.id).toBe(first.message.id);
		expect(again.run.id).toBe(first.run.id);
		expect(again.seq).toBe(first.seq);
		const runs = await db
			.select()
			.from(chatRuns)
			.where(eq(chatRuns.conversationId, conversation.id));
		expect(runs).toHaveLength(1);
	});

	it('replays the transcript unchanged, thinking blocks included, with the frozen prompt', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([
			message([thinkingBlock(), textBlock('First answer')], 'end_turn'),
			message([textBlock('Second answer')], 'end_turn')
		]);
		await send(user.id, conversation.id, 'First');
		await send(user.id, conversation.id, 'Second');
		const [first, second] = fake.calls;
		expect(second!.messages[1]).toEqual({
			role: 'assistant',
			content: [thinkingBlock(), textBlock('First answer')]
		});
		expect(JSON.stringify(second!.tools)).toBe(JSON.stringify(first!.tools));
		expect(JSON.stringify(second!.system)).toBe(JSON.stringify(first!.system));
	});
});

describe('fallback models', () => {
	const noCredit = () =>
		Anthropic.APIError.generate(
			400,
			{
				type: 'error',
				error: { type: 'invalid_request_error', message: 'Your credit balance is too low.' }
			},
			undefined,
			new Headers()
		);
	const overloaded = () =>
		Anthropic.APIError.generate(
			529,
			{ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } },
			undefined,
			new Headers({ 'retry-after': '20' })
		);

	it('answers with the next model, stores it and starts there while the first is paused', async () => {
		const { resetPausesForTests } = await import('$lib/server/claude/fallback');
		resetPausesForTests();
		const user = await seedUser(db);
		await db
			.update(claudeAccess)
			.set({ model: 'claude-opus-5-5', fallbackModels: ['claude-haiku-5-5'] })
			.where(eq(claudeAccess.userId, user.id));
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([
			message([thinkingBlock(), textBlock('First answer')], 'end_turn'),
			overloaded(),
			message([textBlock('Second answer')], 'end_turn'),
			message([textBlock('Third answer')], 'end_turn')
		]);
		await send(user.id, conversation.id, 'First');
		const second = await send(user.id, conversation.id, 'Second');
		const third = await send(user.id, conversation.id, 'Third');
		resetPausesForTests();

		expect(fake.calls.map((call) => call.model)).toEqual([
			'claude-opus-5-5',
			'claude-opus-5-5',
			'claude-haiku-5-5',
			'claude-haiku-5-5'
		]);
		expect(await runOf(second.run.id)).toMatchObject({
			status: 'completed',
			model: 'claude-haiku-5-5'
		});
		expect(await runOf(third.run.id)).toMatchObject({
			status: 'completed',
			model: 'claude-haiku-5-5'
		});
		expect(fake.calls[1]!.messages[1]!.content).toEqual([
			thinkingBlock(),
			textBlock('First answer')
		]);
		expect(JSON.stringify(fake.calls[2]!.messages)).not.toContain('"thinking"');
		expect(JSON.stringify(fake.calls[3]!.system)).toBe(JSON.stringify(fake.calls[2]!.system));
		for (const call of fake.calls)
			expect(messagesApiViolations(call.messages, call.tools)).toEqual([]);
		const usage = await db.select().from(claudeUsage).orderBy(asc(claudeUsage.createdAt));
		expect(usage.map((row) => row.status)).toEqual([
			'succeeded',
			'failed',
			'succeeded',
			'succeeded'
		]);
	});

	it('without credit and without another provider the run fails after one call', async () => {
		const { resetPausesForTests } = await import('$lib/server/claude/fallback');
		resetPausesForTests();
		const user = await seedUser(db);
		await db
			.update(claudeAccess)
			.set({ model: 'claude-opus-5-5', fallbackModels: ['claude-haiku-5-5'] })
			.where(eq(claudeAccess.userId, user.id));
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([noCredit()]);
		const accepted = await send(user.id, conversation.id);
		resetPausesForTests();
		expect(fake.calls).toHaveLength(1);
		expect(await runOf(accepted.run.id)).toMatchObject({ status: 'failed', reason: 'api_error' });
		const [usage] = await db.select().from(claudeUsage);
		expect(usage).toMatchObject({ status: 'failed', errorCode: 'credits_exhausted', costUsd: 0 });
	});
});

describe('tools', () => {
	it('runs reads and writes through MCP, records the changes and never logs twice', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		const conversation = await newConversation(user.id);
		const search = toolUse('search_foods', { query: 'yogurt' });
		const log = toolUse('log_food', {
			foodId: food.id,
			servings: 1.5,
			mealType: 'Breakfast',
			date: '2026-11-18'
		});
		const fake = fakeClaude([
			message([search, log], 'tool_use'),
			message([textBlock('Logged 150 g Greek yogurt.')], 'end_turn')
		]);
		const accepted = await send(user.id, conversation.id, 'Log 150 g yogurt');
		const run = await runOf(accepted.run.id);
		expect(run.status).toBe('completed');
		expect(run.changes).toEqual([{ domain: 'entries', dates: ['2026-11-18'] }]);

		const entries = await db.select().from(foodEntries).where(eq(foodEntries.userId, user.id));
		expect(entries).toHaveLength(1);
		expect(entries[0]!.servings).toBe(1.5);

		const results = toolResultsOf(fake.calls[1]!);
		expect(results.map((result) => result.tool_use_id)).toEqual([search.id, log.id]);
		expect(results.every((result) => !result.is_error)).toBe(true);
		expect(String(results[0]!.content)).toContain('Greek yogurt');

		const [assistant] = await db
			.select()
			.from(chatMessages)
			.where(
				and(eq(chatMessages.conversationId, conversation.id), eq(chatMessages.role, 'assistant'))
			);
		const parts = assistant!.parts as Array<Record<string, unknown>>;
		expect(parts.map((part) => [part.type, part.name ?? null, part.status ?? null])).toEqual([
			['tool', 'search_foods', 'ok'],
			['tool', 'log_food', 'ok'],
			['text', null, null]
		]);
		expect(parts[1]!.changed).toEqual(['entries']);
		expect(parts[1]!.label).toBe('Logging food');

		const finished = (await eventsOf(conversation.id)).at(-1) as {
			changed: string[];
			changes: unknown;
		};
		expect(finished.changed).toEqual(['entries']);
		expect(finished.changes).toEqual([{ domain: 'entries', dates: ['2026-11-18'] }]);

		const calls = await db.select().from(chatToolCalls).where(eq(chatToolCalls.runId, run.id));
		expect(calls.map((call) => [call.toolName, call.kind, call.execution])).toEqual(
			expect.arrayContaining([
				['search_foods', 'read', 'succeeded'],
				['log_food', 'write', 'succeeded']
			])
		);
	});

	it('answers an unknown or excluded tool with an error and keeps going', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const excluded = toolUse('complete_ai_task', { id: randomUUID(), resultSummary: 'x' });
		const fake = fakeClaude([
			message([excluded], 'tool_use'),
			message([textBlock('Sorry.')], 'end_turn')
		]);
		const accepted = await send(user.id, conversation.id);
		expect((await runOf(accepted.run.id)).status).toBe('completed');
		const [result] = toolResultsOf(fake.calls[1]!);
		expect(result!.is_error).toBe(true);
		expect(String(result!.content)).toContain('Unknown tool');
	});
});

describe('confirmations', () => {
	const pausedOnDelete = async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		const entry = await seedEntry(user.id, food.id);
		const conversation = await newConversation(user.id);
		const remove = toolUse('delete_entry', { entryId: entry.id });
		const fake = fakeClaude([message([remove], 'tool_use')]);
		const accepted = await send(user.id, conversation.id, 'Delete my yogurt');
		const [action] = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.toolUseId, remove.id as string));
		return { user, entry, conversation, remove, fake, accepted, action: action! };
	};

	it('pauses on a destructive tool with a preview built from current data', async () => {
		const { entry, conversation, accepted, action } = await pausedOnDelete();
		expect((await runOf(accepted.run.id)).status).toBe('awaiting_confirmation');
		expect(action.actionStatus).toBe('pending');
		expect(action.execution).toBeNull();
		expect(action.preview).toEqual({
			summary: 'Delete “Greek yogurt” from Breakfast on 18 Nov 2026',
			details: ['2 servings · 120 kcal']
		});
		expect(await db.select().from(foodEntries).where(eq(foodEntries.id, entry.id))).toHaveLength(1);
		const required = (await eventsOf(conversation.id)).find(
			(event) => event.type === 'action_required'
		);
		expect(required).toMatchObject({
			action: { id: action.id, status: 'pending', name: 'delete_entry' }
		});
		const detail = await service.getConversationDetail(action.userId, conversation.id);
		expect(detail.pendingActions.map((pending) => pending.id)).toEqual([action.id]);
		expect(detail.activeRun!.status).toBe('awaiting_confirmation');
	});

	it('runs the call once on approval and resumes the run', async () => {
		const { user, entry, conversation, fake, accepted, action, remove } = await pausedOnDelete();
		fake.queue.push(message([textBlock('Deleted.')], 'end_turn'));
		const decided = await service.decideAction(user.id, action.id, 'approve');
		expect(decided.action.status).toBe('approved');
		await expect(service.decideAction(user.id, action.id, 'approve')).rejects.toMatchObject({
			code: 'action_not_pending'
		});
		await executor.settleChatRunsForTests();

		const run = await runOf(accepted.run.id);
		expect(run.status).toBe('completed');
		expect(run.changes).toEqual([
			{ domain: 'entries', dates: ['2026-11-18'] },
			{ domain: 'mealPlan' }
		]);
		expect(await db.select().from(foodEntries).where(eq(foodEntries.id, entry.id))).toHaveLength(0);
		const [result] = toolResultsOf(fake.calls[1]!);
		expect(result!.tool_use_id).toBe(remove.id);
		expect(result!.is_error).toBeUndefined();
		const [row] = await db.select().from(chatToolCalls).where(eq(chatToolCalls.id, action.id));
		expect(row!.execution).toBe('succeeded');

		const types = (await eventsOf(conversation.id)).map((event) => event.type);
		expect(types).toEqual(
			expect.arrayContaining(['action_resolved', 'run_resumed', 'tool_started', 'tool_finished'])
		);
		const [assistant] = await db
			.select()
			.from(chatMessages)
			.where(
				and(eq(chatMessages.conversationId, conversation.id), eq(chatMessages.role, 'assistant'))
			);
		const parts = assistant!.parts as Array<Record<string, unknown>>;
		expect(parts.map((part) => [part.type, part.status ?? null])).toEqual([
			['action', 'approved'],
			['tool', 'ok'],
			['text', null]
		]);
	});

	it('runs what the user approved for good at once and still asks for the rest', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		const entry = await seedEntry(user.id, food.id);
		await db
			.update(userPreferences)
			.set({ chatAutoApproveDiaryDeletes: true })
			.where(eq(userPreferences.userId, user.id));
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([
			message([toolUse('delete_entry', { entryId: entry.id })], 'tool_use'),
			message([toolUse('delete_food', { foodId: food.id })], 'tool_use')
		]);
		const accepted = await send(user.id, conversation.id, 'Delete my yogurt');

		expect(await db.select().from(foodEntries).where(eq(foodEntries.id, entry.id))).toHaveLength(0);
		const [result] = toolResultsOf(fake.calls[1]!);
		expect(result!.is_error).toBeUndefined();
		const calls = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.runId, accepted.run.id));
		expect(
			calls.map((call) => [call.toolName, call.kind, call.actionStatus, call.execution]).sort()
		).toEqual([
			['delete_entry', 'write', null, 'succeeded'],
			['delete_food', 'confirm', 'pending', null]
		]);
		expect((await runOf(accepted.run.id)).status).toBe('awaiting_confirmation');
		expect(await db.select().from(foods).where(eq(foods.id, food.id))).toHaveLength(1);
		expect((await rawOf(conversation.id))[0]!.content).toContain('No confirmation card');
	});

	it('tells the model the user declined and changes nothing', async () => {
		const { user, entry, fake, accepted, action } = await pausedOnDelete();
		fake.queue.push(message([textBlock('Kept it.')], 'end_turn'));
		await service.decideAction(user.id, action.id, 'reject');
		await executor.settleChatRunsForTests();
		expect((await runOf(accepted.run.id)).status).toBe('completed');
		expect(await db.select().from(foodEntries).where(eq(foodEntries.id, entry.id))).toHaveLength(1);
		const [result] = toolResultsOf(fake.calls[1]!);
		expect(result!.is_error).toBe(true);
		expect(result!.content).toContain('declined');
	});

	it('expires a pending action, closes the transcript and answers 409 afterwards', async () => {
		const { user, entry, conversation, accepted, action, remove } = await pausedOnDelete();
		await db
			.update(chatToolCalls)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(chatToolCalls.id, action.id));
		await expect(service.decideAction(user.id, action.id, 'approve')).rejects.toMatchObject({
			code: 'action_expired'
		});
		const run = await runOf(accepted.run.id);
		expect(run).toMatchObject({ status: 'cancelled', reason: 'action_expired' });
		const [row] = await db.select().from(chatToolCalls).where(eq(chatToolCalls.id, action.id));
		expect(row!.actionStatus).toBe('expired');
		expect(await db.select().from(foodEntries).where(eq(foodEntries.id, entry.id))).toHaveLength(1);
		const raw = await rawOf(conversation.id);
		const closing = JSON.parse(raw.at(-1)!.content) as Anthropic.ToolResultBlockParam[];
		expect(closing[0]).toMatchObject({ tool_use_id: remove.id, is_error: true });
		expect(String(closing[0]!.content)).toContain('did not confirm in time');
		await expect(service.decideAction(user.id, action.id, 'approve')).rejects.toMatchObject({
			code: 'action_not_pending'
		});
	});

	it('expires pending actions in the sweep', async () => {
		const { accepted, action } = await pausedOnDelete();
		await db
			.update(chatToolCalls)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(chatToolCalls.id, action.id));
		await executor.sweepChatRuns();
		expect((await runOf(accepted.run.id)).reason).toBe('action_expired');
	});

	it('a new message declines the pending action and starts a new run', async () => {
		const { user, entry, conversation, fake, accepted, action, remove } = await pausedOnDelete();
		fake.queue.push(message([textBlock('Okay, kept.')], 'end_turn'));
		const next = await send(user.id, conversation.id, 'Actually keep it');
		expect(await runOf(accepted.run.id)).toMatchObject({
			status: 'cancelled',
			reason: 'superseded'
		});
		expect((await runOf(next.run.id)).status).toBe('completed');
		const [row] = await db.select().from(chatToolCalls).where(eq(chatToolCalls.id, action.id));
		expect(row!.actionStatus).toBe('cancelled');
		expect(await db.select().from(foodEntries).where(eq(foodEntries.id, entry.id))).toHaveLength(1);
		const request = fake.calls[1]!;
		const roles = request.messages.map((m) => m.role);
		expect(roles).toEqual(['user', 'assistant', 'user', 'user']);
		const [result] = toolResultsOf(request);
		expect(result!.tool_use_id).toBe(remove.id);
		expect(String(result!.content)).toContain('new message');
	});

	it('runs an approved write only once when two approvals race', async () => {
		const { user, fake, action } = await pausedOnDelete();
		fake.queue.push(message([textBlock('Deleted.')], 'end_turn'));
		const outcomes = await Promise.allSettled([
			service.decideAction(user.id, action.id, 'approve'),
			service.decideAction(user.id, action.id, 'approve')
		]);
		expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
		await executor.settleChatRunsForTests();
		expect(fake.calls).toHaveLength(2);
	});
});

describe('review fixes', () => {
	it('runs exactly the input the card was built from', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		await seedEntry(user.id, food.id, '2026-11-10');
		const conversation = await newConversation(user.id);
		const copy = toolUse('copy_entries', { fromDate: '2026-11-10' });
		const fake = fakeClaude([message([copy], 'tool_use')]);
		await send(user.id, conversation.id, 'Copy that day');
		const [action] = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.toolUseId, copy.id as string));
		const input = action!.input as { fromDate: string; toDate: string };
		expect(input.fromDate).toBe('2026-11-10');
		expect(input.toDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		await db
			.update(chatToolCalls)
			.set({ input: { fromDate: '2026-11-10', toDate: '2026-11-12' } })
			.where(eq(chatToolCalls.id, action!.id));
		fake.queue.push(message([textBlock('Copied.')], 'end_turn'));
		await service.decideAction(user.id, action!.id, 'approve');
		await executor.settleChatRunsForTests();
		const copied = await db
			.select()
			.from(foodEntries)
			.where(and(eq(foodEntries.userId, user.id), eq(foodEntries.date, '2026-11-12')));
		expect(copied).toHaveLength(1);
	});

	it('asks before overwriting the nutrition of a food that has entries', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		await seedEntry(user.id, food.id);
		const conversation = await newConversation(user.id);
		const update = toolUse('update_food', { foodId: food.id, calories: 75 });
		fakeClaude([message([update], 'tool_use')]);
		const accepted = await send(user.id, conversation.id, 'Fix the calories');
		expect((await runOf(accepted.run.id)).status).toBe('awaiting_confirmation');
		const [action] = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.toolUseId, update.id as string));
		expect(action).toMatchObject({ kind: 'confirm', actionStatus: 'pending' });
		expect(action!.preview).toEqual({
			summary: 'Change the food “Greek yogurt”',
			details: ['calories: 60 → 75']
		});
		const [unchanged] = await db.select().from(foods).where(eq(foods.id, food.id));
		expect(unchanged!.calories).toBe(60);
	});

	it('asks for every write after the tenth in one run', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const logs = Array.from({ length: 11 }, (_, index) =>
			toolUse('log_food', {
				quickName: `Snack ${index}`,
				quickCalories: 100,
				servings: 1,
				mealType: 'Snacks',
				date: '2026-11-18'
			})
		);
		fakeClaude([message(logs, 'tool_use')]);
		const accepted = await send(user.id, conversation.id, 'Log my snacks');
		expect((await runOf(accepted.run.id)).status).toBe('awaiting_confirmation');
		const entries = await db.select().from(foodEntries).where(eq(foodEntries.userId, user.id));
		expect(entries).toHaveLength(10);
		const [last] = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.toolUseId, logs[10]!.id as string));
		expect(last).toMatchObject({ kind: 'confirm', actionStatus: 'pending' });
		expect((last!.preview as { summary: string }).summary).toBe('Allow: Logging food');
	});

	it('retries an overloaded call once nothing has streamed, with a new reservation', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const overloaded = new Anthropic.InternalServerError(
			529,
			{ type: 'error' },
			'busy',
			new Headers()
		);
		fakeClaude([overloaded, message([textBlock('Here you go')], 'end_turn')]);
		const accepted = await send(user.id, conversation.id);
		expect((await runOf(accepted.run.id)).status).toBe('completed');
		const usage = await db.select().from(claudeUsage);
		expect(usage.map((row) => row.status).sort()).toEqual(['failed', 'succeeded']);
	});

	it('ends with conversation_too_long when the context window is full', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		fakeClaude([message([textBlock('Partial')], 'model_context_window_exceeded' as never)]);
		const accepted = await send(user.id, conversation.id);
		expect(await runOf(accepted.run.id)).toMatchObject({
			status: 'failed',
			reason: 'conversation_too_long'
		});
	});

	it('copies attached photos into the chat so later changes elsewhere do not reach it', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const { mkdir, writeFile, rm } = await import('node:fs/promises');
		const { join } = await import('node:path');
		const { UPLOAD_DIR } = await import('$lib/server/images');
		await mkdir(UPLOAD_DIR, { recursive: true });
		const source = `${randomUUID()}.webp`;
		await writeFile(join(UPLOAD_DIR, source), new Uint8Array([1, 2, 3, 4]));
		await db.insert(schema.uploads).values({ filename: source, userId: user.id, sizeBytes: 4 });
		const fake = fakeClaude([message([textBlock('A photo')], 'end_turn')]);
		const accepted = await service.postMessage(user.id, conversation.id, {
			id: randomUUID(),
			text: 'What is this?',
			imageFilenames: [`/uploads/${source}`]
		});
		await executor.settleChatRunsForTests();
		const [stored] = await db
			.select()
			.from(chatMessages)
			.where(eq(chatMessages.id, accepted.message.id));
		const copy = stored!.imageUrls![0]!;
		expect(copy).not.toBe(`/uploads/${source}`);
		const [owned] = await db
			.select()
			.from(schema.uploads)
			.where(eq(schema.uploads.filename, copy.slice('/uploads/'.length)));
		expect(owned!.userId).toBe(user.id);
		const [raw] = await rawOf(conversation.id);
		expect(raw!.imageBytes).toBe(8);
		await rm(join(UPLOAD_DIR, source));
		fake.queue.push(message([textBlock('Still the same photo')], 'end_turn'));
		await send(user.id, conversation.id, 'And now?');
		const firstTurn = fake.calls[1]!.messages[0]!.content as Anthropic.ContentBlockParam[];
		expect(firstTurn[0]).toMatchObject({ type: 'image' });
		await rm(join(UPLOAD_DIR, copy.slice('/uploads/'.length)));
	});
});

describe('review fixes, second round', () => {
	const badRequest = (text: string) =>
		new Anthropic.BadRequestError(
			400,
			{ type: 'error', error: { type: 'invalid_request_error', message: text } },
			undefined,
			new Headers()
		);
	const toolNames = (params: Anthropic.MessageCreateParamsNonStreaming) =>
		(params.tools ?? []).map((tool) => ('name' in tool ? tool.name : ''));
	const promptOf = async (conversationId: string) => {
		const [row] = await db
			.select({ promptId: chatConversations.promptId })
			.from(chatConversations)
			.where(eq(chatConversations.id, conversationId));
		return row!.promptId;
	};

	it('asks before changing a food that only a logged recipe uses', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		const [recipe] = await db
			.insert(schema.recipes)
			.values({ userId: user.id, name: 'Bowl', totalServings: 2 })
			.returning();
		await db.insert(schema.recipeIngredients).values({
			recipeId: recipe!.id,
			foodId: food.id,
			quantity: 100,
			servingUnit: 'g',
			sortOrder: 0
		});
		await db.insert(foodEntries).values({
			userId: user.id,
			recipeId: recipe!.id,
			date: '2026-11-18',
			mealType: 'Lunch',
			servings: 1
		});
		const conversation = await newConversation(user.id);
		const update = toolUse('update_food', { foodId: food.id, protein: 12 });
		fakeClaude([message([update], 'tool_use')]);
		const accepted = await send(user.id, conversation.id, 'More protein');
		expect((await runOf(accepted.run.id)).status).toBe('awaiting_confirmation');
		const [unchanged] = await db.select().from(foods).where(eq(foods.id, food.id));
		expect(unchanged!.protein).toBe(10);
	});

	it('asks before a day detail with a value is cleared, naming what it held', async () => {
		const user = await seedUser(db);
		await db
			.insert(schema.dayProperties)
			.values({ userId: user.id, date: '2026-11-18', notes: 'Ran 5 km', waterMl: 1500 });
		const conversation = await newConversation(user.id);
		const clear = toolUse('set_day_properties', { date: '2026-11-18', notes: null });
		fakeClaude([message([clear], 'tool_use')]);
		await send(user.id, conversation.id, 'Remove the note');
		const [action] = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.toolUseId, clear.id as string));
		expect(action).toMatchObject({ kind: 'confirm', actionStatus: 'pending' });
		expect(action!.preview).toEqual({
			summary: 'Change the day details of 18 Nov 2026',
			details: ['notes: cleared (was Ran 5 km)']
		});
		const [day] = await db
			.select()
			.from(schema.dayProperties)
			.where(eq(schema.dayProperties.userId, user.id));
		expect(day!.notes).toBe('Ran 5 km');
	});

	it('shows, stores and runs the input as the tool parses it', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		await seedEntry(user.id, food.id);
		const conversation = await newConversation(user.id);
		const update = toolUse('update_food', { foodId: food.id, calories: '75', isFavorite: 'false' });
		const fake = fakeClaude([message([update], 'tool_use')]);
		await send(user.id, conversation.id, 'Fix it');
		const [action] = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.toolUseId, update.id as string));
		expect(action!.input).toEqual({ foodId: food.id, calories: 75, isFavorite: true });
		expect(action!.preview).toEqual({
			summary: 'Change the food “Greek yogurt”',
			details: ['calories: 60 → 75', 'isFavorite: false → true']
		});
		fake.queue.push(message([textBlock('Done.')], 'end_turn'));
		await service.decideAction(user.id, action!.id, 'approve');
		await executor.settleChatRunsForTests();
		const [updated] = await db.select().from(foods).where(eq(foods.id, food.id));
		expect(updated).toMatchObject({ calories: 75, isFavorite: true });
	});

	it('answers arguments the tool cannot parse with an error and changes nothing', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		const conversation = await newConversation(user.id);
		const update = toolUse('update_food', { foodId: food.id, calories: 'lots' });
		const fake = fakeClaude([
			message([update], 'tool_use'),
			message([textBlock('Sorry')], 'end_turn')
		]);
		const accepted = await send(user.id, conversation.id, 'Fix it');
		expect((await runOf(accepted.run.id)).status).toBe('completed');
		const [result] = toolResultsOf(fake.calls[1]!);
		expect(result).toMatchObject({ is_error: true });
		expect(JSON.stringify(result!.content)).toContain(
			'Invalid arguments for update_food: calories'
		);
		const [unchanged] = await db.select().from(foods).where(eq(foods.id, food.id));
		expect(unchanged!.calories).toBe(60);
	});

	it('asks before removing the photo of a food nobody logged', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id, { imageUrl: '/uploads/old.webp' });
		const conversation = await newConversation(user.id);
		const update = toolUse('update_food', { foodId: food.id, imageUrl: null });
		fakeClaude([message([update], 'tool_use')]);
		await send(user.id, conversation.id, 'Remove the photo');
		const [action] = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.toolUseId, update.id as string));
		expect(action).toMatchObject({ actionStatus: 'pending' });
		expect(action!.preview).toEqual({
			summary: 'Change the food “Greek yogurt”',
			details: ['Photo: removed, the current photo is deleted']
		});
	});

	it('drops web fetch only once the call without it succeeded', async () => {
		const models = await import('$lib/server/claude/models');
		models.resetWebFetchForTests();
		try {
			const user = await seedUser(db);
			const conversation = await newConversation(user.id);
			const fake = fakeClaude([
				badRequest("tools.1: Input tag 'web_fetch_20260209' found using 'type' does not match"),
				message([textBlock('Done without it')], 'end_turn')
			]);
			const accepted = await send(user.id, conversation.id);
			expect((await runOf(accepted.run.id)).status).toBe('completed');
			expect(toolNames(fake.calls[0]!)).toContain('web_fetch');
			expect(toolNames(fake.calls[1]!)).not.toContain('web_fetch');
			expect(models.isWebFetchRejected()).toBe(true);
			const [prompt] = await db
				.select()
				.from(schema.chatPrompts)
				.where(eq(schema.chatPrompts.id, (await promptOf(conversation.id))!));
			expect(prompt!.tools).not.toContain('web_fetch');
			fake.queue.push(message([textBlock('Still without it')], 'end_turn'));
			await send(user.id, conversation.id, 'Again');
			expect(toolNames(fake.calls[2]!)).not.toContain('web_fetch');
		} finally {
			models.resetWebFetchForTests();
		}
	});

	it('keeps web fetch when the call without it fails too', async () => {
		const models = await import('$lib/server/claude/models');
		models.resetWebFetchForTests();
		try {
			const user = await seedUser(db);
			const conversation = await newConversation(user.id);
			const fake = fakeClaude([
				badRequest("'web_fetch_20260209' is not supported"),
				badRequest('messages.0.content.0: unreadable image')
			]);
			const accepted = await send(user.id, conversation.id);
			expect(await runOf(accepted.run.id)).toMatchObject({
				status: 'failed',
				reason: 'api_error'
			});
			expect(fake.calls).toHaveLength(2);
			expect(models.isWebFetchRejected()).toBe(false);
			const [prompt] = await db
				.select()
				.from(schema.chatPrompts)
				.where(eq(schema.chatPrompts.id, (await promptOf(conversation.id))!));
			expect(prompt!.tools).toContain('web_fetch');
		} finally {
			models.resetWebFetchForTests();
		}
	});

	it('reports an unrelated 400 instead of dropping web fetch', async () => {
		const models = await import('$lib/server/claude/models');
		const Sentry = await import('@sentry/sveltekit');
		models.resetWebFetchForTests();
		try {
			const user = await seedUser(db);
			const conversation = await newConversation(user.id);
			vi.mocked(Sentry.captureException).mockClear();
			const fake = fakeClaude([badRequest('messages.1.content.0: invalid signature in thinking')]);
			const accepted = await send(user.id, conversation.id);
			expect(await runOf(accepted.run.id)).toMatchObject({
				status: 'failed',
				reason: 'api_error'
			});
			expect(fake.calls).toHaveLength(1);
			expect(models.isWebFetchRejected()).toBe(false);
			expect(Sentry.captureException).toHaveBeenCalled();
		} finally {
			models.resetWebFetchForTests();
		}
	});

	it('ends with conversation_too_long when the API finds the prompt too long', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([badRequest('prompt is too long: 210000 tokens > 200000 maximum')]);
		const accepted = await send(user.id, conversation.id);
		expect(await runOf(accepted.run.id)).toMatchObject({
			status: 'failed',
			reason: 'conversation_too_long'
		});
		expect(fake.calls).toHaveLength(1);
	});

	it('does not retry a stalled stream, which may already be billed', async () => {
		const { ClaudeApiError } = await import('$lib/server/claude/errors');
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([
			new ClaudeApiError({ kind: 'timeout', retryable: true }),
			message([textBlock('Never sent')], 'end_turn')
		]);
		const accepted = await send(user.id, conversation.id);
		expect(await runOf(accepted.run.id)).toMatchObject({ status: 'failed', reason: 'api_error' });
		expect(fake.calls).toHaveLength(1);
		const usage = await db.select().from(claudeUsage);
		expect(usage.map((row) => row.errorCode)).toEqual(['billing_unknown']);
	});

	it('keeps a turn of only thinking out of the transcript', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([
			message([thinkingBlock()], 'max_tokens'),
			message([textBlock('Shorter answer')], 'end_turn')
		]);
		const first = await send(user.id, conversation.id);
		expect(await runOf(first.run.id)).toMatchObject({
			status: 'completed',
			reason: 'output_limit'
		});
		expect((await rawOf(conversation.id)).map((row) => row.role)).toEqual(['user']);
		await send(user.id, conversation.id, 'Try again, shorter');
		expect(fake.calls[1]!.messages.map((turn) => turn.role)).toEqual(['user', 'user']);
	});

	it('counts photo copies against the upload storage quota', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const { mkdir, writeFile, rm } = await import('node:fs/promises');
		const { join } = await import('node:path');
		const { UPLOAD_DIR } = await import('$lib/server/images');
		await mkdir(UPLOAD_DIR, { recursive: true });
		const source = `${randomUUID()}.webp`;
		await writeFile(join(UPLOAD_DIR, source), new Uint8Array([1, 2, 3, 4]));
		await db.insert(schema.uploads).values({ filename: source, userId: user.id, sizeBytes: 4 });
		vi.stubEnv('UPLOAD_QUOTA_BYTES', '7');
		try {
			await expect(
				service.postMessage(user.id, conversation.id, {
					id: randomUUID(),
					text: 'What is this?',
					imageFilenames: [source]
				})
			).rejects.toMatchObject({ code: 'upload_quota_exceeded', status: 409 });
			const uploads = await db
				.select()
				.from(schema.uploads)
				.where(eq(schema.uploads.userId, user.id));
			expect(uploads).toHaveLength(1);
		} finally {
			vi.unstubAllEnvs();
			await rm(join(UPLOAD_DIR, source));
		}
	});

	it('polls events and the active run from one snapshot', async () => {
		const route = await import('../../src/routes/api/chat/conversations/[id]/events/+server');
		const { createMockEvent } = await import('../helpers/mock-request-event');
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		const entry = await seedEntry(user.id, food.id);
		const conversation = await newConversation(user.id);
		const poll = async () => {
			const response = await route.GET(
				createMockEvent({
					user: user as never,
					params: { id: conversation.id },
					url: `http://localhost/api/chat/conversations/${conversation.id}/events`
				}) as never
			);
			expect(response.status).toBe(200);
			return (await response.json()) as {
				events: { type: string; seq: number }[];
				lastSeq: number;
				activeRun: { status: string } | null;
			};
		};
		fakeClaude([message([toolUse('delete_entry', { entryId: entry.id })], 'tool_use')]);
		await send(user.id, conversation.id, 'Delete it');
		const paused = await poll();
		expect(paused.activeRun).toMatchObject({ status: 'awaiting_confirmation' });
		expect(paused.events.at(-1)).toMatchObject({ type: 'action_required' });
		expect(paused.lastSeq).toBe(paused.events.at(-1)!.seq);
		fakeClaude([message([textBlock('Kept it')], 'end_turn')]);
		const [action] = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.conversationId, conversation.id));
		await service.decideAction(user.id, action!.id, 'reject');
		await executor.settleChatRunsForTests();
		const done = await poll();
		expect(done.activeRun).toBeNull();
		expect(done.events.at(-1)).toMatchObject({ type: 'run_finished' });
		expect(done.lastSeq).toBe(done.events.at(-1)!.seq);
	});

	it('reads the conversation detail from one snapshot', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		const entry = await seedEntry(user.id, food.id);
		const conversation = await newConversation(user.id);
		fakeClaude([message([toolUse('delete_entry', { entryId: entry.id })], 'tool_use')]);
		await send(user.id, conversation.id, 'Delete it');
		const paused = await service.getConversationDetail(user.id, conversation.id);
		expect(paused.activeRun).toMatchObject({ status: 'awaiting_confirmation' });
		expect(paused.messages.at(-1)).toMatchObject({ role: 'assistant', status: 'in_progress' });
		expect(paused.pendingActions).toHaveLength(1);
		const [last] = await db
			.select({ seq: chatEvents.seq })
			.from(chatEvents)
			.where(eq(chatEvents.conversationId, conversation.id))
			.orderBy(sql`${chatEvents.seq} desc`)
			.limit(1);
		expect(paused.lastSeq).toBe(last!.seq);
		fakeClaude([message([textBlock('Kept it')], 'end_turn')]);
		await service.decideAction(user.id, paused.pendingActions[0]!.id, 'reject');
		await executor.settleChatRunsForTests();
		const done = await service.getConversationDetail(user.id, conversation.id);
		expect(done.activeRun).toBeNull();
		expect(done.messages.at(-1)).toMatchObject({ role: 'assistant', status: 'completed' });
		expect(done.pendingActions).toEqual([]);
	});

	it('keeps a chat photo when a food pointing at the same file gets another photo', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const { mkdir, writeFile, rm, stat } = await import('node:fs/promises');
		const { join } = await import('node:path');
		const { UPLOAD_DIR } = await import('$lib/server/images');
		const { updateFood } = await import('$lib/server/foods');
		await mkdir(UPLOAD_DIR, { recursive: true });
		const source = `${randomUUID()}.webp`;
		await writeFile(join(UPLOAD_DIR, source), new Uint8Array([1, 2, 3, 4]));
		await db.insert(schema.uploads).values({ filename: source, userId: user.id, sizeBytes: 4 });
		fakeClaude([message([textBlock('A photo')], 'end_turn')]);
		const accepted = await service.postMessage(user.id, conversation.id, {
			id: randomUUID(),
			text: 'What is this?',
			imageFilenames: [source]
		});
		await executor.settleChatRunsForTests();
		const copy = accepted.message.parts.find((part) => part.type === 'image')!.url as string;
		const food = await seedFood(user.id, { imageUrl: copy });
		const result = await updateFood(user.id, food.id, { imageUrl: null });
		expect(result.success).toBe(true);
		expect((await stat(join(UPLOAD_DIR, copy.slice('/uploads/'.length)))).size).toBe(4);
		const [owned] = await db
			.select()
			.from(schema.uploads)
			.where(eq(schema.uploads.filename, copy.slice('/uploads/'.length)));
		expect(owned).toBeDefined();
		await rm(join(UPLOAD_DIR, source));
		await rm(join(UPLOAD_DIR, copy.slice('/uploads/'.length)));
	});
});

describe('stopping a run', () => {
	it('cancels mid-stream, keeps the partial text and settles the usage', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		let streaming!: () => void;
		const started = new Promise<void>((resolve) => (streaming = resolve));
		fakeClaude([
			async (_params, options) => {
				options.onText?.('Half an ans');
				streaming();
				return abortable(options.signal, () => new Anthropic.APIUserAbortError());
			}
		]);
		const accepted = await service.postMessage(user.id, conversation.id, {
			id: randomUUID(),
			text: 'Tell me a long story'
		});
		await started;
		const cancelled = await service.cancelRun(user.id, accepted.run.id);
		expect(cancelled.run).toMatchObject({ status: 'cancelled', reason: 'user_cancelled' });
		await executor.settleChatRunsForTests();
		const [assistant] = await db
			.select()
			.from(chatMessages)
			.where(
				and(eq(chatMessages.conversationId, conversation.id), eq(chatMessages.role, 'assistant'))
			);
		expect(assistant).toMatchObject({ status: 'cancelled', reason: 'user_cancelled' });
		expect(assistant!.parts).toEqual([{ type: 'text', text: 'Half an ans' }]);
		const [usage] = await db.select().from(claudeUsage);
		expect(usage!.status).toBe('failed');
		await expect(service.cancelRun(user.id, accepted.run.id)).rejects.toMatchObject({
			code: 'run_not_active'
		});
		expect((await rawOf(conversation.id)).map((row) => row.role)).toEqual(['user']);
	});

	it('fails the run when access is revoked between calls', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		const conversation = await newConversation(user.id);
		const log = toolUse('log_food', { foodId: food.id, servings: 1, mealType: 'Lunch' });
		const fake = fakeClaude([
			async () => {
				await db
					.update(claudeAccess)
					.set({ enabled: false })
					.where(eq(claudeAccess.userId, user.id));
				return message([log], 'tool_use');
			}
		]);
		const accepted = await send(user.id, conversation.id);
		const run = await runOf(accepted.run.id);
		expect(run).toMatchObject({ status: 'failed', reason: 'no_access' });
		expect(fake.calls).toHaveLength(1);
		const types = (await eventsOf(conversation.id)).map((event) => event.type);
		expect(types.slice(-3)).toEqual(['error', 'message_completed', 'run_finished']);
		const raw = await rawOf(conversation.id);
		expect(raw.map((row) => row.role)).toEqual(['user', 'assistant', 'user']);
		const closing = JSON.parse(raw.at(-1)!.content) as Anthropic.ToolResultBlockParam[];
		expect(closing[0]!.tool_use_id).toBe(log.id);
		expect(await db.select().from(foodEntries).where(eq(foodEntries.userId, user.id))).toHaveLength(
			0
		);
	});

	it('stops a streaming run when the access change event fires', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		let streaming!: () => void;
		const started = new Promise<void>((resolve) => (streaming = resolve));
		fakeClaude([
			async (_params, options) => {
				streaming();
				return abortable(options.signal, () => new Anthropic.APIUserAbortError());
			}
		]);
		const accepted = await service.postMessage(user.id, conversation.id, {
			id: randomUUID(),
			text: 'Hi'
		});
		await started;
		await setKillSwitch(db, false);
		await executor.abortChatRunsWhereGated(user.id);
		await executor.settleChatRunsForTests();
		expect(await runOf(accepted.run.id)).toMatchObject({ status: 'failed', reason: 'disabled' });
	});

	it('marks a run a restart left behind as interrupted, keeping its partial text', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		let streaming!: () => void;
		const started = new Promise<void>((resolve) => (streaming = resolve));
		let release!: () => void;
		const hold = new Promise<void>((resolve) => (release = resolve));
		fakeClaude([
			async (_params, options) => {
				options.onText?.('Partial');
				streaming();
				await hold;
				return message([textBlock('Partial')], 'end_turn');
			}
		]);
		const accepted = await service.postMessage(user.id, conversation.id, {
			id: randomUUID(),
			text: 'Hi'
		});
		await started;
		await new Promise((resolve) => setTimeout(resolve, 400));
		await db
			.update(chatRuns)
			.set({ leaseOwner: 'dead-process', heartbeatAt: new Date(Date.now() - 10 * 60_000) })
			.where(eq(chatRuns.id, accepted.run.id));
		const ended = await finalize.finalizeRun(accepted.run.id, {
			status: 'interrupted',
			reason: 'server_restart',
			requireStale: true
		});
		expect(ended).toMatchObject({ status: 'interrupted', reason: 'server_restart' });
		release();
		await executor.settleChatRunsForTests();
		expect(await runOf(accepted.run.id)).toMatchObject({ status: 'interrupted' });
		expect((await eventsOf(conversation.id)).at(-1)!.type).toBe('run_finished');
		expect((await rawOf(conversation.id)).map((row) => row.role)).toEqual(['user']);
		const [assistant] = await db
			.select()
			.from(chatMessages)
			.where(
				and(eq(chatMessages.conversationId, conversation.id), eq(chatMessages.role, 'assistant'))
			);
		expect(assistant).toMatchObject({ status: 'interrupted', reason: 'server_restart' });
		expect(assistant!.parts).toEqual([{ type: 'text', text: 'Partial' }]);
	});

	it('picks up queued runs nobody works on in the sweep', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		fakeClaude([message([textBlock('Done')], 'end_turn')]);
		const [userMessage] = await db
			.insert(chatMessages)
			.values({
				conversationId: conversation.id,
				userId: user.id,
				role: 'user',
				parts: [{ type: 'text', text: 'Hi' }]
			})
			.returning();
		await db.insert(chatRawMessages).values({
			conversationId: conversation.id,
			position: 0,
			role: 'user',
			content: JSON.stringify([{ type: 'text', text: 'Hi' }])
		});
		const [run] = await db
			.insert(chatRuns)
			.values({ conversationId: conversation.id, userId: user.id, userMessageId: userMessage!.id })
			.returning();
		await executor.sweepChatRuns();
		await executor.settleChatRunsForTests();
		expect((await runOf(run!.id)).status).toBe('completed');
	});
});

describe('queued messages', () => {
	/** A chat whose first run answers once released. */
	const busyChat = async (steps: Step[] = [], budget?: number) => {
		const user = await seedUser(db, budget === undefined ? {} : { budget });
		const conversation = await newConversation(user.id);
		let release!: () => void;
		const hold = new Promise<void>((resolve) => (release = resolve));
		let begin!: () => void;
		const begun = new Promise<void>((resolve) => (begin = resolve));
		const fake = fakeClaude([
			async (_params, options) => {
				begin();
				await Promise.race([
					hold,
					abortable(options.signal, () => new Anthropic.APIUserAbortError())
				]);
				return message([textBlock('First answer')], 'end_turn');
			},
			...steps
		]);
		const first = await service.postMessage(user.id, conversation.id, {
			id: randomUUID(),
			text: 'First'
		});
		await begun;
		const queueText = (text: string, id: string = randomUUID()) =>
			service.queueMessage(user.id, conversation.id, {
				id,
				text,
				context: { date: '2026-11-18', timezone: 'Europe/Zurich', locale: 'en' }
			});
		return { user, conversation, fake, first, release, queueText };
	};
	const queuedOf = (conversationId: string) =>
		db
			.select()
			.from(chatQueuedMessages)
			.where(eq(chatQueuedMessages.conversationId, conversationId))
			.orderBy(asc(chatQueuedMessages.createdAt), asc(chatQueuedMessages.id));
	const userTexts = async (conversationId: string) =>
		(
			await db
				.select()
				.from(chatMessages)
				.where(and(eq(chatMessages.conversationId, conversationId), eq(chatMessages.role, 'user')))
				.orderBy(asc(chatMessages.createdSeq))
		).map((row) => (row.parts as { text: string }[]).at(-1)!.text);

	it('starts at once when nothing is active', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		fakeClaude([message([textBlock('Hi')], 'end_turn')]);
		const result = await service.queueMessage(user.id, conversation.id, {
			id: randomUUID(),
			text: 'Hello'
		});
		expect(result.queued).toBeNull();
		expect(result.run!.status).toBe('queued');
		await executor.settleChatRunsForTests();
		expect((await runOf(result.run!.id)).status).toBe('completed');
	});

	it('waits behind the active run and is answered in order without the client', async () => {
		const { user, conversation, fake, release, queueText } = await busyChat([
			message([textBlock('Second answer')], 'end_turn'),
			message([textBlock('Third answer')], 'end_turn')
		]);
		const second = await queueText('Second');
		const third = await queueText('Third');
		expect(second).toMatchObject({ message: null, run: null, queued: { text: 'Second' } });
		expect(third.queued!.holdReason).toBeNull();
		const detail = await service.getConversationDetail(user.id, conversation.id);
		expect(detail.queuedMessages.map((queued) => queued.text)).toEqual(['Second', 'Third']);
		expect(detail.messages.map((entry) => entry.role)).toEqual(['user', 'assistant']);

		release();
		await executor.settleChatRunsForTests();

		expect(await userTexts(conversation.id)).toEqual(['First', 'Second', 'Third']);
		expect(await queuedOf(conversation.id)).toEqual([]);
		const roles = (await rawOf(conversation.id)).map((row) => row.role);
		expect(roles).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
		expect(messagesApiViolations(fake.calls[2]!.messages)).toEqual([]);
		const log = (await eventsOf(conversation.id)).filter((event) => event.type !== 'text_delta');
		expect(log.map((event) => event.type)).toEqual([
			'message_created',
			'run_started',
			'message_queued',
			'message_queued',
			'message_completed',
			'run_finished',
			'message_created',
			'run_started',
			'message_completed',
			'run_finished',
			'message_created',
			'run_started',
			'message_completed',
			'run_finished'
		]);
		expect(log[6]).toMatchObject({
			message: { id: second.queued!.id },
			run: { status: 'queued', userMessageId: second.queued!.id }
		});
		const [stored] = await db
			.select()
			.from(chatMessages)
			.where(eq(chatMessages.id, second.queued!.id));
		expect(stored).toMatchObject({ role: 'user', status: 'completed' });
	});

	it('tells the assistant when the message was written, not when it was started', async () => {
		const { conversation, fake, release, queueText } = await busyChat([
			message([textBlock('Second answer')], 'end_turn')
		]);
		const { queued } = await queueText('Second');
		await db
			.update(chatQueuedMessages)
			.set({ createdAt: new Date('2026-11-18T07:15:00Z') })
			.where(eq(chatQueuedMessages.id, queued!.id));
		release();
		await executor.settleChatRunsForTests();
		const turn = fake.calls[1]!.messages.at(-1)!.content as Anthropic.TextBlockParam[];
		expect(turn[0]!.text).toContain('2026-11-18');
		expect(turn[0]!.text).toMatch(/0?[78]:15/);
		expect(await queuedOf(conversation.id)).toEqual([]);
	});

	it('is idempotent by message id while it waits and after it started', async () => {
		const { conversation, release, queueText } = await busyChat([
			message([textBlock('Second answer')], 'end_turn')
		]);
		const id = randomUUID();
		const [one, two] = await Promise.all([queueText('Second', id), queueText('Second', id)]);
		expect([one.queued!.id, two.queued!.id]).toEqual([id, id]);
		expect(await queuedOf(conversation.id)).toHaveLength(1);
		release();
		await executor.settleChatRunsForTests();
		const again = await queueText('Second', id);
		expect(again).toMatchObject({ queued: null, message: { id }, run: { status: 'completed' } });
		expect(await userTexts(conversation.id)).toEqual(['First', 'Second']);
	});

	it('holds every waiting message when the user stops the answer, until they send it again', async () => {
		const { user, conversation, first, queueText } = await busyChat([
			message([textBlock('Third answer')], 'end_turn')
		]);
		const second = await queueText('Second');
		const third = await queueText('Third');
		await service.cancelRun(user.id, first.run.id);
		await executor.settleChatRunsForTests();
		expect((await queuedOf(conversation.id)).map((row) => row.holdReason)).toEqual([
			'stopped',
			'stopped'
		]);
		const log = await eventsOf(conversation.id);
		const held = log.filter((event) => event.type === 'message_queued').slice(-2);
		expect(held).toMatchObject([
			{ queued: { id: second.queued!.id, holdReason: 'stopped' } },
			{ queued: { id: third.queued!.id, holdReason: 'stopped' } }
		]);
		expect(log.at(-1)!.type).toBe('run_finished');
		await executor.sweepChatRuns();
		await executor.settleChatRunsForTests();
		expect(await userTexts(conversation.id)).toEqual(['First']);

		const resumed = await queueText('Third', third.queued!.id);
		expect(resumed).toMatchObject({ queued: null, message: { id: third.queued!.id } });
		await executor.settleChatRunsForTests();
		expect(await userTexts(conversation.id)).toEqual(['First', 'Third']);
		expect((await queuedOf(conversation.id)).map((row) => row.text)).toEqual(['Second']);
	});

	it('goes on after a run that failed', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		let release!: () => void;
		const hold = new Promise<void>((resolve) => (release = resolve));
		fakeClaude([
			async () => {
				await hold;
				throw new Error('broken');
			},
			message([textBlock('Second answer')], 'end_turn')
		]);
		const first = await service.postMessage(user.id, conversation.id, {
			id: randomUUID(),
			text: 'First'
		});
		await service.queueMessage(user.id, conversation.id, { id: randomUUID(), text: 'Second' });
		release();
		await executor.settleChatRunsForTests();
		expect((await runOf(first.run.id)).status).toBe('failed');
		expect(await userTexts(conversation.id)).toEqual(['First', 'Second']);
	});

	it('waits while a run asks for confirmation and goes on after the decision', async () => {
		const { user, conversation, release, queueText, fake } = await busyChat();
		const food = await seedFood(user.id);
		const entry = await seedEntry(user.id, food.id);
		const remove = toolUse('delete_entry', { entryId: entry.id });
		fake.queue.push(
			message([remove], 'tool_use'),
			message([textBlock('Deleted')], 'end_turn'),
			message([textBlock('Third answer')], 'end_turn')
		);
		await queueText('Delete it');
		await queueText('Third');
		release();
		await executor.settleChatRunsForTests();
		expect((await queuedOf(conversation.id)).map((row) => row.text)).toEqual(['Third']);
		const later = await queueText('Fourth');
		expect(later.queued).not.toBeNull();
		await service.removeQueuedMessage(user.id, conversation.id, later.queued!.id);

		const [action] = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.toolUseId, remove.id as string));
		expect(action!.actionStatus).toBe('pending');
		await service.decideAction(user.id, action!.id, 'approve');
		await executor.settleChatRunsForTests();
		expect(await userTexts(conversation.id)).toEqual(['First', 'Delete it', 'Third']);
		expect(await queuedOf(conversation.id)).toEqual([]);
	});

	it('holds the queue when chat closes before its turn', async () => {
		const { user, conversation, release, queueText } = await busyChat();
		await queueText('Second');
		await db.update(claudeAccess).set({ enabled: false }).where(eq(claudeAccess.userId, user.id));
		release();
		await executor.settleChatRunsForTests();
		expect((await queuedOf(conversation.id)).map((row) => row.holdReason)).toEqual([
			'chat_unavailable'
		]);
		expect(await userTexts(conversation.id)).toEqual(['First']);
		const [run] = await db
			.select()
			.from(chatRuns)
			.where(and(eq(chatRuns.conversationId, conversation.id), eq(chatRuns.status, 'queued')));
		expect(run).toBeUndefined();
	});

	it('goes on in the sweep when a restart left the queue behind', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		fakeClaude([
			message([textBlock('First answer')], 'end_turn'),
			message([textBlock('Second answer')], 'end_turn')
		]);
		await db.insert(chatQueuedMessages).values(
			['First', 'Second'].map((text, index) => ({
				id: randomUUID(),
				conversationId: conversation.id,
				userId: user.id,
				text,
				context: { date: null, timezone: null, locale: 'en' },
				createdAt: new Date(Date.now() - 10_000 + index)
			}))
		);
		await executor.sweepChatRuns();
		await executor.settleChatRunsForTests();
		expect(await userTexts(conversation.id)).toEqual(['First', 'Second']);
	});

	it('starts a message once when the end of a run and the sweep race', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([message([textBlock('Answer')], 'end_turn')]);
		await db.insert(chatQueuedMessages).values({
			id: randomUUID(),
			conversationId: conversation.id,
			userId: user.id,
			text: 'Once',
			context: { date: null, timezone: null, locale: 'en' }
		});
		await Promise.all(Array.from({ length: 4 }, () => executor.continueQueue(conversation.id)));
		await executor.settleChatRunsForTests();
		expect(fake.calls).toHaveLength(1);
		expect(await userTexts(conversation.id)).toEqual(['Once']);
	});

	it('takes ten messages, counts them against the chat and the day, and removes one', async () => {
		const { user, conversation, release, queueText, fake } = await busyChat();
		await db
			.insert(schema.chatMessageLog)
			.values(Array.from({ length: 49 }, () => ({ userId: user.id })));
		const waiting: string[] = [];
		for (let index = 0; index < 10; index++) {
			waiting.push((await queueText(`Message ${index}`)).queued!.id);
		}
		await expect(queueText('One too many')).rejects.toMatchObject({
			code: 'daily_limit_reached'
		});
		await db.delete(schema.chatMessageLog).where(eq(schema.chatMessageLog.userId, user.id));
		await expect(queueText('One too many')).rejects.toMatchObject({
			code: 'queue_full',
			status: 409
		});

		await service.removeQueuedMessage(user.id, conversation.id, waiting[0]!);
		await expect(
			service.removeQueuedMessage(user.id, conversation.id, waiting[0]!)
		).rejects.toMatchObject({ code: 'queued_message_not_found', status: 404 });
		expect((await eventsOf(conversation.id)).at(-1)).toMatchObject({
			type: 'queue_removed',
			messageId: waiting[0]
		});
		await db.insert(chatMessages).values(
			Array.from({ length: 30 }, () => ({
				conversationId: conversation.id,
				userId: user.id,
				role: 'user',
				parts: []
			}))
		);
		await expect(queueText('Does not fit')).rejects.toMatchObject({
			code: 'conversation_too_long'
		});

		fake.queue.push(message([textBlock('Next answer')], 'end_turn'));
		const other = await seedUser(db);
		await expect(
			service.removeQueuedMessage(other.id, conversation.id, waiting[1]!)
		).rejects.toMatchObject({ code: 'conversation_not_found' });
		await service.deleteConversation(user.id, conversation.id);
		release();
		await executor.settleChatRunsForTests();
		expect(fake.calls).toHaveLength(1);
		expect(await queuedOf(conversation.id)).toEqual([]);
	});

	it('refuses the queue of another user, also through the id of a waiting message', async () => {
		const { user, conversation, release, queueText } = await busyChat([
			message([textBlock('Second answer')], 'end_turn')
		]);
		const { queued } = await queueText('Private');
		const intruder = await seedUser(db);
		const own = await newConversation(intruder.id);
		const text = 'Mine';
		await expect(
			service.queueMessage(intruder.id, conversation.id, { id: randomUUID(), text })
		).rejects.toMatchObject({ status: 404, code: 'conversation_not_found' });
		await expect(
			service.queueMessage(intruder.id, own.id, { id: queued!.id, text })
		).rejects.toMatchObject({ status: 409, code: 'message_id_conflict' });
		await expect(
			service.removeQueuedMessage(intruder.id, own.id, queued!.id)
		).rejects.toMatchObject({ status: 404, code: 'queued_message_not_found' });
		const detail = await service.getConversationDetail(user.id, conversation.id);
		expect(detail.queuedMessages.map((waiting) => waiting.text)).toEqual(['Private']);
		release();
		await executor.settleChatRunsForTests();
	});

	it('takes a stop, a resend and a removal at the same moment', async () => {
		const { user, conversation, first, queueText } = await busyChat([
			message([textBlock('Second answer')], 'end_turn')
		]);
		const { queued: second } = await queueText('Second');
		const { queued: third } = await queueText('Third');
		await db
			.update(chatQueuedMessages)
			.set({ holdReason: 'stopped' })
			.where(eq(chatQueuedMessages.id, second!.id));
		await Promise.all([
			service.cancelRun(user.id, first.run.id),
			queueText('Second', second!.id),
			service.removeQueuedMessage(user.id, conversation.id, third!.id)
		]);
		await executor.settleChatRunsForTests();
		expect((await runOf(first.run.id)).status).toBe('cancelled');
		const left = (await queuedOf(conversation.id)).map((row) => row.text);
		expect([...(await userTexts(conversation.id)), ...left]).toEqual(['First', 'Second']);
	});

	it('says so when the message to remove already started', async () => {
		const { user, conversation, first, release } = await busyChat();
		await expect(
			service.removeQueuedMessage(user.id, conversation.id, first.message.id)
		).rejects.toMatchObject({ code: 'message_started', status: 409 });
		release();
		await executor.settleChatRunsForTests();
	});

	it('keeps a queued photo from the clean-up, sends it, and deletes it with a removed message', async () => {
		const { mkdir, writeFile, utimes } = await import('node:fs/promises');
		const { existsSync } = await import('node:fs');
		const { join } = await import('node:path');
		const { UPLOAD_DIR } = await import('$lib/server/images');
		const { cleanupOrphanedImages } = await import('$lib/server/image-cleanup');
		await mkdir(UPLOAD_DIR, { recursive: true });
		const { user, conversation, fake, release } = await busyChat([
			message([textBlock('A photo')], 'end_turn')
		]);
		const source = `${randomUUID()}.webp`;
		await writeFile(join(UPLOAD_DIR, source), new Uint8Array([1, 2, 3, 4]));
		await db.insert(schema.uploads).values({ filename: source, userId: user.id, sizeBytes: 4 });
		const queueWithPhoto = (text: string) =>
			service.queueMessage(user.id, conversation.id, {
				id: randomUUID(),
				text,
				imageFilenames: [source]
			});
		const kept = await queueWithPhoto('What is this?');
		const removed = await queueWithPhoto('And this?');
		const file = (url: string) => join(UPLOAD_DIR, url.slice('/uploads/'.length));
		const keptFile = file(kept.queued!.imageUrls[0]!);
		const removedFile = file(removed.queued!.imageUrls[0]!);
		expect(keptFile).not.toBe(join(UPLOAD_DIR, source));

		const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
		await Promise.all([keptFile, removedFile].map((path) => utimes(path, old, old)));
		await cleanupOrphanedImages();
		expect(existsSync(keptFile)).toBe(true);

		await service.removeQueuedMessage(user.id, conversation.id, removed.queued!.id);
		expect(existsSync(removedFile)).toBe(false);
		expect(existsSync(keptFile)).toBe(true);

		release();
		await executor.settleChatRunsForTests();
		const turn = fake.calls[1]!.messages.at(-1)!.content as Anthropic.ContentBlockParam[];
		expect(turn[0]).toMatchObject({ type: 'image' });
		const [stored] = await db
			.select()
			.from(chatMessages)
			.where(eq(chatMessages.id, kept.queued!.id));
		expect(stored!.imageUrls).toEqual(kept.queued!.imageUrls);
	});
});

describe('limits and gates', () => {
	it('rejects a message while a run is active', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		let release!: () => void;
		const hold = new Promise<void>((resolve) => (release = resolve));
		fakeClaude([
			async () => {
				await hold;
				return message([textBlock('Done')], 'end_turn');
			}
		]);
		await service.postMessage(user.id, conversation.id, { id: randomUUID(), text: 'One' });
		await expect(
			service.postMessage(user.id, conversation.id, { id: randomUUID(), text: 'Two' })
		).rejects.toMatchObject({ code: 'run_active', status: 409 });
		release();
		await executor.settleChatRunsForTests();
	});

	it('rejects messages without budget, over the daily cap or in a full conversation', async () => {
		const tiny = await seedUser(db, { budget: 0.5 });
		const small = await newConversation(tiny.id);
		await expect(
			service.postMessage(tiny.id, small.id, { id: randomUUID(), text: 'Hi' })
		).rejects.toMatchObject({ code: 'budget_exhausted', status: 403 });

		const blocked = await seedUser(db, { access: false });
		const other = await newConversation(blocked.id);
		await expect(
			service.postMessage(blocked.id, other.id, { id: randomUUID(), text: 'Hi' })
		).rejects.toMatchObject({ code: 'chat_unavailable' });

		const busy = await seedUser(db);
		const conversation = await newConversation(busy.id);
		await db
			.insert(schema.chatMessageLog)
			.values(Array.from({ length: 60 }, () => ({ userId: busy.id })));
		await expect(
			service.postMessage(busy.id, conversation.id, { id: randomUUID(), text: 'Hi' })
		).rejects.toMatchObject({ code: 'daily_limit_reached', status: 429 });
		await db
			.update(schema.chatMessageLog)
			.set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
			.where(eq(schema.chatMessageLog.userId, busy.id));
		await db.insert(chatMessages).values(
			Array.from({ length: 40 }, () => ({
				conversationId: conversation.id,
				userId: busy.id,
				role: 'user',
				parts: []
			}))
		);
		await expect(
			service.postMessage(busy.id, conversation.id, { id: randomUUID(), text: 'Hi' })
		).rejects.toMatchObject({ code: 'conversation_too_long', status: 409 });
	});

	it('keeps counting messages of deleted conversations against the daily limit', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		fakeClaude([message([textBlock('Hi')], 'end_turn')]);
		await send(user.id, conversation.id, 'Hello');
		await service.deleteConversation(user.id, conversation.id);
		const [logged] = await db
			.select({ count: sql<number>`count(*)`.mapWith(Number) })
			.from(schema.chatMessageLog)
			.where(eq(schema.chatMessageLog.userId, user.id));
		expect(logged!.count).toBe(1);
	});

	it('rejects a message that does not fit without touching the pending confirmation', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		const entry = await seedEntry(user.id, food.id);
		const conversation = await newConversation(user.id);
		const remove = toolUse('delete_entry', { entryId: entry.id });
		fakeClaude([message([remove], 'tool_use')]);
		const accepted = await send(user.id, conversation.id, 'Delete it');
		await db.insert(chatMessages).values(
			Array.from({ length: 39 }, () => ({
				conversationId: conversation.id,
				userId: user.id,
				role: 'user',
				parts: []
			}))
		);
		await expect(
			service.postMessage(user.id, conversation.id, { id: randomUUID(), text: 'Keep it' })
		).rejects.toMatchObject({ code: 'conversation_too_long' });
		expect((await runOf(accepted.run.id)).status).toBe('awaiting_confirmation');
		const [action] = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.toolUseId, remove.id as string));
		expect(action!.actionStatus).toBe('pending');
	});

	it('rejects images that are not the user’s uploads', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		await expect(
			service.postMessage(user.id, conversation.id, {
				id: randomUUID(),
				text: 'What is this?',
				imageFilenames: [`${randomUUID()}.webp`]
			})
		).rejects.toMatchObject({ code: 'invalid_image', status: 400 });
	});
});

describe('isolation', () => {
	it('never lets another user read or act on a conversation, run or action', async () => {
		const owner = await seedUser(db);
		const intruder = await seedUser(db);
		const food = await seedFood(owner.id);
		const entry = await seedEntry(owner.id, food.id);
		const conversation = await newConversation(owner.id);
		const remove = toolUse('delete_entry', { entryId: entry.id });
		fakeClaude([message([remove], 'tool_use')]);
		const accepted = await send(owner.id, conversation.id, 'Delete it');
		const [action] = await db
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.toolUseId, remove.id as string));

		await expect(service.getConversationDetail(intruder.id, conversation.id)).rejects.toMatchObject(
			{
				status: 404,
				code: 'conversation_not_found'
			}
		);
		await expect(
			service.postMessage(intruder.id, conversation.id, { id: randomUUID(), text: 'Hi' })
		).rejects.toMatchObject({ status: 404 });
		await expect(service.decideAction(intruder.id, action!.id, 'approve')).rejects.toMatchObject({
			status: 404,
			code: 'action_not_found'
		});
		await expect(service.cancelRun(intruder.id, accepted.run.id)).rejects.toMatchObject({
			status: 404,
			code: 'run_not_found'
		});
		await expect(service.deleteConversation(intruder.id, conversation.id)).rejects.toMatchObject({
			status: 404
		});
		expect(await store.renameConversation(intruder.id, conversation.id, 'Mine')).toBeNull();
		const listing = await store.listConversations(intruder.id, 50, 0);
		expect(listing.total).toBe(0);
		expect(await db.select().from(foodEntries).where(eq(foodEntries.id, entry.id))).toHaveLength(1);

		const intruderConversation = await newConversation(intruder.id);
		fakeClaude([
			message([toolUse('delete_entry', { entryId: entry.id })], 'tool_use'),
			message([textBlock('No')], 'end_turn')
		]);
		const attempt = await send(intruder.id, intruderConversation.id, 'Delete entry');
		expect((await runOf(attempt.run.id)).status).toBe('completed');
		expect(await db.select().from(foodEntries).where(eq(foodEntries.id, entry.id))).toHaveLength(1);
	});

	it('reuses a conversation id only for its owner', async () => {
		const owner = await seedUser(db);
		const other = await seedUser(db);
		const id = randomUUID();
		expect(await store.createConversation(owner.id, { id })).toMatchObject({ created: true });
		expect(await store.createConversation(owner.id, { id })).toMatchObject({ created: false });
		expect(await store.createConversation(other.id, { id })).toEqual({ conflict: true });
	});
});

describe('stop reasons', () => {
	const serverSearch = (id: string) => ({
		type: 'server_tool_use',
		id,
		name: 'web_search',
		input: { query: 'skyr protein' }
	});
	const searchResult = (id: string) => ({
		type: 'web_search_tool_result',
		tool_use_id: id,
		content: [
			{
				type: 'web_search_result',
				title: 'Skyr',
				url: 'https://example.test',
				encrypted_content: 'x',
				page_age: null
			}
		]
	});

	it('continues a paused turn, shows web search as a tool and persists the turn once finished', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([
			message([serverSearch('srvtoolu_1')], 'pause_turn'),
			message([searchResult('srvtoolu_1'), textBlock('Skyr has about 11 g protein.')], 'end_turn')
		]);
		const accepted = await send(user.id, conversation.id, 'Protein in skyr?');
		expect((await runOf(accepted.run.id)).status).toBe('completed');
		expect(fake.calls[1]!.messages.at(-1)).toMatchObject({ role: 'assistant' });
		const [assistant] = await db
			.select()
			.from(chatMessages)
			.where(
				and(eq(chatMessages.conversationId, conversation.id), eq(chatMessages.role, 'assistant'))
			);
		const parts = assistant!.parts as Array<Record<string, unknown>>;
		expect(parts.map((part) => [part.type, part.name ?? null, part.status ?? null])).toEqual([
			['tool', 'web_search', 'ok'],
			['text', null, null]
		]);
		expect(parts[0]!.label).toBe('Searching the web');
		const raw = await rawOf(conversation.id);
		expect(raw.map((row) => row.role)).toEqual(['user', 'assistant', 'assistant']);
	});

	it('ends with output_limit and keeps a cut-off tool call out of the transcript', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		fakeClaude([
			message([textBlock('Here is'), toolUse('search_foods', { query: 'x' })], 'max_tokens')
		]);
		const accepted = await send(user.id, conversation.id);
		expect(await runOf(accepted.run.id)).toMatchObject({
			status: 'completed',
			reason: 'output_limit'
		});
		expect((await rawOf(conversation.id)).map((row) => row.role)).toEqual(['user']);
	});

	it('asks for the longest answer an admin set, and for less when little budget is left', async () => {
		const longestFor = async (budget?: number) => {
			const user = await seedUser(db, budget === undefined ? {} : { budget });
			const conversation = await newConversation(user.id);
			const fake = fakeClaude([message([textBlock('Done.')], 'end_turn')]);
			const accepted = await send(user.id, conversation.id);
			expect((await runOf(accepted.run.id)).status).toBe('completed');
			return fake.calls[0]!.max_tokens;
		};
		await setChatMaxOutputTokens(db, { userId: null, label: 'cli' }, 128_000);
		expect(await longestFor()).toBe(128_000);
		expect(await longestFor(4)).toBe(64_000);
		expect(await longestFor(2)).toBe(16_000);
		await setChatMaxOutputTokens(db, { userId: null, label: 'cli' }, 32_000);
		expect(await longestFor()).toBe(32_000);
	});

	it('fails on a refusal and stops at the iteration cap', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		fakeClaude([message([], 'refusal')]);
		const refused = await send(user.id, conversation.id);
		expect(await runOf(refused.run.id)).toMatchObject({ status: 'failed', reason: 'refusal' });

		const looping = await newConversation(user.id);
		const { claudeTestConfig } = await import('./claude-helpers');
		claudeTestConfig.maxIterations = 2;
		fakeClaude([
			message([toolUse('list_meal_types', {})], 'tool_use'),
			message([toolUse('list_meal_types', {})], 'tool_use')
		]);
		const capped = await send(user.id, looping.id);
		expect(await runOf(capped.run.id)).toMatchObject({
			status: 'completed',
			reason: 'iteration_limit'
		});
		const raw = await rawOf(looping.id);
		expect(raw.map((row) => row.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
	});

	it('fails with api_error when the API errors and charges nothing for a request it answered', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const error = new Anthropic.BadRequestError(400, { type: 'error' }, 'bad', new Headers());
		fakeClaude([error]);
		const accepted = await send(user.id, conversation.id);
		expect(await runOf(accepted.run.id)).toMatchObject({ status: 'failed', reason: 'api_error' });
		const [usage] = await db.select().from(claudeUsage);
		expect(usage).toMatchObject({ status: 'failed', costUsd: 0 });
		const failure = (await eventsOf(conversation.id)).find((event) => event.type === 'error');
		expect(failure).toMatchObject({ code: 'api_error' });
	});
});

describe('a history the API would reject', () => {
	const rejection = (text: string) =>
		new Anthropic.BadRequestError(
			400,
			{ type: 'error', error: { type: 'invalid_request_error', message: text } },
			undefined,
			new Headers()
		);
	// Answers like the API: a request that breaks one of its documented rules is a 400.
	const strict =
		(
			response: Anthropic.Message | ((options: StreamOptions) => Promise<Anthropic.Message>)
		): Step =>
		(params, options) => {
			const [violation] = messagesApiViolations(params.messages, params.tools);
			if (violation) throw rejection(violation);
			return typeof response === 'function' ? response(options) : response;
		};
	const withoutCacheMarks = (params: Anthropic.MessageCreateParamsNonStreaming) =>
		JSON.parse(
			JSON.stringify(params.messages, (key, value) => (key === 'cache_control' ? undefined : value))
		) as Anthropic.MessageParam[];
	const mixedTurn = (client: ReturnType<typeof toolUse>, name = 'web_search') =>
		message(
			[
				thinkingBlock(),
				{
					type: 'server_tool_use',
					id: 'srvtoolu_1',
					name,
					input: name === 'web_fetch' ? { url: 'https://example.test/skyr' } : { query: 'skyr b12' }
				},
				client
			],
			'tool_use'
		);
	const serverSearch = (id: string) => ({
		type: 'server_tool_use',
		id,
		name: 'web_search',
		input: { query: 'skyr vitamin b12' }
	});
	const searchResult = (id: string) => ({
		type: 'web_search_tool_result',
		tool_use_id: id,
		content: []
	});
	const promptFromPosition = async (conversationId: string) => {
		const [row] = await db
			.select({ fromPosition: chatConversations.promptFromPosition })
			.from(chatConversations)
			.where(eq(chatConversations.id, conversationId));
		return row!.fromPosition;
	};
	const toolNames = (params: Anthropic.MessageCreateParamsNonStreaming) =>
		(params.tools ?? []).map((tool) => ('name' in tool ? tool.name : ''));
	const sentBlocks = (params: Anthropic.MessageCreateParamsNonStreaming) =>
		params.messages.flatMap((turn) =>
			typeof turn.content === 'string' ? [] : turn.content.map((block) => block.type)
		);

	it('keeps a conversation going whose stored history breaks the rules, without touching it', async () => {
		const { appendRaw, MISSING_TOOL_RESULT } = await import('$lib/server/claude/chat/transcript');
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const broken = [
			{ role: 'user' as const, content: [textBlock('How much B12 is in skyr?')] },
			{
				role: 'assistant' as const,
				content: [
					thinkingBlock(),
					serverSearch('srvtoolu_1'),
					toolUse('search_foods', { query: 'skyr' }, 'toolu_1')
				]
			},
			{
				role: 'assistant' as const,
				content: [searchResult('srvtoolu_1'), textBlock('About 1 µg per 100 g.')]
			}
		] as unknown as Parameters<typeof appendRaw>[3];
		await appendRaw(db, conversation.id, null, broken);
		const stored = await rawOf(conversation.id);

		const fake = fakeClaude([
			strict(message([textBlock('Here is the rest.')], 'end_turn')),
			strict(message([textBlock('Sure.')], 'end_turn'))
		]);
		const first = await send(user.id, conversation.id, 'and?');
		expect(await runOf(first.run.id)).toMatchObject({ status: 'completed', reason: null });
		const second = await send(user.id, conversation.id, 'Thanks');
		expect(await runOf(second.run.id)).toMatchObject({ status: 'completed', reason: null });

		expect(fake.calls).toHaveLength(2);
		expect(withoutCacheMarks(fake.calls[1]!).slice(0, 4)).toEqual(
			withoutCacheMarks(fake.calls[0]!)
		);
		const answered = fake.calls[0]!.messages[3]!.content as Anthropic.ContentBlockParam[];
		expect(answered[0]).toMatchObject({
			type: 'tool_result',
			tool_use_id: 'toolu_1',
			content: MISSING_TOOL_RESULT,
			is_error: true
		});
		const raw = await rawOf(conversation.id);
		expect(raw.slice(0, 3)).toEqual(stored);
		expect(raw.map((row) => row.role)).toEqual([
			'user',
			'assistant',
			'assistant',
			'user',
			'assistant',
			'user',
			'assistant'
		]);
	});

	it('answers a client tool called beside a server tool and lets the API run the server tool', async () => {
		const user = await seedUser(db);
		await seedFood(user.id, { name: 'Skyr' });
		const conversation = await newConversation(user.id);
		const search = toolUse('search_foods', { query: 'skyr' });
		const fake = fakeClaude([
			strict(message([thinkingBlock(), serverSearch('srvtoolu_1'), search], 'tool_use')),
			strict(
				message([searchResult('srvtoolu_1'), textBlock('Skyr has 11 g protein.')], 'end_turn')
			),
			strict(message([textBlock('You are welcome.')], 'end_turn'))
		]);
		const accepted = await send(user.id, conversation.id, 'Protein and B12 in skyr?');
		expect(await runOf(accepted.run.id)).toMatchObject({ status: 'completed', reason: null });
		expect(fake.calls).toHaveLength(2);
		expect(toolResultsOf(fake.calls[1]!).map((block) => block.tool_use_id)).toEqual([
			search.id as string
		]);
		expect(fake.calls[1]!.messages.at(-1)!.role).toBe('user');

		const [assistant] = await db
			.select()
			.from(chatMessages)
			.where(
				and(eq(chatMessages.conversationId, conversation.id), eq(chatMessages.role, 'assistant'))
			);
		const parts = assistant!.parts as Array<Record<string, unknown>>;
		expect(parts.map((part) => [part.type, part.name ?? null, part.status ?? null])).toEqual([
			['tool', 'web_search', 'ok'],
			['tool', 'search_foods', 'ok'],
			['text', null, null]
		]);
		expect((await rawOf(conversation.id)).map((row) => row.role)).toEqual([
			'user',
			'assistant',
			'user',
			'assistant'
		]);

		const next = await send(user.id, conversation.id, 'Thanks');
		expect(await runOf(next.run.id)).toMatchObject({ status: 'completed', reason: null });
	});

	it('drops a server tool that never ran when a run failed before it, so the next message works', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([
			strict(
				message(
					[thinkingBlock(), serverSearch('srvtoolu_1'), toolUse('search_foods', { query: 'skyr' })],
					'tool_use'
				)
			),
			rejection('invalid request'),
			strict(message([textBlock('Continuing.')], 'end_turn'))
		]);
		const failed = await send(user.id, conversation.id, 'Protein and B12 in skyr?');
		expect(await runOf(failed.run.id)).toMatchObject({ status: 'failed', reason: 'api_error' });
		expect(await promptFromPosition(conversation.id)).toBe(0);
		expect((await rawOf(conversation.id)).map((row) => row.role)).toEqual([
			'user',
			'assistant',
			'user'
		]);

		const next = await send(user.id, conversation.id, 'continue please');
		expect(await runOf(next.run.id)).toMatchObject({ status: 'completed', reason: null });
		expect(fake.calls).toHaveLength(3);
		expect(sentBlocks(fake.calls[2]!)).not.toContain('server_tool_use');
		expect(sentBlocks(fake.calls[2]!)).toContain('thinking');
	});

	it('drops the server call of a mixed turn stopped before it ran, so the next message works', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		let waiting!: () => void;
		const started = new Promise<void>((resolve) => (waiting = resolve));
		const fake = fakeClaude([
			strict(mixedTurn(toolUse('search_foods', { query: 'skyr' }))),
			strict(async (options) => {
				waiting();
				return abortable(options.signal, () => new Anthropic.APIUserAbortError());
			}),
			strict(message([textBlock('Continuing.')], 'end_turn'))
		]);
		const accepted = await service.postMessage(user.id, conversation.id, {
			id: randomUUID(),
			text: 'Protein and B12 in skyr?'
		});
		await started;
		await service.cancelRun(user.id, accepted.run.id);
		await executor.settleChatRunsForTests();
		expect(await runOf(accepted.run.id)).toMatchObject({
			status: 'cancelled',
			reason: 'user_cancelled'
		});
		expect((await rawOf(conversation.id)).map((row) => row.role)).toEqual([
			'user',
			'assistant',
			'user'
		]);

		const next = await send(user.id, conversation.id, 'and?');
		expect(await runOf(next.run.id)).toMatchObject({ status: 'completed', reason: null });
		expect(fake.calls).toHaveLength(3);
		expect(sentBlocks(fake.calls[2]!)).not.toContain('server_tool_use');
	});

	it('drops the server call of a mixed turn whose confirmation a new message superseded', async () => {
		const user = await seedUser(db);
		const food = await seedFood(user.id);
		const entry = await seedEntry(user.id, food.id);
		const conversation = await newConversation(user.id);
		const remove = toolUse('delete_entry', { entryId: entry.id });
		const fake = fakeClaude([
			strict(mixedTurn(remove)),
			strict(message([textBlock('Okay, kept.')], 'end_turn'))
		]);
		const paused = await send(user.id, conversation.id, 'Delete my yogurt and check its B12');
		expect((await runOf(paused.run.id)).status).toBe('awaiting_confirmation');

		const next = await send(user.id, conversation.id, 'Actually keep it');
		expect(await runOf(paused.run.id)).toMatchObject({ status: 'cancelled', reason: 'superseded' });
		expect(await runOf(next.run.id)).toMatchObject({ status: 'completed', reason: null });
		expect(fake.calls).toHaveLength(2);
		expect(sentBlocks(fake.calls[1]!)).not.toContain('server_tool_use');
		expect(toolResultsOf(fake.calls[1]!).map((block) => block.tool_use_id)).toEqual([remove.id]);
		expect(await db.select().from(foodEntries).where(eq(foodEntries.id, entry.id))).toHaveLength(1);
	});

	it('drops the waiting web fetch of a mixed turn once the resumed run had to go without web fetch', async () => {
		const models = await import('$lib/server/claude/models');
		models.resetWebFetchForTests();
		try {
			const user = await seedUser(db);
			const food = await seedFood(user.id);
			const entry = await seedEntry(user.id, food.id);
			const conversation = await newConversation(user.id);
			const remove = toolUse('delete_entry', { entryId: entry.id });
			const fake = fakeClaude([strict(mixedTurn(remove, 'web_fetch'))]);
			const paused = await send(user.id, conversation.id, 'Delete my yogurt, then read this page');
			const [action] = await db
				.select()
				.from(chatToolCalls)
				.where(eq(chatToolCalls.toolUseId, remove.id as string));

			models.resetWebFetchForTests();
			fake.queue.push(
				rejection("tools.1: 'web_fetch_20260209' is not supported"),
				strict(message([textBlock('Deleted.')], 'end_turn'))
			);
			await service.decideAction(user.id, action!.id, 'approve');
			await executor.settleChatRunsForTests();
			expect(await runOf(paused.run.id)).toMatchObject({ status: 'completed', reason: null });
			expect(fake.calls).toHaveLength(3);
			const [, withFetch, withoutFetch] = fake.calls;
			expect(sentBlocks(withFetch!)).toContain('server_tool_use');
			expect(toolNames(withoutFetch!)).not.toContain('web_fetch');
			expect(sentBlocks(withoutFetch!)).not.toContain('server_tool_use');
			expect(models.isWebFetchRejected()).toBe(true);
		} finally {
			models.resetWebFetchForTests();
		}
	});

	it('goes on without the earlier thinking once the API rejects the rebuilt history, and stays so', async () => {
		const Sentry = await import('@sentry/sveltekit');
		vi.mocked(Sentry.captureException).mockClear();
		vi.mocked(Sentry.captureMessage).mockClear();
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		const fake = fakeClaude([
			message([thinkingBlock(), textBlock('First answer')], 'end_turn'),
			rejection('messages.1.content.0: Invalid `signature` in `thinking` block'),
			message([thinkingBlock(), textBlock('Second answer')], 'end_turn'),
			message([textBlock('Third answer')], 'end_turn')
		]);
		await send(user.id, conversation.id, 'First');
		const second = await send(user.id, conversation.id, 'Second');
		expect(await runOf(second.run.id)).toMatchObject({ status: 'completed', reason: null });
		expect(sentBlocks(fake.calls[1]!)).toContain('thinking');
		expect(sentBlocks(fake.calls[2]!)).not.toContain('thinking');
		expect(await promptFromPosition(conversation.id)).toBe(3);

		const third = await send(user.id, conversation.id, 'Third');
		expect(await runOf(third.run.id)).toMatchObject({ status: 'completed', reason: null });
		const replayed = fake.calls[3]!.messages;
		expect(sentBlocks({ ...fake.calls[3]!, messages: replayed.slice(0, 3) })).not.toContain(
			'thinking'
		);
		expect(replayed[3]).toMatchObject({
			role: 'assistant',
			content: [thinkingBlock(), textBlock('Second answer')]
		});

		expect(vi.mocked(Sentry.captureException)).not.toHaveBeenCalled();
		expect(vi.mocked(Sentry.captureMessage)).toHaveBeenCalledWith(
			expect.stringContaining('rebuilt chat history'),
			expect.objectContaining({
				extra: {
					apiErrorType: 'invalid_request_error',
					apiErrorMessage: 'messages.1.content.0: Invalid `signature` in `thinking` block',
					repairs: {}
				}
			})
		);
	});
});

describe('server-sent events', () => {
	it('replays stored events and follows new ones', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		fakeClaude([message([textBlock('First')], 'end_turn')]);
		await send(user.id, conversation.id, 'One');
		const { chatEventStream } = await import('$lib/server/claude/chat/stream');
		const abort = new AbortController();
		const reader = chatEventStream(user.id, conversation.id, 2, abort.signal, {
			heartbeatMs: 50,
			pollMs: 1000,
			maxDurationMs: 5000
		}).getReader();
		const decoder = new TextDecoder();
		let text = '';
		const readUntil = async (needle: string) => {
			while (!text.includes(needle)) {
				const { value, done } = await reader.read();
				if (done) throw new Error('stream ended');
				text += decoder.decode(value);
			}
		};
		await readUntil('event: run_finished');
		expect(text.startsWith('retry: 3000')).toBe(true);
		expect(text).not.toContain('id: 2\n');
		expect(text).toContain('id: 3\nevent: text_delta\n');
		fakeClaude([message([textBlock('Second')], 'end_turn')]);
		await send(user.id, conversation.id, 'Two');
		await readUntil('"text":"Second"');
		await readUntil(': ping');
		abort.abort();
		while (!(await reader.read()).done);
	});
});

describe('replay and lifecycle', () => {
	it('lists events after a seq and serves an in-progress message folded up to lastSeq', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		fakeClaude([message([textBlock('One two three')], 'end_turn')]);
		await send(user.id, conversation.id);
		const all = await events.listEvents(conversation.id, 0, 500);
		const tail = await events.listEvents(conversation.id, 3, 500);
		expect(tail.map((event) => event.seq)).toEqual(all.slice(3).map((event) => event.seq));
		const detail = await service.getConversationDetail(user.id, conversation.id);
		expect(detail.lastSeq).toBe(all.at(-1)!.seq);
		expect(detail.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
		expect(detail.capability.available).toBe(true);
	});

	it('exports the conversations and removes everything with the account', async () => {
		const user = await seedUser(db);
		const conversation = await newConversation(user.id);
		fakeClaude([message([textBlock('Hello there')], 'end_turn')]);
		await send(user.id, conversation.id, 'Hi');

		const { strFromU8 } = await import('fflate');
		const archive = await unzipStream(await exporter.buildAccountExport(user.id));
		const data = JSON.parse(strFromU8(archive['bissbilanz.json']!));
		expect(data.chatConversations).toHaveLength(1);
		expect(data.chatMessages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant']);

		await account.deleteAccount(user.id);
		const [left] = await db
			.select({ count: sql<number>`count(*)`.mapWith(Number) })
			.from(chatConversations);
		expect(left!.count).toBe(0);
		const [usage] = await db.select().from(claudeUsage);
		expect(usage).toMatchObject({ userId: null, chatConversationId: null });
	});
});
