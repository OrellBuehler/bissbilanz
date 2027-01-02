import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StreamItem } from '$lib/chat/sse';
import type {
	ChatConversationDetail,
	ChatConversationListItem,
	ChatEvent,
	ChatMessage,
	ChatMessagePart,
	ChatQueuedMessage,
	ChatRun
} from '$lib/chat/types';

const mocks = vi.hoisted(() => ({
	listConversations: vi.fn(),
	createConversation: vi.fn(),
	getConversation: vi.fn(),
	renameConversation: vi.fn(),
	deleteConversation: vi.fn(),
	sendMessage: vi.fn(),
	queueMessage: vi.fn(),
	removeQueuedMessage: vi.fn(),
	cancelRun: vi.fn(),
	decideAction: vi.fn(),
	stream: vi.fn(),
	poll: vi.fn(),
	refreshChatChanges: vi.fn(),
	drainEverything: vi.fn(),
	serverIsHealthy: vi.fn(),
	uploadPhotos: vi.fn(),
	fetchRemote: vi.fn(),
	cachedChatCapability: vi.fn(),
	captureException: vi.fn(),
	addBreadcrumb: vi.fn()
}));

vi.mock('@sentry/sveltekit', () => ({
	captureException: mocks.captureException,
	addBreadcrumb: mocks.addBreadcrumb
}));
vi.mock('$lib/chat/api', () => ({
	chatApi: {
		listConversations: mocks.listConversations,
		createConversation: mocks.createConversation,
		getConversation: mocks.getConversation,
		renameConversation: mocks.renameConversation,
		deleteConversation: mocks.deleteConversation,
		sendMessage: mocks.sendMessage,
		queueMessage: mocks.queueMessage,
		removeQueuedMessage: mocks.removeQueuedMessage,
		cancelRun: mocks.cancelRun,
		decideAction: mocks.decideAction
	},
	chatEventSource: { stream: mocks.stream, poll: mocks.poll }
}));
vi.mock('$lib/chat/data-refresh', () => ({ refreshChatChanges: mocks.refreshChatChanges }));
vi.mock('$lib/chat/photos', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/chat/photos')>()),
	readPreview: async (file: File) => `data:image/png;name=${file.name}`
}));
vi.mock('$lib/stores/sync', () => ({ drainEverything: mocks.drainEverything }));
vi.mock('$lib/stores/server-health', () => ({ serverIsHealthy: mocks.serverIsHealthy }));
vi.mock('$lib/ocr/image', () => ({
	prepareImage: async (file: File) => file
}));
vi.mock('$lib/services/ai-task-service.svelte', () => ({
	aiTaskService: { uploadPhotos: mocks.uploadPhotos }
}));
vi.mock('$lib/services/preferences-service.svelte', () => ({
	preferencesService: {
		fetchRemote: mocks.fetchRemote,
		cachedChatCapability: mocks.cachedChatCapability
	}
}));

import { ChatApiError } from '$lib/chat/errors';
import { OutboxHttpError } from '$lib/outbox/http-error';
import { createOutbox, type Outbox } from '$lib/outbox/outbox.svelte';
import { createChatService } from '$lib/services/chat-service.svelte';
import { memoryOutboxStore, memorySnapshots } from '../helpers/outbox';

const NOW = '2026-12-19T10:00:00Z';
const CONTEXT = { date: '2026-12-19', timezone: 'Europe/Zurich', locale: 'en' };

const runOf = (status: string, overrides: Partial<ChatRun> = {}): ChatRun => ({
	id: 'run-1',
	conversationId: 'c1',
	userMessageId: 'u1',
	assistantMessageId: null,
	status,
	reason: null,
	changed: [],
	changes: [],
	createdAt: NOW,
	startedAt: NOW,
	finishedAt: null,
	...overrides
});

const text = (value: string): ChatMessagePart => ({ type: 'text', text: value });

const messageOf = (
	id: string,
	role: string,
	status: string,
	parts: ChatMessagePart[],
	overrides: Partial<ChatMessage> = {}
): ChatMessage => ({
	id,
	conversationId: 'c1',
	role,
	status,
	reason: null,
	runId: 'run-1',
	parts,
	createdAt: NOW,
	updatedAt: NOW,
	...overrides
});

const user = (id: string, value: string, runId = 'run-1') =>
	messageOf(id, 'user', 'completed', [text(value)], { runId });

const detailOf = (overrides: Partial<ChatConversationDetail> = {}): ChatConversationDetail => ({
	conversation: {
		id: 'c1',
		title: 'Breakfast',
		createdAt: NOW,
		updatedAt: NOW,
		lastMessageAt: NOW,
		lastSeq: 0
	},
	messages: [],
	pendingActions: [],
	activeRun: null,
	lastSeq: 0,
	capability: { available: true },
	...overrides
});

const itemOf = (id: string, overrides: Partial<ChatConversationListItem> = {}) => ({
	id,
	title: id,
	createdAt: NOW,
	updatedAt: NOW,
	lastMessageAt: NOW,
	lastSeq: 1,
	activeRun: null,
	...overrides
});

const ev = (seq: number, type: string, extra: Partial<ChatEvent> = {}): ChatEvent => ({
	seq,
	type,
	createdAt: NOW,
	...extra
});

const channel = () => {
	const queue: StreamItem[] = [];
	let wake: (() => void) | null = null;
	let aborted = false;
	return {
		push(...items: StreamItem[]) {
			queue.push(...items);
			wake?.();
		},
		get aborted() {
			return aborted;
		},
		async *iterate(signal: AbortSignal): AsyncGenerator<StreamItem> {
			signal.addEventListener('abort', () => {
				aborted = true;
				wake?.();
			});
			while (!signal.aborted) {
				const next = queue.shift();
				if (next) {
					yield next;
					continue;
				}
				await new Promise<void>((resolve) => {
					wake = resolve;
				});
			}
		}
	};
};

const feed = (items: ChatEvent[]) => items.map((event): StreamItem => ({ kind: 'event', event }));

let chatService: ReturnType<typeof createChatService>;
let outbox: Outbox;
let device: ReturnType<typeof memoryOutboxStore>;
let copies: ReturnType<typeof memorySnapshots>;

/** The app as it starts again on the same device. */
const startService = () => {
	outbox?.stop();
	outbox?.reset();
	outbox = createOutbox(device.store);
	chatService = createChatService(outbox, copies.snapshots);
};
let live: ReturnType<typeof channel>;

const rejection = (
	status: number,
	code?: string,
	extra: Record<string, unknown> = {},
	retryAfter = null
) =>
	new ChatApiError(
		status,
		{ error: `HTTP ${status}`, ...(code ? { code } : {}), ...extra },
		retryAfter
	);

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('navigator', { onLine: true });
	for (const mock of Object.values(mocks)) mock.mockReset();
	live = channel();
	mocks.stream.mockImplementation((_id: string, _after: number, signal: AbortSignal) =>
		live.iterate(signal)
	);
	mocks.drainEverything.mockResolvedValue(undefined);
	mocks.serverIsHealthy.mockResolvedValue(true);
	mocks.cachedChatCapability.mockResolvedValue(null);
	mocks.refreshChatChanges.mockResolvedValue(undefined);
	mocks.fetchRemote.mockResolvedValue({ data: { claude: { chat: { available: true } } } });
	mocks.listConversations.mockResolvedValue({ conversations: [], total: 0 });
	device = memoryOutboxStore();
	copies = memorySnapshots();
	startService();
});

