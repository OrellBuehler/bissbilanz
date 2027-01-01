import { beforeEach, describe, expect, test, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { createMockDB } from '../../helpers/mock-db';
import { chatQueuedMessages, type ChatQueuedMessage } from '$lib/server/schema';

const h = vi.hoisted(() => ({
	getChatGateState: vi.fn(),
	getUserTimeZone: vi.fn(),
	loadChatApprovals: vi.fn(),
	appendEvents: vi.fn(),
	notifyConversation: vi.fn(),
	getActiveRun: vi.fn(),
	hasRoom: vi.fn(),
	storeTurn: vi.fn()
}));

const { db, queueResults, reset, getCalls } = createMockDB();

vi.mock('$lib/server/db', () => ({ getDB: () => db }));
vi.mock('$lib/server/preferences', () => ({ getUserTimeZone: h.getUserTimeZone }));
vi.mock('$lib/server/claude/chat/approvals', () => ({ loadChatApprovals: h.loadChatApprovals }));
vi.mock('$lib/server/claude/chat/capability', () => ({ getChatGateState: h.getChatGateState }));
vi.mock('$lib/server/claude/chat/events', () => ({
	appendEvents: h.appendEvents,
	notifyConversation: h.notifyConversation
}));
vi.mock('$lib/server/claude/chat/store', () => ({ getActiveRun: h.getActiveRun }));
vi.mock('$lib/server/claude/chat/turns', () => ({
	hasRoom: h.hasRoom,
	storeTurn: h.storeTurn
}));

const queue = await import('$lib/server/claude/chat/queue');

const CID = 'conv-1';
const T = new Date('2026-12-22T10:00:00.000Z');
const CONTEXT = { date: '2026-12-22', timezone: 'Europe/Zurich', locale: 'de' };

const row = (overrides: Partial<ChatQueuedMessage> = {}): ChatQueuedMessage => ({
	id: 'queued-1',
	conversationId: CID,
	userId: 'user-1',
	text: 'And a coffee',
	imageUrls: null,
	imageBytes: 0,
	context: CONTEXT,
	holdReason: null,
	createdAt: T,
	...overrides
});

const conversation = { id: CID, userId: 'user-1', title: 'Lunch' };
const callsOf = (method: string) => getCalls().filter((call) => call.method === method);
const sqlOf = (value: unknown) => new PgDialect().sqlToQuery(value as SQL);

beforeEach(() => {
	reset();
	for (const fn of Object.values(h)) fn.mockReset();
	h.getChatGateState.mockResolvedValue({ available: true, blockedBy: null });
	h.getUserTimeZone.mockResolvedValue('Europe/Zurich');
	h.loadChatApprovals.mockResolvedValue({ all: true });
	h.getActiveRun.mockResolvedValue(null);
	h.hasRoom.mockResolvedValue(true);
	h.appendEvents.mockResolvedValue([{ seq: 9 }]);
	h.storeTurn.mockResolvedValue({ message: {}, run: { id: 'run-2' }, seq: 9 });
});

describe('serializeQueued', () => {
	test('gives an empty photo list and an ISO time', () => {
		expect(queue.serializeQueued(row())).toEqual({
			id: 'queued-1',
			conversationId: CID,
			text: 'And a coffee',
			imageUrls: [],
			holdReason: null,
			createdAt: '2026-12-22T10:00:00.000Z'
		});
	});

	test('keeps the photos and the reason it is held', () => {
		expect(
			queue.serializeQueued(row({ imageUrls: ['/uploads/a.webp'], holdReason: 'stopped' }))
		).toMatchObject({ imageUrls: ['/uploads/a.webp'], holdReason: 'stopped' });
	});
});

describe('chatGateCode', () => {
	test.each([
		['user_budget_exhausted', 'budget_exhausted'],
		['global_budget_exhausted', 'budget_exhausted'],
		['no_access', 'chat_unavailable'],
		[null, 'chat_unavailable']
	])('%s reads as %s', (blockedBy, code) => {
		expect(queue.chatGateCode({ blockedBy } as never)).toBe(code);
	});
});

describe('reading the queue', () => {
	test('lists a conversation oldest first, ties by id', async () => {
		queueResults([[row()]]);
		await expect(queue.listQueued(db as never, CID)).resolves.toEqual([row()]);
		expect(callsOf('orderBy')[0]!.args.map((arg) => sqlOf(arg).sql)).toEqual([
			'"chat_queued_messages"."created_at" asc',
			'"chat_queued_messages"."id" asc'
		]);
	});

	test('counts messages, waiting ones, photos and their bytes', async () => {
		queueResults([[{ messages: 3, waiting: 2, images: 4, imageBytes: 500 }]]);
		await expect(queue.queueSize(db as never, CID)).resolves.toEqual({
			messages: 3,
			waiting: 2,
			images: 4,
			imageBytes: 500
		});
	});

	test('reads a missing count row as an empty queue', async () => {
		queueResults([[], []]);
		await expect(queue.queueSize(db as never, CID)).resolves.toEqual({
			messages: 0,
			waiting: 0,
			images: 0,
			imageBytes: 0
		});
		await expect(queue.queuedByUser('user-1')).resolves.toBe(0);
	});

	test('counts what a user has queued over all conversations', async () => {
		queueResults([[{ count: '7' }]]);
		await expect(queue.queuedByUser('user-1')).resolves.toBe(7);
		const where = sqlOf(callsOf('where')[0]!.args[0]);
		expect(where.sql).toBe('"chat_queued_messages"."user_id" = $1');
		expect(where.params).toEqual(['user-1']);
	});

	test('names every conversation with a message that waits by itself', async () => {
		queueResults([[{ conversationId: 'a' }, { conversationId: 'b' }]]);
		await expect(queue.conversationsWithWaitingMessages()).resolves.toEqual(['a', 'b']);
		expect(sqlOf(callsOf('where')[0]!.args[0]).sql).toBe(
			'"chat_queued_messages"."hold_reason" is null'
		);
	});
});

describe('holdQueue', () => {
	test('holds only the messages that still wait and announces them oldest first', async () => {
		const later = new Date(T.getTime() + 1000);
		queueResults([
			[
				row({ id: 'c', createdAt: later, holdReason: 'stopped' }),
				row({ id: 'b', holdReason: 'stopped' }),
				row({ id: 'a', holdReason: 'stopped' })
			]
		]);
		const events = await queue.holdQueue(db as never, CID, 'stopped');
		expect(callsOf('update')[0]!.args[0]).toBe(chatQueuedMessages);
		expect(callsOf('set')[0]!.args[0]).toEqual({ holdReason: 'stopped' });
		expect(sqlOf(callsOf('where')[0]!.args[0]).sql).toContain('"hold_reason" is null');
		expect(events.map((event) => event.type === 'message_queued' && event.queued.id)).toEqual([
			'a',
			'b',
			'c'
		]);
	});
});

describe('startNextQueued', () => {
	test('does nothing when no message waits', async () => {
		queueResults([[]]);
		await expect(queue.startNextQueued(CID)).resolves.toBeNull();
		expect(h.getChatGateState).not.toHaveBeenCalled();
		expect(callsOf('transaction')).toHaveLength(0);
	});

	test('does nothing while a run is active', async () => {
		h.getActiveRun.mockResolvedValue({ id: 'run-1' });
		queueResults([[row()]]);
		await expect(queue.startNextQueued(CID)).resolves.toBeNull();
		expect(callsOf('transaction')).toHaveLength(0);
	});

	test('stores the oldest message as the next turn, with the time it was written', async () => {
		const next = row({ imageUrls: ['/uploads/a.webp'], imageBytes: 1336 });
		queueResults([[next], [conversation], [next]]);
		await expect(queue.startNextQueued(CID)).resolves.toEqual({
			runId: 'run-2',
			userId: 'user-1'
		});
		expect(h.hasRoom.mock.calls[0]!.slice(1)).toEqual([CID, 1, 1336]);
		expect(h.storeTurn.mock.calls[0]!.slice(1)).toEqual([
			conversation,
			{
				id: 'queued-1',
				userId: 'user-1',
				text: 'And a coffee',
				imageUrls: ['/uploads/a.webp'],
				imageBytes: 1336,
				context: CONTEXT,
				timeZone: 'Europe/Zurich',
				receivedAt: T,
				approvals: { all: true }
			}
		]);
		expect(callsOf('for')[0]!.args).toEqual(['update']);
		expect(h.notifyConversation).toHaveBeenCalledWith(CID);
	});

	test.each([
		['the conversation is gone', [[row()], []]],
		['the message was removed meanwhile', [[row()], [conversation], []]]
	])('starts nothing when %s', async (_, results) => {
		queueResults(results);
		await expect(queue.startNextQueued(CID)).resolves.toBeNull();
		expect(h.storeTurn).not.toHaveBeenCalled();
	});

	test('starts nothing when another run won the lock', async () => {
		h.getActiveRun.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'run-9' });
		queueResults([[row()], [conversation]]);
		await expect(queue.startNextQueued(CID)).resolves.toBeNull();
		expect(h.storeTurn).not.toHaveBeenCalled();
	});

	test.each([
		[
			'the budget is spent',
			{ available: false, blockedBy: 'user_budget_exhausted' },
			true,
			'budget_exhausted'
		],
		['chat is closed', { available: false, blockedBy: 'no_access' }, true, 'chat_unavailable'],
		['the chat is full', { available: true, blockedBy: null }, false, 'conversation_too_long']
	])('holds the whole queue when %s', async (_, gate, room, reason) => {
		h.getChatGateState.mockResolvedValue(gate);
		h.hasRoom.mockResolvedValue(room);
		const held = [row({ holdReason: reason }), row({ id: 'queued-2', holdReason: reason })];
		queueResults([[row()], [conversation], [row()], held]);
		await expect(queue.startNextQueued(CID)).resolves.toBeNull();
		expect(callsOf('set')[0]!.args[0]).toEqual({ holdReason: reason });
		expect(h.appendEvents.mock.calls[0]![2]).toEqual(
			held.map((message) => ({ type: 'message_queued', queued: queue.serializeQueued(message) }))
		);
		expect(h.storeTurn).not.toHaveBeenCalled();
		expect(h.notifyConversation).toHaveBeenCalledWith(CID);
	});
});
