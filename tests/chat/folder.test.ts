import { describe, expect, it } from 'vitest';
import {
	acceptQueued,
	acceptSend,
	actionPart,
	applyEvent,
	emptyThread,
	isFollowed,
	polledThread,
	reseedThread,
	seedThread,
	skipEvent,
	upsertMessage,
	withAction,
	withoutQueued,
	withRun,
	type ChatThread
} from '$lib/chat/folder';
import type {
	ChatAction,
	ChatConversationDetail,
	ChatEvent,
	ChatMessage,
	ChatMessagePart,
	ChatQueuedMessage,
	ChatRun
} from '$lib/chat/types';

const NOW = '2026-12-19T10:00:00Z';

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

const messageOf = (
	id: string,
	role: string,
	status: string,
	parts: ChatMessagePart[] = [],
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

const detailOf = (overrides: Partial<ChatConversationDetail> = {}): ChatConversationDetail => ({
	conversation: {
		id: 'c1',
		title: null,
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

const ev = (seq: number, type: string, extra: Partial<ChatEvent> = {}): ChatEvent => ({
	seq,
	type,
	createdAt: NOW,
	...extra
});

const fold = (thread: ChatThread, events: ChatEvent[]) => events.reduce(applyEvent, thread);

const action: ChatAction = {
	id: 'act-1',
	toolUseId: 'tool-1',
	name: 'delete_entry',
	label: 'Delete entry',
	status: 'pending',
	preview: { summary: 'Delete yogurt', details: ['Breakfast'] },
	expiresAt: '2026-12-19T11:00:00Z'
} as ChatAction;

describe('seeding', () => {
	it('takes the messages, the seq and an active run', () => {
		const thread = seedThread(
			detailOf({
				messages: [
					messageOf('u1', 'user', 'completed', [{ type: 'text', text: 'Hi' }], { runId: 'run-0' }),
					messageOf('a0', 'assistant', 'completed', [], { runId: 'run-0' }),
					messageOf('a1', 'assistant', 'in_progress')
				],
				activeRun: runOf('running'),
				lastSeq: 7
			})
		);
		expect(thread.lastSeq).toBe(7);
		expect(thread.activeRun?.id).toBe('run-1');
		expect([...thread.finishedRunIds]).toEqual(['run-0']);
	});

	it('does not take a final run as active', () => {
		const thread = seedThread(detailOf({ activeRun: runOf('completed') }));
		expect(thread.activeRun).toBeNull();
	});

	it('reseeds a thread over the older one with what only it knows', () => {
		const current: ChatThread = {
			...emptyThread('c1'),
			lastSeq: 3,
			seqFloor: 3,
			finishedRunIds: new Set(['run-x']),
			unansweredRuns: {
				'run-y': { status: 'failed', reason: null },
				'run-1': { status: 'failed', reason: null }
			}
		};
		const next = reseedThread(
			current,
			detailOf({ messages: [messageOf('a1', 'assistant', 'completed')], lastSeq: 5 })
		);
		expect(next.lastSeq).toBe(5);
		expect(next.seqFloor).toBe(3);
		expect([...next.finishedRunIds].sort()).toEqual(['run-1', 'run-x']);
		expect(Object.keys(next.unansweredRuns)).toEqual(['run-y']);
	});

	it('keeps the current thread when the answer is older than it', () => {
		const current: ChatThread = { ...emptyThread('c1'), lastSeq: 9 };
		expect(reseedThread(current, detailOf({ lastSeq: 4 }))).toBe(current);
		const afterSend: ChatThread = { ...emptyThread('c1'), seqFloor: 6 };
		expect(reseedThread(afterSend, detailOf({ lastSeq: 5 }))).toBe(afterSend);
	});

	it('seeds when there is no thread or another conversation', () => {
		expect(reseedThread(null, detailOf({ lastSeq: 2 })).lastSeq).toBe(2);
		expect(reseedThread(emptyThread('other'), detailOf({ lastSeq: 2 })).conversationId).toBe('c1');
	});
});

describe('sending', () => {
	it('adds the accepted message and run and sets a floor for older reloads', () => {
		const thread = acceptSend(emptyThread('c1'), {
			message: messageOf('u1', 'user', 'completed', [{ type: 'text', text: 'Hi' }]),
			run: runOf('queued'),
			seq: 4
		});
		expect(thread.messages.map((message) => message.id)).toEqual(['u1']);
		expect(thread.activeRun?.status).toBe('queued');
		expect(thread.seqFloor).toBe(4);
	});

	it('does not store a message twice when the same one is accepted again', () => {
		const accepted = {
			message: messageOf('u1', 'user', 'completed'),
			run: runOf('queued'),
			seq: 4
		};
		const once = acceptSend(emptyThread('c1'), accepted);
		expect(acceptSend(once, accepted).messages).toHaveLength(1);
	});

	it('upserts by id', () => {
		const first = upsertMessage(emptyThread('c1'), messageOf('a1', 'assistant', 'in_progress'));
		const second = upsertMessage(first, messageOf('a1', 'assistant', 'completed'));
		expect(second.messages).toHaveLength(1);
		expect(second.messages[0].status).toBe('completed');
	});
});

describe('runs', () => {
	it('does not let a queued answer set a running run back', () => {
		const running = withRun(emptyThread('c1'), runOf('running'));
		expect(withRun(running, runOf('queued')).activeRun?.status).toBe('running');
	});

	it('does not make a finished run active again', () => {
		const finished = withRun(withRun(emptyThread('c1'), runOf('running')), runOf('completed'));
		expect(finished.activeRun).toBeNull();
		expect(withRun(finished, runOf('running')).activeRun).toBeNull();
	});

	it('keeps another run active when an older one is reported final', () => {
		const thread = withRun(emptyThread('c1'), runOf('running', { id: 'run-2' }));
		const next = withRun(thread, runOf('completed'));
		expect(next.activeRun?.id).toBe('run-2');
		expect(next.finishedRunIds.has('run-1')).toBe(true);
	});

	it('ignores a poll without a run and takes one with a run', () => {
		const thread = withRun(emptyThread('c1'), runOf('running'));
		expect(polledThread(thread, null)).toBe(thread);
		expect(polledThread(thread, runOf('awaiting_confirmation')).activeRun?.status).toBe(
			'awaiting_confirmation'
		);
	});

	it('steps past an event that did not decode', () => {
		const thread = emptyThread('c1');
		expect(skipEvent(thread, 5).lastSeq).toBe(5);
		expect(skipEvent(skipEvent(thread, 5), 3).lastSeq).toBe(5);
		expect(skipEvent(thread, null)).toBe(thread);
		expect(skipEvent(thread, undefined)).toBe(thread);
	});
});

describe('events', () => {
	const started = (thread = emptyThread('c1')) =>
		fold(thread, [
			ev(1, 'message_created', {
				message: messageOf('u1', 'user', 'completed', [{ type: 'text', text: 'Hi' }])
			}),
			ev(2, 'run_started', { runId: 'run-1', messageId: 'a1', run: runOf('running') })
		]);

	it('builds the answer from a run start and text deltas', () => {
		const thread = fold(started(), [
			ev(3, 'text_delta', { runId: 'run-1', messageId: 'a1', partIndex: 0, text: 'Hel' }),
			ev(4, 'text_delta', { runId: 'run-1', messageId: 'a1', partIndex: 0, text: 'lo' })
		]);
		expect(thread.lastSeq).toBe(4);
		expect(thread.activeRun?.status).toBe('running');
		const answer = thread.messages[1];
		expect(answer).toMatchObject({ id: 'a1', role: 'assistant', status: 'in_progress' });
		expect(answer.parts).toEqual([{ type: 'text', text: 'Hello' }]);
	});

	it('ignores events it has seen, so a replay appends no text twice', () => {
		const delta = ev(3, 'text_delta', {
			runId: 'run-1',
			messageId: 'a1',
			partIndex: 0,
			text: 'Hi'
		});
		const once = fold(started(), [delta]);
		const twice = applyEvent(once, delta);
		expect(twice).toBe(once);
		expect(twice.messages[1].parts[0].text).toBe('Hi');
	});

	it('pads parts the stream missed with gaps', () => {
		const thread = fold(started(), [
			ev(3, 'text_delta', { runId: 'run-1', messageId: 'a1', partIndex: 2, text: 'late' })
		]);
		expect(thread.messages[1].parts.map((part) => part.type)).toEqual(['gap', 'gap', 'text']);
	});

	it('ignores edits without a message or part index', () => {
		const thread = started();
		const next = fold(thread, [
			ev(3, 'text_delta', { runId: 'run-1', text: 'x' }),
			ev(4, 'text_delta', { runId: 'run-1', messageId: 'a1', text: 'x' }),
			ev(5, 'text_delta', { runId: 'run-1', messageId: 'a1', partIndex: -1, text: 'x' })
		]);
		expect(next.messages).toEqual(thread.messages);
		expect(next.lastSeq).toBe(5);
	});

	it('tracks a tool from start to finish', () => {
		const thread = fold(started(), [
			ev(3, 'tool_started', {
				runId: 'run-1',
				messageId: 'a1',
				partIndex: 0,
				toolUseId: 't1',
				name: 'log_food',
				label: 'Logging food'
			}),
			ev(4, 'tool_finished', {
				runId: 'run-1',
				messageId: 'a1',
				partIndex: 0,
				toolUseId: 't1',
				status: 'ok',
				summary: null,
				changed: ['entries'],
				changes: [{ domain: 'entries', dates: ['2026-12-19'] }]
			})
		]);
		expect(thread.messages[1].parts[0]).toMatchObject({
			type: 'tool',
			name: 'log_food',
			label: 'Logging food',
			status: 'ok',
			changed: ['entries']
		});
	});

	it('finishes a tool the stream never started', () => {
		const thread = fold(started(), [
			ev(3, 'tool_finished', {
				runId: 'run-1',
				messageId: 'a1',
				partIndex: 0,
				toolUseId: 't1',
				name: 'log_food',
				label: 'Logging food',
				status: 'error',
				summary: 'Not found'
			})
		]);
		expect(thread.messages[1].parts[0]).toMatchObject({
			type: 'tool',
			status: 'error',
			summary: 'Not found'
		});
	});

	it('shows a confirmation card and waits, then resolves it', () => {
		const waiting = fold(started(), [
			ev(3, 'action_required', { runId: 'run-1', messageId: 'a1', partIndex: 0, action })
		]);
		expect(waiting.activeRun?.status).toBe('awaiting_confirmation');
		expect(waiting.messages[1].parts[0]).toMatchObject({
			type: 'action',
			actionId: 'act-1',
			status: 'pending',
			preview: { summary: 'Delete yogurt', details: ['Breakfast'] }
		});
		const resolved = applyEvent(
			waiting,
			ev(4, 'action_resolved', {
				runId: 'run-1',
				messageId: 'a1',
				partIndex: 0,
				actionId: 'act-1',
				status: 'approved'
			})
		);
		expect(resolved.messages[1].parts[0].status).toBe('approved');
	});

	it('finds the card by its id when the part index no longer matches', () => {
		const waiting = fold(started(), [
			ev(3, 'action_required', { runId: 'run-1', messageId: 'a1', partIndex: 0, action })
		]);
		const resolved = applyEvent(
			waiting,
			ev(4, 'action_resolved', { runId: 'run-1', actionId: 'act-1', status: 'expired' })
		);
		expect(resolved.messages[1].parts[0].status).toBe('expired');
		expect(applyEvent(waiting, ev(5, 'action_resolved', { runId: 'run-1' })).messages).toEqual(
			waiting.messages
		);
		expect(
			applyEvent(waiting, ev(5, 'action_resolved', { runId: 'run-1', status: 'approved' })).messages
		).toEqual(waiting.messages);
	});

	it('ignores an action_required without an action and does not pause another run', () => {
		const thread = started();
		expect(applyEvent(thread, ev(3, 'action_required', { runId: 'run-1' })).messages).toEqual(
			thread.messages
		);
		const other = applyEvent(
			thread,
			ev(3, 'action_required', { runId: 'run-9', messageId: 'a9', partIndex: 0, action })
		);
		expect(other.activeRun?.status).toBe('running');
	});

	it('replaces the answer with the completed message and ends the run', () => {
		const thread = fold(started(), [
			ev(3, 'text_delta', { runId: 'run-1', messageId: 'a1', partIndex: 0, text: 'Hel' }),
			ev(4, 'message_completed', {
				runId: 'run-1',
				message: messageOf('a1', 'assistant', 'completed', [{ type: 'text', text: 'Hello!' }])
			}),
			ev(5, 'run_finished', { runId: 'run-1', messageId: 'a1', status: 'completed' })
		]);
		expect(thread.messages).toHaveLength(2);
		expect(thread.messages[1]).toMatchObject({ status: 'completed' });
		expect(thread.messages[1].parts[0].text).toBe('Hello!');
		expect(thread.activeRun).toBeNull();
		expect(thread.finishedRunIds.has('run-1')).toBe(true);
	});

	it('settles an answer that is still in progress with the final status and reason', () => {
		const thread = fold(started(), [
			ev(3, 'run_finished', {
				runId: 'run-1',
				messageId: 'a1',
				status: 'completed',
				reason: 'output_limit'
			})
		]);
		expect(thread.messages[1]).toMatchObject({ status: 'completed', reason: 'output_limit' });
	});

	it('reads the final status and reason from the run when the event has none of its own', () => {
		const thread = fold(started(), [
			ev(3, 'run_finished', {
				runId: 'run-1',
				messageId: 'a1',
				run: runOf('failed', { reason: 'api_error' })
			})
		]);
		expect(thread.messages[1]).toMatchObject({ status: 'failed', reason: 'api_error' });
	});

	it('remembers how a run ended that never produced an answer', () => {
		const thread = fold(emptyThread('c1'), [
			ev(1, 'message_created', { message: messageOf('u1', 'user', 'completed') }),
			ev(2, 'run_finished', { runId: 'run-1', status: 'failed', reason: 'not_configured' })
		]);
		expect(thread.unansweredRuns).toEqual({
			'run-1': { status: 'failed', reason: 'not_configured' }
		});
	});

	it('shows an error before the answer started, until the run says how it ended', () => {
		const failed = fold(emptyThread('c1'), [ev(1, 'error', { runId: 'run-1', code: 'api_error' })]);
		expect(failed.unansweredRuns['run-1']).toEqual({ status: 'failed', reason: 'api_error' });
		expect(
			applyEvent(failed, ev(2, 'error', { runId: 'run-1', code: 'other' })).unansweredRuns
		).toEqual(failed.unansweredRuns);
		const finished = applyEvent(
			failed,
			ev(3, 'run_finished', { runId: 'run-1', status: 'interrupted', reason: 'server_restart' })
		);
		expect(finished.unansweredRuns['run-1']).toEqual({
			status: 'interrupted',
			reason: 'server_restart'
		});
	});

	it('ignores an error that has no run or comes after an answer', () => {
		const thread = started();
		expect(applyEvent(thread, ev(3, 'error', { code: 'x' })).unansweredRuns).toEqual({});
		const answered = fold(thread, [
			ev(3, 'text_delta', { runId: 'run-1', messageId: 'a1', partIndex: 0, text: 'x' }),
			ev(4, 'error', { runId: 'run-1', code: 'x' })
		]);
		expect(answered.unansweredRuns).toEqual({});
	});

	it('advances past an event of an unknown type without applying it', () => {
		const thread = started();
		const next = applyEvent(thread, ev(9, 'something_new', { text: 'x' }));
		expect(next.lastSeq).toBe(9);
		expect(next.messages).toEqual(thread.messages);
	});

	it('does not add a user message twice or without a message', () => {
		const thread = started();
		expect(applyEvent(thread, ev(3, 'message_created')).messages).toEqual(thread.messages);
		const again = applyEvent(
			thread,
			ev(4, 'message_created', {
				message: messageOf('u1', 'user', 'completed', [{ type: 'text', text: 'Hi' }])
			})
		);
		expect(again.messages).toHaveLength(2);
	});
});

describe('queued messages', () => {
	const queuedOf = (id: string, holdReason: string | null = null): ChatQueuedMessage => ({
		id,
		conversationId: 'c1',
		text: id,
		imageUrls: [],
		holdReason,
		createdAt: NOW
	});
	const ids = (thread: ChatThread) => thread.queued.map((message) => message.id);

	it('keeps the thread as it is when an unknown message is removed or an event has no message', () => {
		const thread = seedThread(detailOf({ queuedMessages: [queuedOf('q1')], lastSeq: 1 }));
		expect(withoutQueued(thread, 'q9')).toBe(thread);
		expect(ids(applyEvent(thread, ev(2, 'message_queued')))).toEqual(['q1']);
		expect(ids(applyEvent(thread, ev(2, 'queue_removed')))).toEqual(['q1']);
	});

	it('takes the message of a repeated send whose id was already waiting', () => {
		const thread = seedThread(detailOf({ queuedMessages: [queuedOf('q1', 'stopped')] }));
		const next = acceptQueued(thread, {
			queued: queuedOf('q1'),
			message: null,
			run: null,
			seq: null
		});
		expect(next.queued).toEqual([queuedOf('q1')]);
		expect(isFollowed(next)).toBe(true);
	});

	it('does not lose a queued message to a reload that is older than it', () => {
		const thread = acceptQueued(seedThread(detailOf({ lastSeq: 3 })), {
			queued: queuedOf('q1'),
			message: null,
			run: null,
			seq: 4
		});
		expect(ids(reseedThread(thread, detailOf({ lastSeq: 3 })))).toEqual(['q1']);
		expect(ids(reseedThread(thread, detailOf({ lastSeq: 4 })))).toEqual([]);
	});
});

describe('actions', () => {
	it('builds the action part of an action', () => {
		expect(actionPart(action)).toMatchObject({
			type: 'action',
			actionId: 'act-1',
			toolUseId: 'tool-1',
			name: 'delete_entry',
			label: 'Delete entry',
			status: 'pending'
		});
	});

	it('replaces the card with the action as the server has it now', () => {
		const thread = upsertMessage(
			emptyThread('c1'),
			messageOf('a1', 'assistant', 'in_progress', [actionPart(action), { type: 'text', text: 'x' }])
		);
		const next = withAction(thread, { ...action, status: 'expired' });
		expect(next.messages[0].parts[0].status).toBe('expired');
		expect(next.messages[0].parts[1].text).toBe('x');
		const unrelated = withAction(thread, { ...action, id: 'other', status: 'expired' });
		expect(unrelated.messages[0].parts[0].status).toBe('pending');
	});
});