afterEach(() => {
	chatService.close();
	outbox.stop();
	outbox.reset();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const settle = () => vi.advanceTimersByTimeAsync(0);

describe('opening a conversation', () => {
	it('loads the conversation and its capability without following an idle one', async () => {
		mocks.getConversation.mockResolvedValue(
			detailOf({
				messages: [user('u1', 'Hi'), messageOf('a1', 'assistant', 'completed', [text('Hello')])],
				lastSeq: 4
			})
		);
		await chatService.open('c1');
		expect(chatService.status).toBe('ready');
		expect(chatService.thread?.messages).toHaveLength(2);
		expect(chatService.thread?.lastSeq).toBe(4);
		expect(chatService.conversation?.title).toBe('Breakfast');
		expect(chatService.capability).toEqual({ available: true });
		expect(mocks.stream).not.toHaveBeenCalled();
		expect(mocks.refreshChatChanges).not.toHaveBeenCalled();
	});

	it('opens a chat that does not exist yet as an empty one without asking the server', async () => {
		await chatService.open('fresh', { isNew: true });
		expect(chatService.status).toBe('ready');
		expect(chatService.exists).toBe(false);
		expect(chatService.thread?.messages).toEqual([]);
		expect(mocks.getConversation).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(mocks.fetchRemote).toHaveBeenCalledOnce());
		await vi.waitFor(() => expect(chatService.capability).toEqual({ available: true }));
	});

	it('marks a conversation the server does not know as missing', async () => {
		mocks.getConversation.mockRejectedValue(rejection(404, 'conversation_not_found'));
		await chatService.open('gone');
		expect(chatService.status).toBe('missing');
	});

	it('reports a failed load with its notice, and loads again when opened again', async () => {
		mocks.getConversation.mockRejectedValueOnce(rejection(500));
		await chatService.open('c1');
		expect(chatService.status).toBe('failed');
		expect(chatService.loadNotice?.kind).toBe('failed');
		mocks.getConversation.mockResolvedValue(detailOf());
		await chatService.open('c1');
		expect(chatService.status).toBe('ready');
	});

	it('keeps the capability a 403 carries', async () => {
		mocks.getConversation.mockRejectedValue(
			rejection(403, 'chat_unavailable', {
				capability: { available: false, blockedReason: 'disabled' }
			})
		);
		await chatService.open('c1');
		expect(chatService.status).toBe('failed');
		expect(chatService.capability).toEqual({ available: false, blockedReason: 'disabled' });
	});

	it('ignores an answer for a conversation that was left meanwhile', async () => {
		let release!: (value: ChatConversationDetail) => void;
		mocks.getConversation.mockImplementationOnce(
			() => new Promise<ChatConversationDetail>((resolve) => (release = resolve))
		);
		const slow = chatService.open('c1');
		chatService.close();
		release(detailOf());
		await slow;
		expect(chatService.thread).toBeNull();
		expect(chatService.status).toBe('idle');
	});

	it('reads the capability from the preferences when a chat opens without one', async () => {
		mocks.fetchRemote.mockResolvedValue({
			data: { claude: { chat: { available: false, blockedReason: 'no_access' } } }
		});
		await chatService.open('fresh', { isNew: true });
		await vi.waitFor(() => expect(chatService.notice?.kind).toBe('no_access'));
		expect(chatService.canSend).toBe(false);
	});

	it('reports a capability request that fails', async () => {
		mocks.fetchRemote.mockRejectedValue(new Error('boom'));
		await chatService.open('fresh', { isNew: true });
		await vi.waitFor(() => expect(mocks.captureException).toHaveBeenCalled());
		expect(chatService.capability).toBeNull();
	});
});

describe('following a run', () => {
	const working = () =>
		detailOf({
			messages: [
				user('u1', 'Log yogurt'),
				messageOf('a1', 'assistant', 'in_progress', [text('Sure')])
			],
			activeRun: runOf('running'),
			lastSeq: 5
		});

	it('folds streamed events, refreshes what the run changed and stops when it ends', async () => {
		mocks.getConversation.mockResolvedValue(working());
		await chatService.open('c1');
		await settle();
		expect(mocks.stream).toHaveBeenCalledWith('c1', 5, expect.any(AbortSignal));

		live.push(
			{ kind: 'opened' },
			...feed([
				ev(6, 'text_delta', { runId: 'run-1', messageId: 'a1', partIndex: 0, text: ' there' }),
				ev(7, 'tool_started', {
					runId: 'run-1',
					messageId: 'a1',
					partIndex: 1,
					toolUseId: 't1',
					name: 'log_food',
					label: 'Logging food'
				}),
				ev(8, 'tool_finished', {
					runId: 'run-1',
					messageId: 'a1',
					partIndex: 1,
					toolUseId: 't1',
					status: 'ok',
					changed: ['entries'],
					changes: [{ domain: 'entries', dates: ['2026-12-19'] }]
				})
			])
		);
		await vi.waitFor(() => expect(chatService.thread?.lastSeq).toBe(8));
		expect(chatService.thread?.messages[1].parts[0].text).toBe('Sure there');
		expect(chatService.connection).toBe('live');
		expect(chatService.isRunning).toBe(true);

		await vi.advanceTimersByTimeAsync(800);
		expect(mocks.refreshChatChanges).toHaveBeenCalledOnce();
		const [plan] = mocks.refreshChatChanges.mock.calls[0];
		expect([...(plan as Map<string, { dates: Set<string> }>).get('entries')!.dates]).toEqual([
			'2026-12-19'
		]);

		live.push(
			...feed([
				ev(9, 'message_completed', {
					runId: 'run-1',
					message: messageOf('a1', 'assistant', 'completed', [text('Done')])
				}),
				ev(10, 'run_finished', {
					runId: 'run-1',
					messageId: 'a1',
					status: 'completed',
					changed: ['entries', 'goals'],
					capability: { available: true, remainingBudgetUsd: 2.5 }
				})
			])
		);
		await vi.waitFor(() => expect(chatService.thread?.activeRun).toBeNull());
		expect(chatService.capability).toEqual({ available: true, remainingBudgetUsd: 2.5 });
		expect(chatService.isRunning).toBe(false);
		await vi.advanceTimersByTimeAsync(100);
		expect(mocks.refreshChatChanges).toHaveBeenCalledTimes(2);
		const domains = [...(mocks.refreshChatChanges.mock.calls[1][0] as Map<string, unknown>).keys()];
		expect(domains.sort()).toEqual(['entries', 'goals']);
		await vi.waitFor(() => expect(live.aborted).toBe(true));
	});

	it('refreshes the diary day the page reports as viewed', async () => {
		chatService.setViewedDate('2026-12-18');
		mocks.getConversation.mockResolvedValue(working());
		await chatService.open('c1');
		live.push(
			...feed([
				ev(6, 'run_finished', { runId: 'run-1', status: 'completed', changed: ['entries'] })
			])
		);
		await vi.waitFor(() => expect(chatService.thread?.activeRun).toBeNull());
		await vi.advanceTimersByTimeAsync(100);
		expect(mocks.refreshChatChanges.mock.calls[0][1]).toEqual(['2026-12-18']);
	});

	it('skips an event that did not decode and reloads the conversation', async () => {
		mocks.getConversation.mockResolvedValue(working());
		await chatService.open('c1');
		mocks.getConversation.mockClear();
		live.push({ kind: 'malformed', seq: 6, cause: new SyntaxError('bad json') });
		await vi.waitFor(() => expect(mocks.getConversation).toHaveBeenCalledOnce());
		expect(mocks.captureException).toHaveBeenCalledOnce();
		expect(chatService.thread?.lastSeq).toBeGreaterThanOrEqual(5);
	});

	it('falls back to polling, and reloads when a poll finds no run while one is shown, up to three times', async () => {
		mocks.stream.mockImplementation(async function* () {
			yield* [];
			throw new TypeError('network');
		});
		mocks.poll.mockResolvedValue({
			events: [],
			nextAfter: 5,
			lastSeq: 5,
			hasMore: false,
			activeRun: null
		});
		mocks.getConversation.mockResolvedValue(working());
		await chatService.open('c1');
		await vi.advanceTimersByTimeAsync(3000 + 6000 + 12000);
		expect(chatService.connection).toBe('polling');
		expect(mocks.getConversation).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(30_000);
		expect(mocks.getConversation).toHaveBeenCalledTimes(3);
		await vi.advanceTimersByTimeAsync(30_000);
		expect(mocks.getConversation).toHaveBeenCalledTimes(4);
		expect(chatService.thread?.activeRun).not.toBeNull();
		await vi.advanceTimersByTimeAsync(30_000);
		expect(mocks.getConversation).toHaveBeenCalledTimes(4);
		expect(chatService.thread?.activeRun).toBeNull();
	});

	it('takes the run a poll reports', async () => {
		mocks.stream.mockImplementation(async function* () {
			yield* [];
			throw new TypeError('network');
		});
		mocks.poll.mockResolvedValue({
			events: [],
			nextAfter: 5,
			lastSeq: 5,
			hasMore: false,
			activeRun: runOf('awaiting_confirmation')
		});
		mocks.getConversation.mockResolvedValue(working());
		await chatService.open('c1');
		await vi.advanceTimersByTimeAsync(21_000);
		expect(chatService.thread?.activeRun?.status).toBe('awaiting_confirmation');
		expect(chatService.isRunning).toBe(false);
	});

	it('fails the follow quietly with a notice when the conversation disappears', async () => {
		mocks.getConversation.mockResolvedValue(working());
		mocks.stream.mockImplementation(() => ({
			[Symbol.asyncIterator]() {
				return {
					next: () => Promise.reject(rejection(404, 'conversation_not_found'))
				};
			}
		}));
		await chatService.open('c1');
		await vi.waitFor(() => expect(chatService.status).toBe('missing'));
		expect(chatService.notice?.kind).toBe('conversation_missing');
	});

	it('picks up what finished while the page was away when it reloads', async () => {
		mocks.getConversation.mockResolvedValue(working());
		await chatService.open('c1');
		const finished = messageOf('a1', 'assistant', 'completed', [
			text('Sure'),
			{
				type: 'tool',
				toolUseId: 't9',
				status: 'ok',
				changed: ['weight'],
				changes: [{ domain: 'weight' }]
			}
		]);
		mocks.getConversation.mockResolvedValue(
			detailOf({ messages: [user('u1', 'Log yogurt'), finished], lastSeq: 9 })
		);
		chatService.resume();
		await vi.waitFor(() => expect(chatService.thread?.activeRun).toBeNull());
		await vi.advanceTimersByTimeAsync(100);
		const domains = [...(mocks.refreshChatChanges.mock.calls[0][0] as Map<string, unknown>).keys()];
		expect(domains).toEqual(['weight']);
		await vi.waitFor(() => expect(live.aborted).toBe(true));
	});

	it('does not refresh on a first load, only on a reload', async () => {
		const done = messageOf('a1', 'assistant', 'completed', [
			{ type: 'tool', toolUseId: 't9', status: 'ok', changed: ['weight'] }
		]);
		mocks.getConversation.mockResolvedValue(detailOf({ messages: [user('u1', 'x'), done] }));
		await chatService.open('c1');
		await vi.advanceTimersByTimeAsync(1000);
		expect(mocks.refreshChatChanges).not.toHaveBeenCalled();
	});
});

const accepted = (id: string, value: string, run: ChatRun = runOf('queued')) => ({
	message: user(id, value),
	run,
	seq: 1
});

const openEmpty = async () => {
	mocks.getConversation.mockResolvedValue(detailOf());
	await chatService.open('c1');
};

describe('sending', () => {
	it('creates a new chat with its first message, flushes the queue and follows the run', async () => {
		await chatService.open('fresh', { isNew: true });
		mocks.sendMessage.mockImplementation(async (_id: string, body: { id: string; text: string }) =>
			accepted(body.id, body.text)
		);
		chatService.setDraftText('  Log a yogurt  ');
		const sent = await chatService.submit(CONTEXT);
		expect(sent).toBe(true);
		expect(mocks.createConversation).toHaveBeenCalledWith('fresh');
		expect(mocks.drainEverything).toHaveBeenCalledOnce();
		const [conversationId, body] = mocks.sendMessage.mock.calls[0];
		expect(conversationId).toBe('fresh');
		expect(body).toMatchObject({ text: 'Log a yogurt', context: CONTEXT });
		expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
		expect(body.imageFilenames).toBeUndefined();
		expect(chatService.exists).toBe(true);
		expect(chatService.draft.text).toBe('');
		expect(chatService.pending).toEqual([]);
		expect(chatService.thread?.messages.map((message) => message.id)).toEqual([body.id]);
		expect(chatService.thread?.activeRun?.status).toBe('queued');
		expect(chatService.canSend).toBe(false);
		await vi.waitFor(() =>
			expect(mocks.stream).toHaveBeenCalledWith('fresh', 0, expect.any(AbortSignal))
		);
	});

	it('does not create the conversation again for a chat that exists', async () => {
		await openEmpty();
		mocks.sendMessage.mockImplementation(async (_id: string, body: { id: string; text: string }) =>
			accepted(body.id, body.text)
		);
		chatService.setDraftText('Hi');
		await chatService.submit(CONTEXT);
		expect(mocks.createConversation).not.toHaveBeenCalled();
	});

	it('does not send an empty or too long message, nor without a chat', async () => {
		expect(await chatService.submit(CONTEXT)).toBe(false);
		await openEmpty();
		chatService.setDraftText('   ');
		expect(await chatService.submit(CONTEXT)).toBe(false);
		chatService.setDraftText('x'.repeat(4001));
		expect(await chatService.submit(CONTEXT)).toBe(false);
		expect(mocks.sendMessage).not.toHaveBeenCalled();
	});

	it('does not send while the chat is closed, the chat is full or a run is working', async () => {
		mocks.getConversation.mockResolvedValue(
			detailOf({ capability: { available: false, blockedReason: 'user_budget_exhausted' } })
		);
		await chatService.open('c1');
		chatService.setDraftText('Hi');
		expect(chatService.notice?.kind).toBe('user_budget_exhausted');
		expect(await chatService.submit(CONTEXT)).toBe(false);
		chatService.close();

		const many = Array.from({ length: 40 }, (_, i) => user(`u${i}`, `q${i}`, `r${i}`));
		mocks.getConversation.mockResolvedValue(detailOf({ messages: many }));
		await chatService.open('c1');
		chatService.setDraftText('Hi');
		expect(chatService.notice?.kind).toBe('conversation_too_long');
		expect(await chatService.submit(CONTEXT)).toBe(false);
		chatService.close();

		mocks.getConversation.mockResolvedValue(detailOf({ activeRun: runOf('running'), lastSeq: 2 }));
		await chatService.open('c1');
		chatService.setDraftText('Hi');
		expect(await chatService.submit(CONTEXT)).toBe(false);
		expect(mocks.sendMessage).not.toHaveBeenCalled();
	});

	it('allows a message while a run waits for a confirmation', async () => {
		mocks.getConversation.mockResolvedValue(
			detailOf({ activeRun: runOf('awaiting_confirmation'), lastSeq: 2 })
		);
		await chatService.open('c1');
		mocks.sendMessage.mockImplementation(async (_id: string, body: { id: string; text: string }) =>
			accepted(body.id, body.text, runOf('queued', { id: 'run-2' }))
		);
		chatService.setDraftText('Never mind');
		expect(await chatService.submit(CONTEXT)).toBe(true);
		expect(chatService.thread?.activeRun?.id).toBe('run-2');
	});

	it('keeps a refused message as pending and retries it under the same id', async () => {
		await openEmpty();
		mocks.sendMessage.mockRejectedValueOnce(rejection(429, 'daily_limit_reached'));
		chatService.setDraftText('Hi');
		expect(await chatService.submit(CONTEXT)).toBe(false);
		expect(chatService.pending).toHaveLength(1);
		expect(chatService.pending[0]).toMatchObject({ state: 'failed', text: 'Hi' });
		expect(chatService.pending[0].notice?.kind).toBe('daily_limit');
		expect(chatService.notice?.kind).toBe('daily_limit');
		expect(chatService.canSend).toBe(false);
		const id = chatService.pending[0].id;

		mocks.sendMessage.mockImplementation(async (_id: string, body: { id: string; text: string }) =>
			accepted(body.id, body.text)
		);
		expect(await chatService.retryPending(id)).toBe(true);
		expect(mocks.sendMessage.mock.calls.map(([, body]) => body.id)).toEqual([id, id]);
		expect(chatService.pending).toEqual([]);
		expect(await chatService.retryPending(id)).toBe(false);
	});

	it('takes a new message id after a conflict and reloads after run_active', async () => {
		await openEmpty();
		mocks.sendMessage.mockRejectedValueOnce(rejection(409, 'message_id_conflict'));
		chatService.setDraftText('Hi');
		await chatService.submit(CONTEXT);
		const [first] = mocks.sendMessage.mock.calls[0].slice(1);
		expect(chatService.pending[0]).toMatchObject({ id: first.id, state: 'failed' });

		mocks.getConversation.mockClear();
		mocks.sendMessage.mockRejectedValueOnce(rejection(409, 'run_active'));
		await chatService.retryPending(first.id);
		expect(mocks.sendMessage.mock.calls[1][1].id).not.toBe(first.id);
		expect(chatService.pending).toHaveLength(1);
		expect(chatService.pending[0]).toMatchObject({ state: 'waiting', notice: null });
		await vi.waitFor(() => expect(mocks.getConversation).toHaveBeenCalledOnce());
	});

	it('takes the capability of a refused send and reports a server error', async () => {
		await openEmpty();
		mocks.sendMessage.mockRejectedValueOnce(
			rejection(403, 'budget_exhausted', {
				capability: { available: false, blockedReason: 'global_budget_exhausted' }
			})
		);
		chatService.setDraftText('Hi');
		await chatService.submit(CONTEXT);
		expect(chatService.capability?.blockedReason).toBe('global_budget_exhausted');
		expect(mocks.captureException).not.toHaveBeenCalled();

		await chatService.discardPending(chatService.pending[0].id);
		expect(chatService.pending).toEqual([]);
		mocks.sendMessage.mockRejectedValueOnce(rejection(500));
		mocks.getConversation.mockResolvedValue(detailOf());
		chatService.close();
		await chatService.open('c1');
		chatService.setDraftText('Again');
		await chatService.submit(CONTEXT);
		expect(mocks.captureException).toHaveBeenCalledOnce();
	});

	it('returns a refused message to the composer to be edited', async () => {
		await openEmpty();
		mocks.sendMessage.mockRejectedValueOnce(rejection(409, 'upload_quota_exceeded'));
		const photo = new File(['x'], 'a.png', { type: 'image/png' });
		mocks.uploadPhotos.mockResolvedValue(['/uploads/a.webp']);
		chatService.setDraftText('Look');
		await chatService.addPhotos([photo]);
		await chatService.submit(CONTEXT);
		expect(chatService.pending[0].notice?.kind).toBe('upload_quota');
		await chatService.editPending(chatService.pending[0].id);
		expect(chatService.pending).toEqual([]);
		expect(chatService.draft.text).toBe('Look');
		expect(chatService.draft.photos.map((entry) => entry.file.name)).toEqual(['a.png']);
		expect(await chatService.draft.photos[0].file.text()).toBe('x');
		await chatService.editPending('unknown');
	});

	it('uploads photos once and sends their names, also on a retry', async () => {
		await openEmpty();
		mocks.uploadPhotos.mockResolvedValue(['/uploads/a.webp']);
		mocks.sendMessage.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		chatService.setDraftText('Look');
		await chatService.addPhotos([new File(['x'], 'a.png', { type: 'image/png' })]);
		expect(chatService.draft.photos[0].preview).toBe('data:image/png;name=a.png');
		await chatService.submit(CONTEXT);
		mocks.sendMessage.mockImplementation(async (_id: string, body: { id: string; text: string }) =>
			accepted(body.id, body.text)
		);
		expect(chatService.pending[0].state).toBe('waiting');
		await vi.advanceTimersByTimeAsync(5_000);
		expect(chatService.pending).toEqual([]);
		expect(mocks.uploadPhotos).toHaveBeenCalledOnce();
		expect(mocks.sendMessage.mock.calls.at(-1)?.[1].imageFilenames).toEqual(['/uploads/a.webp']);
	});

	it('shows a photo upload that failed', async () => {
		await openEmpty();
		mocks.uploadPhotos.mockRejectedValue(new OutboxHttpError('photo_upload_failed', 400));
		chatService.setDraftText('Look');
		await chatService.addPhotos([new File(['x'], 'a.png', { type: 'image/png' })]);
		await chatService.submit(CONTEXT);
		expect(chatService.pending[0].notice?.kind).toBe('photo_upload');
		expect(mocks.sendMessage).not.toHaveBeenCalled();
	});

	it('takes at most five photos per message, only images, and 20 per chat', async () => {
		await openEmpty();
		const images = Array.from(
			{ length: 7 },
			(_, i) => new File(['x'], `p${i}.png`, { type: 'image/png' })
		);
		const result = await chatService.addPhotos([
			new File(['t'], 'notes.txt', { type: 'text/plain' }),
			...images
		]);
		expect(chatService.draft.photos).toHaveLength(5);
		expect(result.skipped).toBe(3);
		chatService.removePhoto(chatService.draft.photos[0].id);
		expect(chatService.draft.photos).toHaveLength(4);

		const photos = (n: number) =>
			Array.from({ length: n }, () => ({ type: 'image', url: '/uploads/x.webp' }));
		chatService.close();
		mocks.getConversation.mockResolvedValue(
			detailOf({ messages: [messageOf('u1', 'user', 'completed', [text('x'), ...photos(19)])] })
		);
		await chatService.open('c1');
		await chatService.addPhotos(images);
		expect(chatService.draft.photos).toHaveLength(1);
	});

	it('keeps the photo limit when photos are added in quick succession', async () => {
		await openEmpty();
		const images = (n: number) =>
			Array.from({ length: n }, (_, i) => new File(['x'], `p${i}.png`, { type: 'image/png' }));
		const results = await Promise.all([
			chatService.addPhotos(images(3)),
			chatService.addPhotos(images(3))
		]);
		expect(chatService.draft.photos).toHaveLength(5);
		expect(results.map((result) => result.skipped)).toEqual([0, 1]);
	});

	it('drops photos that are read only after the chat was left', async () => {
		await openEmpty();
		const adding = chatService.addPhotos([new File(['x'], 'a.png', { type: 'image/png' })]);
		chatService.close();
		expect(await adding).toEqual({ skipped: 0 });
		expect(chatService.draft.photos).toEqual([]);
	});

	it('does not wait forever for the sync queue', async () => {
		await openEmpty();
		mocks.drainEverything.mockImplementation(() => new Promise(() => {}));
		mocks.sendMessage.mockImplementation(async (_id: string, body: { id: string; text: string }) =>
			accepted(body.id, body.text)
		);
		chatService.setDraftText('Hi');
		const sending = chatService.submit(CONTEXT);
		await vi.advanceTimersByTimeAsync(5000);
		expect(await sending).toBe(true);
		expect(mocks.addBreadcrumb).toHaveBeenCalled();
	});

	it('refreshes the list after a send once the list was loaded', async () => {
		mocks.listConversations.mockResolvedValue({ conversations: [itemOf('c1')], total: 1 });
		await chatService.loadList();
		await openEmpty();
		mocks.listConversations.mockClear();
		mocks.sendMessage.mockImplementation(async (_id: string, body: { id: string; text: string }) =>
			accepted(body.id, body.text)
		);
		chatService.setDraftText('Hi');
		await chatService.submit(CONTEXT);
		await vi.waitFor(() => expect(mocks.listConversations).toHaveBeenCalled());
	});

	it('watches the run of a message accepted after the chat was left', async () => {
		await openEmpty();
		let release!: () => void;
		mocks.sendMessage.mockImplementation(
			(_id: string, body: { id: string; text: string }) =>
				new Promise((resolve) => {
					release = () => resolve(accepted(body.id, body.text));
				})
		);
		chatService.setDraftText('Hi');
		const sending = chatService.submit(CONTEXT);
		await settle();
		chatService.close();
		release();
		await sending;
		expect(chatService.thread).toBeNull();
		mocks.getConversation.mockResolvedValue(
			detailOf({
				messages: [
					user('u1', 'Hi'),
					messageOf('a1', 'assistant', 'completed', [
						{ type: 'tool', toolUseId: 't', status: 'ok', changed: ['goals'] }
					])
				]
			})
		);
		await vi.advanceTimersByTimeAsync(5000);
		await vi.advanceTimersByTimeAsync(100);
		expect(mocks.refreshChatChanges).toHaveBeenCalledOnce();
	});
});

describe('without the server', () => {
	const back = async () => {
		vi.stubGlobal('navigator', { onLine: true });
		await outbox.retryNow();
	};
	const write = async (value: string) => {
		chatService.setDraftText(value);
		return chatService.submit(CONTEXT);
	};
	const acceptQueuedMessages = () =>
		mocks.queueMessage.mockImplementation(
			async (conversationId: string, body: { id: string; text: string }) => ({
				queued: null,
				...accepted(body.id, body.text, runOf('queued', { conversationId }))
			})
		);
	const texts = () => chatService.pending.map((message) => message.text);
	const written = () => mocks.queueMessage.mock.calls.map(([, body]) => body.text);

	beforeEach(() => {
		mocks.fetchRemote.mockResolvedValue({
			data: { claude: { chat: { available: true, queue: true } } }
		});
		acceptQueuedMessages();
	});

	it('keeps messages on the device and sends them in order, with the time they were written', async () => {
		vi.setSystemTime(new Date('2026-12-19T10:00:00Z'));
		await openEmpty();
		await chatService.loadCapability();
		vi.stubGlobal('navigator', { onLine: false });
		expect(await write('Two eggs')).toBe(true);
		expect(await write('And a coffee')).toBe(true);
		expect(texts()).toEqual(['Two eggs', 'And a coffee']);
		expect(chatService.pending.map((message) => message.state)).toEqual(['waiting', 'waiting']);
		expect(chatService.notice).toBeNull();
		expect(chatService.canSend).toBe(true);
		expect(mocks.queueMessage).not.toHaveBeenCalled();

		chatService.close();
		await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
		startService();
		await outbox.reload();
		await back();
		expect(written()).toEqual(['Two eggs', 'And a coffee']);
		expect(mocks.queueMessage.mock.calls[0][1].context).toEqual({
			...CONTEXT,
			writtenAt: '2026-12-19T10:00:00.000Z'
		});
		expect(device.rows.size).toBe(0);
	});

	it('says nothing about the time of a message that goes out at once', async () => {
		await openEmpty();
		await chatService.loadCapability();
		await write('Hi');
		expect(mocks.queueMessage.mock.calls[0][1].context).toEqual(CONTEXT);
	});

	it('lists a chat begun without a connection, opens it again and creates it when it is back', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		mocks.listConversations.mockRejectedValue(new TypeError('Failed to fetch'));
		mocks.getConversation.mockRejectedValue(new TypeError('Failed to fetch'));
		await chatService.loadList();
		const id = chatService.startNewChat();
		await chatService.open(id, { isNew: true });
		await write('Plan my dinner');
		chatService.close();
		await chatService.refreshList();
		expect(chatService.list).toMatchObject([{ id, title: 'Plan my dinner' }]);
		expect(chatService.unsentState(id)).toBe('waiting');
		expect(chatService.listStatus).toBe('ready');

		await chatService.open(id);
		expect(chatService.exists).toBe(false);
		expect(chatService.status).toBe('ready');
		expect(texts()).toEqual(['Plan my dinner']);
		await back();
		expect(mocks.createConversation).toHaveBeenCalledExactlyOnceWith(id);
		expect(written()).toEqual(['Plan my dinner']);
		expect(chatService.exists).toBe(true);
		expect(chatService.unsentState(id)).toBeNull();
		expect(chatService.thread?.messages).toHaveLength(1);
	});

	it('names a chat begun on this visit, and keeps a copy of it once the list knows it', async () => {
		const id = chatService.startNewChat();
		await chatService.open(id, { isNew: true });
		vi.stubGlobal('navigator', { onLine: false });
		await write('Plan my dinner');
		expect(chatService.title).toBe('Plan my dinner');
		await back();
		mocks.listConversations.mockResolvedValue({
			conversations: [itemOf(id, { title: 'Dinner' })],
			total: 1
		});
		await chatService.loadList();
		expect(chatService.title).toBe('Dinner');

		chatService.close();
		startService();
		mocks.getConversation.mockRejectedValue(rejection(502));
		await chatService.open(id);
		expect(chatService.copy).toBe('saved');
		expect(chatService.title).toBe('Dinner');
		expect(chatService.thread?.messages).toHaveLength(1);
	});

	it('deletes a chat that never reached the server without asking it', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		await chatService.open('fresh', { isNew: true });
		await write('Hi');
		await chatService.remove('fresh');
		expect(chatService.list).toEqual([]);
		expect(device.rows.size).toBe(0);
		expect(chatService.conversationId).toBeNull();
		await back();
		expect(mocks.deleteConversation).not.toHaveBeenCalled();
	});

	it('shows the saved copy of a chat, and the chat itself once the server answers', async () => {
		mocks.getConversation.mockResolvedValue(
			detailOf({ messages: [user('u1', 'Hi')], lastSeq: 3, activeRun: runOf('running') })
		);
		await chatService.open('c1');
		chatService.close();
		startService();
		mocks.getConversation.mockRejectedValue(rejection(502));
		await chatService.open('c1');
		expect(chatService.status).toBe('ready');
		expect(chatService.copy).toBe('saved');
		expect(chatService.conversation?.title).toBe('Breakfast');
		expect(chatService.thread?.messages.map((message) => message.id)).toEqual(['u1']);
		expect(chatService.isRunning).toBe(false);

		mocks.getConversation.mockResolvedValue(
			detailOf({
				messages: [user('u1', 'Hi'), messageOf('a1', 'assistant', 'completed', [text('Hello')])],
				lastSeq: 9
			})
		);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(chatService.copy).toBeNull();
		expect(chatService.thread?.messages).toHaveLength(2);
	});

	it('takes messages for a chat that is not saved here', async () => {
		mocks.getConversation.mockRejectedValue(new TypeError('Failed to fetch'));
		mocks.queueMessage.mockRejectedValue(new TypeError('Failed to fetch'));
		await chatService.open('c9');
		expect(chatService.copy).toBe('none');
		expect(chatService.exists).toBe(true);
		expect(await write('Hi')).toBe(true);
		expect(texts()).toEqual(['Hi']);
		expect(mocks.createConversation).not.toHaveBeenCalled();
	});

	it('does not wait for a slow server to show the copy', async () => {
		mocks.getConversation.mockResolvedValue(detailOf({ messages: [user('u1', 'Hi')] }));
		await chatService.open('c1');
		chatService.close();
		startService();
		mocks.getConversation.mockReturnValue(new Promise(() => undefined));
		void chatService.open('c1');
		await vi.advanceTimersByTimeAsync(2_900);
		expect(chatService.status).toBe('loading');
		await vi.advanceTimersByTimeAsync(200);
		expect(chatService.copy).toBe('saved');
	});

	it('shows the saved list, and the server list once it is back', async () => {
		mocks.listConversations.mockResolvedValue({
			conversations: [itemOf('a', { activeRun: runOf('running') })],
			total: 60
		});
		await chatService.loadList();
		startService();
		mocks.listConversations.mockRejectedValue(new TypeError('Failed to fetch'));
		await chatService.loadList();
		expect(chatService.listStatus).toBe('ready');
		expect(chatService.list).toMatchObject([{ id: 'a', activeRun: null }]);
		expect(chatService.hasMore).toBe(false);
		mocks.listConversations.mockResolvedValue({
			conversations: [itemOf('a'), itemOf('b')],
			total: 60
		});
		await vi.advanceTimersByTimeAsync(10_000);
		expect(chatService.list).toHaveLength(2);
		expect(chatService.hasMore).toBe(true);
	});

	it('begins a chat anew that was deleted elsewhere while a message for it waited', async () => {
		await openEmpty();
		await chatService.loadCapability();
		vi.stubGlobal('navigator', { onLine: false });
		await write('Still there?');
		mocks.queueMessage.mockRejectedValueOnce(rejection(404, 'conversation_not_found'));
		await vi.advanceTimersByTimeAsync(5 * 60_000);
		await back();
		expect(mocks.createConversation).toHaveBeenCalledExactlyOnceWith('c1');
		expect(written()).toEqual(['Still there?', 'Still there?']);
		expect(chatService.pending).toEqual([]);
	});

	it('keeps what waits for a chat that is gone', async () => {
		await openEmpty();
		vi.stubGlobal('navigator', { onLine: false });
		await write('Hi');
		mocks.getConversation.mockRejectedValue(rejection(404, 'conversation_not_found'));
		await chatService.reload();
		expect(chatService.status).toBe('ready');
		expect(chatService.exists).toBe(false);
		expect(texts()).toEqual(['Hi']);
	});

	it('takes no more than ten messages, and lets a waiting one be changed or taken back', async () => {
		await openEmpty();
		await chatService.loadCapability();
		vi.stubGlobal('navigator', { onLine: false });
		for (let i = 0; i < 10; i++) expect(await write(`m${i}`)).toBe(true);
		expect(chatService.canSend).toBe(false);
		expect(chatService.notice?.kind).toBe('queue_full');
		chatService.setDraftText('half a thought');
		await chatService.editPending(chatService.pending[9].id);
		expect(chatService.draft.text).toBe('m9\nhalf a thought');
		await chatService.discardPending(chatService.pending[0].id);
		expect(texts()).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8']);
		expect(chatService.canSend).toBe(true);
	});

	it('waits for a server without the queue while a run is active', async () => {
		mocks.fetchRemote.mockResolvedValue({ data: { claude: { chat: { available: true } } } });
		await openEmpty();
		mocks.sendMessage.mockRejectedValueOnce(rejection(409, 'run_active'));
		await write('Hi');
		expect(chatService.pending[0]).toMatchObject({ state: 'waiting', notice: null });
		mocks.sendMessage.mockImplementation(async (_id: string, body: { id: string; text: string }) =>
			accepted(body.id, body.text)
		);
		await vi.advanceTimersByTimeAsync(5_000);
		expect(chatService.pending).toEqual([]);
	});

	it('uploads photos again when the first upload is too old to be kept', async () => {
		await openEmpty();
		await chatService.loadCapability();
		mocks.uploadPhotos.mockResolvedValue(['/uploads/a.webp']);
		mocks.queueMessage.mockRejectedValue(rejection(503));
		await chatService.addPhotos([new File(['x'], 'a.png', { type: 'image/png' })]);
		await write('Look');
		await vi.advanceTimersByTimeAsync(30 * 60_000);
		expect(mocks.uploadPhotos).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(40 * 60_000);
		expect(mocks.uploadPhotos).toHaveBeenCalledTimes(2);
	});

	it('reloads the open chat when another tab sent its message', async () => {
		await openEmpty();
		await chatService.loadCapability();
		mocks.queueMessage.mockRejectedValue(new TypeError('Failed to fetch'));
		await write('Hi');
		mocks.getConversation.mockClear();
		device.rows.clear();
		await outbox.reload();
		expect(chatService.pending).toEqual([]);
		expect(mocks.getConversation).toHaveBeenCalledOnce();
	});

	it('knows from the last visit that the account has no access, but not that a budget is spent', async () => {
		mocks.fetchRemote.mockRejectedValue(new TypeError('Failed to fetch'));
		const blocked = (blockedReason: string) => ({ available: false, blockedReason });
		mocks.cachedChatCapability.mockResolvedValue(blocked('user_budget_exhausted'));
		await chatService.loadCapability();
		expect(chatService.capability).toBeNull();
		mocks.cachedChatCapability.mockResolvedValue(blocked('no_access'));
		await chatService.loadCapability();
		expect(chatService.capability).toEqual(blocked('no_access'));
	});
});

describe('the queue', () => {
	const queuedOf = (id: string, overrides: Partial<ChatQueuedMessage> = {}): ChatQueuedMessage => ({
		id,
		conversationId: 'c1',
		text: id,
		imageUrls: [],
		holdReason: null,
		createdAt: NOW,
		...overrides
	});
	const withQueue = (overrides: Partial<ChatConversationDetail> = {}) =>
		detailOf({
			messages: [user('u1', 'Hi'), messageOf('a1', 'assistant', 'in_progress', [text('Hm')])],
			activeRun: runOf('running'),
			lastSeq: 5,
			capability: { available: true, queue: true },
			...overrides
		});
	const openBusy = async (overrides: Partial<ChatConversationDetail> = {}) => {
		mocks.getConversation.mockResolvedValue(withQueue(overrides));
		await chatService.open('c1');
	};
	const waits = (id: string, seq: number | null = 6) => ({
		queued: queuedOf(id),
		message: null,
		run: null,
		seq
	});
	const queuedIds = () => chatService.queued.map((message) => message.id);

	it('queues a message while the assistant answers', async () => {
		await openBusy();
		expect(chatService.canSend).toBe(true);
		mocks.queueMessage.mockImplementation(async (_id: string, body: { id: string }) =>
			waits(body.id)
		);
		chatService.setDraftText('And a coffee');
		expect(await chatService.submit(CONTEXT)).toBe(true);
		const [conversationId, body] = mocks.queueMessage.mock.calls[0];
		expect(conversationId).toBe('c1');
		expect(body).toMatchObject({ text: 'And a coffee', context: CONTEXT });
		expect(mocks.sendMessage).not.toHaveBeenCalled();
		expect(queuedIds()).toEqual([body.id]);
		expect(chatService.pending).toEqual([]);
		expect(chatService.canSend).toBe(true);
	});

	it('starts a message at once when nothing runs', async () => {
		await openBusy({ messages: [], activeRun: null, lastSeq: 0 });
		mocks.queueMessage.mockImplementation(
			async (_id: string, body: { id: string; text: string }) => ({
				...accepted(body.id, body.text),
				queued: null
			})
		);
		chatService.setDraftText('Hi');
		await chatService.submit(CONTEXT);
		expect(chatService.queued).toEqual([]);
		expect(chatService.thread?.messages).toHaveLength(1);
		expect(chatService.thread?.activeRun?.status).toBe('queued');
	});

	it('waits for the answer on a server without the queue', async () => {
		await openBusy({ capability: { available: true } });
		expect(chatService.canSend).toBe(false);
		chatService.setDraftText('Hi');
		expect(await chatService.submit(CONTEXT)).toBe(false);
		expect(mocks.queueMessage).not.toHaveBeenCalled();
	});

	it('follows on from one run to the next queued message', async () => {
		await openBusy({ queuedMessages: [queuedOf('q1')] });
		live.push(...feed([ev(6, 'run_finished', { run: runOf('completed') })]));
		await vi.waitFor(() => expect(chatService.thread?.activeRun).toBeNull());
		expect(live.aborted).toBe(false);
		const next = runOf('queued', { id: 'run-2', userMessageId: 'q1' });
		live.push(
			...feed([ev(7, 'message_created', { message: user('q1', 'q1', 'run-2'), run: next })])
		);
		await vi.waitFor(() => expect(chatService.thread?.activeRun?.id).toBe('run-2'));
		expect(chatService.queued).toEqual([]);
		live.push(
			...feed([ev(8, 'run_finished', { run: { ...next, status: 'completed' }, runId: 'run-2' })])
		);
		await vi.waitFor(() => expect(live.aborted).toBe(true));
	});

	it('stops following when every waiting message is held', async () => {
		await openBusy({ queuedMessages: [queuedOf('q1')] });
		live.push(
			...feed([
				ev(6, 'message_queued', { queued: queuedOf('q1', { holdReason: 'stopped' }) }),
				ev(7, 'run_finished', { run: runOf('cancelled') })
			])
		);
		await vi.waitFor(() => expect(live.aborted).toBe(true));
		expect(chatService.queued[0].holdReason).toBe('stopped');
	});

	it('sends a held message again with its own id and without its photos', async () => {
		await openBusy({
			activeRun: null,
			queuedMessages: [queuedOf('q1', { holdReason: 'stopped', imageUrls: ['/uploads/a.webp'] })]
		});
		expect(mocks.stream).not.toHaveBeenCalled();
		let release!: () => void;
		mocks.queueMessage.mockImplementation(
			() =>
				new Promise((resolve) => {
					release = () => resolve({ ...accepted('q1', 'q1'), queued: null, seq: 6 });
				})
		);
		const resending = chatService.resendQueued('q1');
		expect(chatService.resending.has('q1')).toBe(true);
		await chatService.resendQueued('q1');
		release();
		await resending;
		expect(mocks.queueMessage).toHaveBeenCalledExactlyOnceWith('c1', { id: 'q1', text: 'q1' });
		expect(chatService.resending.has('q1')).toBe(false);
		expect(chatService.queued).toEqual([]);
		expect(chatService.thread?.activeRun?.id).toBe('run-1');
		await vi.waitFor(() => expect(mocks.stream).toHaveBeenCalledOnce());
	});

	it('keeps a held message and says why when it cannot be sent again', async () => {
		await openBusy({ queuedMessages: [queuedOf('q1', { holdReason: 'budget_exhausted' })] });
		mocks.queueMessage.mockRejectedValue(rejection(409, 'queue_full'));
		await chatService.resendQueued('q1');
		expect(queuedIds()).toEqual(['q1']);
		expect(chatService.notice?.kind).toBe('queue_full');
		expect(chatService.resending.has('q1')).toBe(false);
	});

	it('removes a queued message, also one the server no longer has', async () => {
		await openBusy({ queuedMessages: [queuedOf('q1'), queuedOf('q2')] });
		mocks.removeQueuedMessage.mockResolvedValueOnce(undefined);
		await chatService.removeQueued('q1');
		expect(mocks.removeQueuedMessage).toHaveBeenCalledWith('c1', 'q1');
		expect(queuedIds()).toEqual(['q2']);
		mocks.removeQueuedMessage.mockRejectedValueOnce(rejection(404, 'queued_message_not_found'));
		await chatService.removeQueued('q2');
		expect(queuedIds()).toEqual([]);
		expect(chatService.notice).toBeNull();
	});

	it('reloads when the message to remove has already started', async () => {
		await openBusy({ queuedMessages: [queuedOf('q1')] });
		mocks.removeQueuedMessage.mockRejectedValue(rejection(409, 'message_started'));
		mocks.getConversation.mockResolvedValue(
			withQueue({
				messages: [user('u1', 'Hi'), user('q1', 'q1', 'run-2')],
				activeRun: runOf('running', { id: 'run-2' }),
				lastSeq: 9
			})
		);
		await chatService.removeQueued('q1');
		await vi.waitFor(() => expect(chatService.thread?.activeRun?.id).toBe('run-2'));
		expect(chatService.queued).toEqual([]);
		expect(chatService.notice).toBeNull();
	});

	it('takes no more than ten waiting messages', async () => {
		await openBusy({
			queuedMessages: Array.from({ length: 10 }, (_, index) => queuedOf(`q${index}`))
		});
		expect(chatService.canSend).toBe(false);
		expect(chatService.notice?.kind).toBe('queue_full');
	});

	it('refreshes what each run changed after the chat was left', async () => {
		await openBusy({ queuedMessages: [queuedOf('q1')] });
		const did = (id: string, runId: string, domain: string) =>
			messageOf(
				id,
				'assistant',
				'completed',
				[{ type: 'tool', toolUseId: id, status: 'ok', changed: [domain] }],
				{ runId }
			);
		mocks.getConversation.mockResolvedValue(
			withQueue({
				messages: [user('u1', 'Hi'), did('a1', 'run-1', 'goals'), user('q1', 'q1', 'run-2')],
				activeRun: runOf('running', { id: 'run-2' })
			})
		);
		chatService.close();
		await vi.advanceTimersByTimeAsync(5000);
		await vi.advanceTimersByTimeAsync(100);
		expect(mocks.refreshChatChanges).toHaveBeenCalledTimes(1);
		mocks.getConversation.mockResolvedValue(
			withQueue({
				messages: [
					user('u1', 'Hi'),
					did('a1', 'run-1', 'goals'),
					user('q1', 'q1', 'run-2'),
					did('a2', 'run-2', 'weight')
				],
				activeRun: null
			})
		);
		await vi.advanceTimersByTimeAsync(5000);
		await vi.advanceTimersByTimeAsync(100);
		expect(
			mocks.refreshChatChanges.mock.calls.map(([plan]) => [
				...(plan as Map<string, unknown>).keys()
			])
		).toEqual([['goals'], ['weight']]);
		const reads = mocks.getConversation.mock.calls.length;
		await vi.advanceTimersByTimeAsync(20_000);
		expect(mocks.getConversation).toHaveBeenCalledTimes(reads);
	});
});

describe('try again', () => {
	const failedAnswer = (reason: string | null = 'api_error') =>
		detailOf({
			messages: [
				user('u1', 'Log yogurt'),
				messageOf('a1', 'assistant', 'failed', [text('')], { reason })
			]
		});

	it('sends the prompt of the language after an answer that failed for a reason a retry can change', async () => {
		mocks.getConversation.mockResolvedValue(failedAnswer());
		await chatService.open('c1');
		mocks.sendMessage.mockImplementation(async (_id: string, body: { id: string; text: string }) =>
			accepted(body.id, body.text)
		);
		expect(await chatService.retryAnswer({ ...CONTEXT, locale: 'de' })).toBe(true);
		expect(mocks.sendMessage.mock.calls[0][1].text).toBe('Bitte versuch es noch einmal.');
	});

	it('uses the English prompt otherwise and offers nothing for a refusal or without an answer', async () => {
		mocks.getConversation.mockResolvedValue(failedAnswer('refusal'));
		await chatService.open('c1');
		expect(await chatService.retryAnswer(CONTEXT)).toBe(false);
		chatService.close();

		mocks.getConversation.mockResolvedValue(detailOf());
		await chatService.open('c1');
		expect(await chatService.retryAnswer(CONTEXT)).toBe(false);
		chatService.close();

		mocks.getConversation.mockResolvedValue(failedAnswer());
		await chatService.open('c1');
		mocks.sendMessage.mockImplementation(async (_id: string, body: { id: string; text: string }) =>
			accepted(body.id, body.text)
		);
		await chatService.retryAnswer({ date: CONTEXT.date });
		expect(mocks.sendMessage.mock.calls[0][1].text).toBe('Please try again.');
	});
});

describe('stopping and confirming', () => {
	const working = () =>
		detailOf({
			messages: [user('u1', 'x'), messageOf('a1', 'assistant', 'in_progress', [text('')])],
			activeRun: runOf('running'),
			lastSeq: 3
		});

	it('stops a run and shows stopping until it ends', async () => {
		mocks.getConversation.mockResolvedValue(working());
		await chatService.open('c1');
		mocks.cancelRun.mockResolvedValue({ run: runOf('running') });
		await chatService.cancelRun();
		expect(mocks.cancelRun).toHaveBeenCalledWith('run-1');
		expect(chatService.isCancelling).toBe(true);
		await chatService.cancelRun();
		expect(mocks.cancelRun).toHaveBeenCalledOnce();
		live.push(
			...feed([
				ev(4, 'run_finished', { runId: 'run-1', status: 'cancelled', reason: 'user_cancelled' })
			])
		);
		await vi.waitFor(() => expect(chatService.isCancelling).toBe(false));
	});

	it('reloads when the stop answer says the run is over', async () => {
		mocks.getConversation.mockResolvedValue(working());
		await chatService.open('c1');
		mocks.cancelRun.mockResolvedValue({ run: runOf('cancelled', { reason: 'user_cancelled' }) });
		mocks.getConversation.mockClear();
		mocks.getConversation.mockResolvedValue(
			detailOf({
				messages: [user('u1', 'x'), messageOf('a1', 'assistant', 'cancelled', [text('')])],
				lastSeq: 5
			})
		);
		await chatService.cancelRun();
		expect(mocks.getConversation).toHaveBeenCalledOnce();
		expect(chatService.thread?.activeRun).toBeNull();
	});

	it('shows why a stop failed', async () => {
		mocks.getConversation.mockResolvedValue(working());
		await chatService.open('c1');
		mocks.cancelRun.mockRejectedValue(new TypeError('Failed to fetch'));
		await chatService.cancelRun();
		expect(chatService.isCancelling).toBe(false);
		expect(chatService.notice?.kind).toBe('offline');
	});

	it('does not complain when the run had already ended', async () => {
		mocks.getConversation.mockResolvedValue(working());
		await chatService.open('c1');
		mocks.cancelRun.mockRejectedValue(
			rejection(409, 'run_not_active', { run: runOf('completed') })
		);
		mocks.getConversation.mockResolvedValue(detailOf({ lastSeq: 6 }));
		await chatService.cancelRun();
		await vi.waitFor(() => expect(chatService.thread?.lastSeq).toBe(6));
		expect(chatService.notice).toBeNull();
		expect(chatService.thread?.activeRun).toBeNull();
	});

	const awaiting = () =>
		detailOf({
			messages: [
				user('u1', 'Delete it'),
				messageOf('a1', 'assistant', 'in_progress', [
					{
						type: 'action',
						actionId: 'act-1',
						status: 'pending',
						label: 'Delete entry',
						preview: { summary: 'Delete yogurt', details: [] }
					}
				])
			],
			activeRun: runOf('awaiting_confirmation'),
			lastSeq: 4
		});

	it('approves an action and follows the run that continues', async () => {
		mocks.getConversation.mockResolvedValue(awaiting());
		await chatService.open('c1');
		let release!: () => void;
		mocks.decideAction.mockImplementation(
			() =>
				new Promise((resolve) => {
					release = () =>
						resolve({
							action: { id: 'act-1', status: 'approved' },
							run: runOf('running')
						});
				})
		);
		const deciding = chatService.decide('act-1', 'approve');
		expect(chatService.deciding.has('act-1')).toBe(true);
		void chatService.decide('act-1', 'approve');
		release();
		await deciding;
		expect(mocks.decideAction).toHaveBeenCalledOnce();
		expect(mocks.decideAction).toHaveBeenCalledWith('act-1', 'approve');
		expect(chatService.deciding.size).toBe(0);
		const part = chatService.thread?.messages[1].parts[0];
		expect(part?.status).toBe('approved');
		expect(chatService.thread?.activeRun?.status).toBe('running');
	});

	it('reloads when the decision ended the run', async () => {
		mocks.getConversation.mockResolvedValue(awaiting());
		await chatService.open('c1');
		mocks.decideAction.mockResolvedValue({
			action: { id: 'act-1', status: 'rejected' },
			run: runOf('completed')
		});
		mocks.getConversation.mockClear();
		mocks.getConversation.mockResolvedValue(detailOf({ lastSeq: 9 }));
		await chatService.decide('act-1', 'reject');
		expect(mocks.getConversation).toHaveBeenCalledOnce();
	});

	it('shows the action as it is now when it was decided elsewhere', async () => {
		mocks.getConversation.mockResolvedValue(awaiting());
		await chatService.open('c1');
		mocks.decideAction.mockRejectedValue(
			rejection(409, 'action_not_pending', {
				action: {
					id: 'act-1',
					status: 'expired',
					label: 'Delete entry',
					preview: { summary: 'Delete yogurt', details: [] }
				}
			})
		);
		const expired = awaiting();
		expired.messages[1].parts[0].status = 'expired';
		mocks.getConversation.mockResolvedValue({ ...expired, lastSeq: 5 });
		await chatService.decide('act-1', 'approve');
		await vi.waitFor(() => expect(chatService.thread?.lastSeq).toBe(5));
		expect(chatService.thread?.messages[1].parts[0].status).toBe('expired');
		expect(chatService.notice?.kind).toBe('action_not_pending');
	});
});

describe('the conversation list', () => {
	it('loads the first page and the capability', async () => {
		mocks.listConversations.mockResolvedValue({
			conversations: [itemOf('a'), itemOf('b')],
			total: 2
		});
		await chatService.loadList();
		expect(chatService.listStatus).toBe('ready');
		expect(chatService.list.map((item) => item.id)).toEqual(['a', 'b']);
		expect(chatService.listTotal).toBe(2);
		expect(mocks.listConversations).toHaveBeenCalledWith(50);
		await vi.waitFor(() => expect(chatService.capability).toEqual({ available: true }));
	});

	it('shows why the list could not load and loads again', async () => {
		mocks.listConversations.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		await chatService.loadList();
		expect(chatService.listStatus).toBe('failed');
		expect(chatService.listNotice?.kind).toBe('offline');
		mocks.listConversations.mockResolvedValue({ conversations: [itemOf('a')], total: 1 });
		await chatService.loadList();
		expect(chatService.listStatus).toBe('ready');
		expect(chatService.listNotice).toBeNull();
	});

	it('refreshes quietly once loaded, keeping what it shows when that fails', async () => {
		await chatService.refreshList();
		expect(mocks.listConversations).not.toHaveBeenCalled();
		mocks.listConversations.mockResolvedValue({ conversations: [itemOf('a')], total: 1 });
		await chatService.loadList();
		mocks.listConversations.mockResolvedValue({
			conversations: [itemOf('a'), itemOf('b')],
			total: 2
		});
		await chatService.loadList();
		expect(chatService.list).toHaveLength(2);
		mocks.listConversations.mockRejectedValue(new TypeError('Failed to fetch'));
		await chatService.refreshList();
		expect(chatService.list).toHaveLength(2);
		expect(chatService.listStatus).toBe('ready');
	});

	it('fails a refresh of an empty list', async () => {
		mocks.listConversations.mockResolvedValueOnce({ conversations: [], total: 0 });
		await chatService.loadList();
		mocks.listConversations.mockRejectedValue(new TypeError('Failed to fetch'));
		await chatService.refreshList();
		expect(chatService.listStatus).toBe('failed');
	});

	it('loads more pages without duplicates', async () => {
		const page = (from: number, count: number) =>
			Array.from({ length: count }, (_, i) => itemOf(`c${from + i}`));
		mocks.listConversations.mockResolvedValueOnce({ conversations: page(0, 50), total: 60 });
		await chatService.loadList();
		mocks.listConversations.mockResolvedValueOnce({ conversations: page(45, 15), total: 60 });
		await chatService.loadMore();
		expect(mocks.listConversations).toHaveBeenLastCalledWith(50, 50);
		expect(chatService.list).toHaveLength(60);
		await chatService.loadMore();
		expect(mocks.listConversations).toHaveBeenCalledTimes(2);
	});

	it('keeps what it has when loading more fails', async () => {
		mocks.listConversations.mockResolvedValueOnce({ conversations: [itemOf('a')], total: 5 });
		await chatService.loadList();
		mocks.listConversations.mockRejectedValueOnce(rejection(500));
		await chatService.loadMore();
		expect(chatService.list).toHaveLength(1);
		expect(chatService.listNotice).not.toBeNull();
		expect(chatService.listLoadingMore).toBe(false);
	});

	it('polls the list while a listed conversation has a run, and only then', async () => {
		mocks.listConversations.mockResolvedValue({ conversations: [itemOf('a')], total: 1 });
		await chatService.loadList();
		const stop = chatService.startListWatch();
		mocks.listConversations.mockClear();
		await vi.advanceTimersByTimeAsync(5000);
		expect(mocks.listConversations).not.toHaveBeenCalled();

		mocks.listConversations.mockResolvedValue({
			conversations: [itemOf('a', { activeRun: runOf('running') })],
			total: 1
		});
		await chatService.refreshList();
		mocks.listConversations.mockClear();
		await vi.advanceTimersByTimeAsync(5000);
		expect(mocks.listConversations).toHaveBeenCalledOnce();
		stop();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(mocks.listConversations).toHaveBeenCalledOnce();
	});

	it('renames, with an empty title clearing it', async () => {
		mocks.listConversations.mockResolvedValue({ conversations: [itemOf('c1')], total: 1 });
		await chatService.loadList();
		await openEmpty();
		mocks.renameConversation.mockImplementation(async (id: string, title: string | null) => ({
			conversation: { ...detailOf().conversation, id, title, updatedAt: '2026-12-20T00:00:00Z' }
		}));
		await chatService.rename('c1', '  Lunch plans ');
		expect(mocks.renameConversation).toHaveBeenCalledWith('c1', 'Lunch plans');
		expect(chatService.list[0].title).toBe('Lunch plans');
		expect(chatService.conversation?.title).toBe('Lunch plans');
		await chatService.rename('c1', '   ');
		expect(mocks.renameConversation).toHaveBeenLastCalledWith('c1', null);
		expect(chatService.list[0].title).toBeNull();
	});

	it('throws on why the server refused a rename and keeps the old title', async () => {
		mocks.listConversations.mockResolvedValue({ conversations: [itemOf('c1')], total: 1 });
		await chatService.loadList();
		mocks.renameConversation.mockRejectedValue(rejection(404, 'conversation_not_found'));
		await expect(chatService.rename('c1', 'x')).rejects.toMatchObject({
			notice: { kind: 'conversation_missing' }
		});
		expect(chatService.list[0].title).toBe('c1');
		expect(outbox.items).toEqual([]);
	});

	it('shows a rename and a delete at once and sends them when the server is back', async () => {
		mocks.listConversations.mockResolvedValue({
			conversations: [itemOf('c1'), itemOf('c2')],
			total: 2
		});
		await chatService.loadList();
		mocks.renameConversation.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		mocks.deleteConversation.mockRejectedValueOnce(rejection(502));
		await chatService.rename('c1', 'Lunch');
		await chatService.remove('c2');
		expect(chatService.list.map((item) => item.title)).toEqual(['Lunch']);
		await chatService.open('c2');
		expect(chatService.status).toBe('missing');
		mocks.renameConversation.mockImplementation(async (id: string, title: string | null) => ({
			conversation: { ...detailOf().conversation, id, title }
		}));
		mocks.deleteConversation.mockResolvedValue(undefined);
		await vi.advanceTimersByTimeAsync(5_000);
		expect(outbox.items).toEqual([]);
		expect(chatService.list.map((item) => item.title)).toEqual(['Lunch']);
		expect(chatService.listTotal).toBe(1);
	});

	it('deletes a conversation, closes it and treats a missing one as deleted', async () => {
		mocks.listConversations.mockResolvedValue({
			conversations: [itemOf('c1'), itemOf('c2')],
			total: 2
		});
		await chatService.loadList();
		await openEmpty();
		mocks.deleteConversation.mockResolvedValue(undefined);
		await chatService.remove('c1');
		expect(chatService.list.map((item) => item.id)).toEqual(['c2']);
		expect(chatService.listTotal).toBe(1);
		expect(chatService.conversationId).toBeNull();

		mocks.deleteConversation.mockRejectedValue(rejection(404, 'conversation_not_found'));
		await chatService.remove('c2');
		expect(chatService.list).toEqual([]);
		expect(chatService.listTotal).toBe(0);
		await chatService.remove('unlisted');
		expect(chatService.listTotal).toBe(0);
	});

	it('keeps a conversation the server refused to delete and throws it on', async () => {
		mocks.listConversations.mockResolvedValue({ conversations: [itemOf('c1')], total: 1 });
		await chatService.loadList();
		mocks.deleteConversation.mockRejectedValue(rejection(403));
		await expect(chatService.remove('c1')).rejects.toMatchObject({
			notice: { kind: 'unavailable' }
		});
		expect(chatService.list).toHaveLength(1);
	});
});

describe('drafts and leaving', () => {
	it('keeps the typed text of a conversation but drops its photos', async () => {
		await openEmpty();
		chatService.setDraftText('half a thought');
		await chatService.addPhotos([new File(['x'], 'a.png', { type: 'image/png' })]);
		chatService.close();
		expect(chatService.draft).toEqual({ text: '', photos: [] });
		await chatService.open('c1');
		expect(chatService.draft.text).toBe('half a thought');
		expect(chatService.draft.photos).toEqual([]);
		chatService.setDraftText('  ');
		chatService.close();
		await chatService.open('c1');
		expect(chatService.draft.text).toBe('');
	});

	it('starts a new chat, carrying a question into its composer', async () => {
		const blank = chatService.startNewChat();
		const carried = chatService.startNewChat('Log yogurt');
		expect(blank).not.toBe(carried);
		await chatService.open(carried, { isNew: true });
		expect(chatService.draft.text).toBe('Log yogurt');
		await chatService.open(blank, { isNew: true });
		expect(chatService.draft.text).toBe('');
	});

	it('opening the open conversation again changes nothing', async () => {
		await openEmpty();
		mocks.getConversation.mockClear();
		await chatService.open('c1');
		expect(mocks.getConversation).not.toHaveBeenCalled();
	});

	it('keeps messages that are still sending when the chat is left', async () => {
		await openEmpty();
		mocks.sendMessage.mockRejectedValue(new TypeError('Failed to fetch'));
		chatService.setDraftText('Hi');
		await chatService.submit(CONTEXT);
		chatService.close();
		expect(chatService.pending).toEqual([]);
		await chatService.open('c1');
		expect(chatService.pending).toHaveLength(1);
	});

	it('refreshes the data a run changed after the chat was left', async () => {
		mocks.getConversation.mockResolvedValue(
			detailOf({
				messages: [user('u1', 'x'), messageOf('a1', 'assistant', 'in_progress', [text('')])],
				activeRun: runOf('running'),
				lastSeq: 3
			})
		);
		await chatService.open('c1');
		chatService.close();
		expect(live.aborted).toBe(true);

		mocks.getConversation.mockResolvedValue(
			detailOf({
				activeRun: runOf('running'),
				messages: [user('u1', 'x'), messageOf('a1', 'assistant', 'in_progress', [text('')])]
			})
		);
		await vi.advanceTimersByTimeAsync(5000);
		expect(mocks.refreshChatChanges).not.toHaveBeenCalled();

		mocks.getConversation.mockResolvedValue(
			detailOf({
				messages: [
					user('u1', 'x'),
					messageOf('a1', 'assistant', 'completed', [
						{ type: 'tool', toolUseId: 't', status: 'ok', changed: ['goals'] }
					])
				],
				capability: { available: false, blockedReason: 'user_budget_exhausted' }
			})
		);
		await vi.advanceTimersByTimeAsync(5000);
		await vi.advanceTimersByTimeAsync(100);
		expect(mocks.refreshChatChanges).toHaveBeenCalledOnce();
		expect(chatService.capability?.blockedReason).toBe('user_budget_exhausted');
	});

	it('closes only the open chat when the page is left, keeping the list polling', async () => {
		mocks.listConversations.mockResolvedValue({
			conversations: [itemOf('c1', { activeRun: runOf('running') })],
			total: 1
		});
		const stop = chatService.startListWatch();
		await chatService.loadList();
		mocks.getConversation.mockResolvedValue(
			detailOf({
				messages: [user('u1', 'x'), messageOf('a1', 'assistant', 'in_progress', [text('')])],
				activeRun: runOf('running'),
				lastSeq: 3
			})
		);
		await chatService.open('c1');
		chatService.leave();
		expect(live.aborted).toBe(true);
		expect(chatService.conversationId).toBeNull();
		mocks.listConversations.mockClear();
		await vi.advanceTimersByTimeAsync(5000);
		expect(mocks.listConversations).toHaveBeenCalled();
		stop();
	});

	it('stops watching a run when the chat is opened again, when it is gone and when it takes too long', async () => {
		const active = detailOf({
			messages: [user('u1', 'x'), messageOf('a1', 'assistant', 'in_progress', [text('')])],
			activeRun: runOf('running'),
			lastSeq: 3
		});
		mocks.getConversation.mockResolvedValue(active);
		await chatService.open('c1');
		chatService.close();
		await chatService.open('c1');
		mocks.getConversation.mockClear();
		await vi.advanceTimersByTimeAsync(5000);
		expect(mocks.getConversation).not.toHaveBeenCalled();
		chatService.close();

		mocks.getConversation.mockRejectedValue(rejection(404, 'conversation_not_found'));
		await vi.advanceTimersByTimeAsync(5000);
		const calls = mocks.getConversation.mock.calls.length;
		await vi.advanceTimersByTimeAsync(30_000);
		expect(mocks.getConversation.mock.calls.length).toBe(calls);

		mocks.getConversation.mockResolvedValue(active);
		await chatService.open('c1');
		chatService.close();
		mocks.getConversation.mockRejectedValue(new TypeError('Failed to fetch'));
		await vi.advanceTimersByTimeAsync(25 * 60_000);
		const after = mocks.getConversation.mock.calls.length;
		await vi.advanceTimersByTimeAsync(60_000);
		expect(mocks.getConversation.mock.calls.length).toBe(after);
	});

	it('does not reload on resume while loading, and refreshes the list', async () => {
		mocks.listConversations.mockResolvedValue({ conversations: [itemOf('a')], total: 1 });
		await chatService.loadList();
		mocks.listConversations.mockClear();
		chatService.resume();
		await settle();
		expect(mocks.listConversations).toHaveBeenCalledOnce();
	});
});

describe('what the composer may do', () => {
	const photoMessage = (count: number) =>
		messageOf(
			'u1',
			'user',
			'completed',
			Array.from({ length: count }, (_, i) => ({ type: 'image', url: `/uploads/${i}.webp` }))
		);

	it('is open for a chat that can be written to', async () => {
		await openEmpty();
		expect(chatService.blocked).toBe(false);
		expect(chatService.photoRoom).toBe(5);
		expect(chatService.photosInConversation).toBe(0);
	});

	it('is blocked while chat is unavailable for the account', async () => {
		mocks.getConversation.mockResolvedValue(
			detailOf({ capability: { available: false, blockedReason: 'disabled' } })
		);
		await chatService.open('c1');
		expect(chatService.blocked).toBe(true);
		expect(chatService.notice?.kind).toBe('disabled');
	});

	it('is blocked once the last answer ended because the chat is full', async () => {
		mocks.getConversation.mockResolvedValue(
			detailOf({
				messages: [
					user('u1', 'Hi'),
					messageOf('a1', 'assistant', 'failed', [text('Partial')], {
						reason: 'conversation_too_long'
					})
				]
			})
		);
		await chatService.open('c1');
		expect(chatService.blocked).toBe(true);
	});

	it('is blocked at the limit of user messages', async () => {
		const messages = Array.from({ length: 40 }, (_, i) => user(`u${i}`, `Question ${i}`));
		mocks.getConversation.mockResolvedValue(detailOf({ messages }));
		await chatService.open('c1');
		expect(chatService.blocked).toBe(true);
		expect(chatService.notice?.kind).toBe('conversation_too_long');
	});

	it('counts the photos of the chat and of the message being written', async () => {
		mocks.getConversation.mockResolvedValue(detailOf({ messages: [photoMessage(18)] }));
		await chatService.open('c1');
		expect(chatService.photosInConversation).toBe(18);
		expect(chatService.photoRoom).toBe(2);
		await chatService.addPhotos([new File(['x'], 'a.png', { type: 'image/png' })]);
		expect(chatService.photoRoom).toBe(1);
	});

	it('has no room once the chat holds 20 photos', async () => {
		mocks.getConversation.mockResolvedValue(detailOf({ messages: [photoMessage(20)] }));
		await chatService.open('c1');
		expect(chatService.photoRoom).toBe(0);
	});
});
