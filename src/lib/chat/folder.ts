import {
	ChatEventType,
	ChatPartType,
	ChatRole,
	ChatStatus,
	isActiveRun,
	type ChatAction,
	type ChatConversationDetail,
	type ChatEvent,
	type ChatMessage,
	type ChatMessageAccepted,
	type ChatMessagePart,
	type ChatMessageQueued,
	type ChatQueuedMessage,
	type ChatRun
} from './types';

export type ChatRunEnd = { status: string; reason: string | null };

/** One conversation as the client shows it: messages in display form, folded up to `lastSeq`. */
export type ChatThread = {
	conversationId: string;
	messages: ChatMessage[];
	lastSeq: number;
	activeRun: ChatRun | null;
	/** Messages waiting on the server for the assistant, oldest first; not in `messages` yet. */
	queued: ChatQueuedMessage[];
	/** The seq of the newest accepted send: a reload older than this would drop that message. */
	seqFloor: number;
	/** Runs whose end is known here; a late response never makes one of them active again. */
	finishedRunIds: ReadonlySet<string>;
	/** Ends of runs without an answer message, by run id (a user message carries its run's id). */
	unansweredRuns: Readonly<Record<string, ChatRunEnd>>;
};

export const emptyThread = (conversationId: string): ChatThread => ({
	conversationId,
	messages: [],
	lastSeq: 0,
	activeRun: null,
	queued: [],
	seqFloor: 0,
	finishedRunIds: new Set(),
	unansweredRuns: {}
});

const withMessages = (thread: ChatThread, messages: ChatMessage[]): ChatThread => ({
	...thread,
	messages
});

/**
 * Folds chat events into threads the way the server builds its stored messages
 * (docs/ai-chat.md §5.3 and §9), so a live answer and a reloaded one look the same. Every
 * event at or below `lastSeq` is ignored, which makes replays after a reconnect harmless: no
 * text is appended twice. Every function returns a new thread and leaves its input alone.
 */
export function seedThread(detail: ChatConversationDetail): ChatThread {
	return {
		...emptyThread(detail.conversation.id),
		messages: detail.messages,
		lastSeq: detail.lastSeq,
		activeRun: detail.activeRun && isActiveRun(detail.activeRun.status) ? detail.activeRun : null,
		queued: detail.queuedMessages ?? [],
		finishedRunIds: new Set(
			detail.messages
				.filter(
					(message) => message.role !== ChatRole.user && message.status !== ChatStatus.inProgress
				)
				.flatMap((message) => (message.runId ? [message.runId] : []))
		)
	};
}

/**
 * A conversation GET replaces what was folded so far, unless it is older: a stream that kept
 * running while the GET was in flight may already be past its lastSeq, and a send accepted
 * meanwhile may be past it too (`seqFloor`).
 */
export function reseedThread(
	current: ChatThread | null,
	detail: ChatConversationDetail
): ChatThread {
	if (!current || current.conversationId !== detail.conversation.id) return seedThread(detail);
	if (detail.lastSeq < Math.max(current.lastSeq, current.seqFloor)) return current;
	const seeded = seedThread(detail);
	const answered = new Set(
		seeded.messages
			.filter((message) => message.role !== ChatRole.user)
			.flatMap((message) => (message.runId ? [message.runId] : []))
	);
	return {
		...seeded,
		seqFloor: current.seqFloor,
		finishedRunIds: new Set([...seeded.finishedRunIds, ...current.finishedRunIds]),
		unansweredRuns: Object.fromEntries(
			Object.entries(current.unansweredRuns).filter(([runId]) => !answered.has(runId))
		)
	};
}

/** A send's 202: its message, its run, and a floor no older reload may go below. */
export function acceptSend(thread: ChatThread, accepted: ChatMessageAccepted): ChatThread {
	const next = withActiveRun(upsertMessage(thread, accepted.message), accepted.run);
	return { ...next, seqFloor: Math.max(next.seqFloor, accepted.seq) };
}

/**
 * The 202 of the queue endpoint: the message started, or it waits its turn. When the stream was
 * faster, it may already know better (the message was held or removed since): it wins.
 */
export function acceptQueued(thread: ChatThread, result: ChatMessageQueued): ChatThread {
	const seq = result.seq ?? 0;
	if (result.message && result.run) {
		return acceptSend(withoutQueued(thread, result.message.id), {
			message: result.message,
			run: result.run,
			seq
		});
	}
	if (!result.queued || (seq > 0 && seq <= thread.lastSeq)) return thread;
	const next = upsertQueued(thread, result.queued);
	return { ...next, seqFloor: Math.max(next.seqFloor, seq) };
}

/** Whether something still happens on its own: a run is active, or a message waits for one. */
export const isFollowed = (thread: ChatThread): boolean =>
	thread.activeRun !== null || thread.queued.some((message) => message.holdReason === null);

/** A message that started meanwhile is in `messages`: a late response does not queue it again. */
function upsertQueued(thread: ChatThread, queued: ChatQueuedMessage): ChatThread {
	if (thread.messages.some((message) => message.id === queued.id)) return thread;
	const index = thread.queued.findIndex((existing) => existing.id === queued.id);
	return {
		...thread,
		queued: index === -1 ? [...thread.queued, queued] : thread.queued.with(index, queued)
	};
}

export const withoutQueued = (thread: ChatThread, id: string): ChatThread =>
	thread.queued.some((message) => message.id === id)
		? { ...thread, queued: thread.queued.filter((message) => message.id !== id) }
		: thread;

/**
 * The run a poll reported. No active run in a page is not taken as the end of the run: the page
 * may have been read before its `run_finished` was written, so that event decides.
 */
export function polledThread(thread: ChatThread, run: ChatRun | null): ChatThread {
	return run ? withActiveRun(thread, run) : thread;
}

/** Takes a run state from a response: active runs are followed, a final one ends following. */
export const withRun = (thread: ChatThread, run: ChatRun | null): ChatThread =>
	withActiveRun(thread, run);

/** Steps past an event that is not applied (one that did not decode). */
export function skipEvent(thread: ChatThread, seq: number | null | undefined): ChatThread {
	return seq != null && seq > thread.lastSeq ? { ...thread, lastSeq: seq } : thread;
}

export function applyEvent(thread: ChatThread, event: ChatEvent): ChatThread {
	if (event.seq <= thread.lastSeq) return thread;
	return { ...foldEvent(thread, event), lastSeq: event.seq };
}

function foldEvent(thread: ChatThread, event: ChatEvent): ChatThread {
	switch (event.type) {
		case ChatEventType.messageCreated:
			return event.message
				? withActiveRun(
						upsertMessage(withoutQueued(thread, event.message.id), event.message),
						event.run ?? null
					)
				: thread;
		case ChatEventType.messageQueued:
			return event.queued ? upsertQueued(thread, event.queued) : thread;
		case ChatEventType.queueRemoved:
			return event.messageId ? withoutQueued(thread, event.messageId) : thread;
		case ChatEventType.messageCompleted:
			return event.message ? upsertMessage(thread, event.message) : thread;
		case ChatEventType.runStarted:
		case ChatEventType.runResumed:
			return withActiveRun(withAssistantMessage(thread, event), event.run ?? null);
		case ChatEventType.textDelta:
			return editPart(thread, event, (part) =>
				part?.type === ChatPartType.text
					? { ...part, text: (part.text ?? '') + (event.text ?? '') }
					: { type: ChatPartType.text, text: event.text ?? '' }
			);
		case ChatEventType.toolStarted:
			return editPart(thread, event, () => ({
				type: ChatPartType.tool,
				toolUseId: event.toolUseId,
				name: event.name,
				label: event.label,
				status: ChatStatus.toolRunning
			}));
		case ChatEventType.toolFinished:
			return editPart(thread, event, (part) => {
				const tool: ChatMessagePart =
					part?.type === ChatPartType.tool
						? part
						: {
								type: ChatPartType.tool,
								toolUseId: event.toolUseId,
								name: event.name,
								label: event.label
							};
				return {
					...tool,
					status: event.status,
					summary: event.summary,
					changed: event.changed,
					changes: event.changes
				};
			});
		case ChatEventType.actionRequired:
			return event.action
				? awaiting(
						editPart(thread, event, () => actionPart(event.action!)),
						event.runId
					)
				: thread;
		case ChatEventType.actionResolved:
			return resolveAction(thread, event);
		case ChatEventType.runFinished:
			return finishRun(thread, event);
		case ChatEventType.error:
			return failedUnanswered(thread, event);
		default:
			return thread;
	}
}

/** Replaces the action part of `action` with its current state, e.g. from a 409 body. */
export function withAction(thread: ChatThread, action: ChatAction): ChatThread {
	return withMessages(
		thread,
		thread.messages.map((message) =>
			message.parts.some((part) => part.type === ChatPartType.action && part.actionId === action.id)
				? {
						...message,
						parts: message.parts.map((part) =>
							part.type === ChatPartType.action && part.actionId === action.id
								? actionPart(action)
								: part
						)
					}
				: message
		)
	);
}

export function upsertMessage(thread: ChatThread, message: ChatMessage): ChatThread {
	const index = thread.messages.findIndex((existing) => existing.id === message.id);
	if (index === -1) return withMessages(thread, [...thread.messages, message]);
	const messages = [...thread.messages];
	messages[index] = message;
	return withMessages(thread, messages);
}

function withActiveRun(thread: ChatThread, run: ChatRun | null): ChatThread {
	if (!run) return thread;
	if (isActiveRun(run.status)) {
		if (thread.finishedRunIds.has(run.id)) return thread;
		// A response answered before the run started (`queued`) arriving after its
		// `run_started` must not set the run back.
		if (
			run.status === ChatStatus.queued &&
			thread.activeRun?.id === run.id &&
			thread.activeRun.status === ChatStatus.running
		) {
			return thread;
		}
		return { ...thread, activeRun: run };
	}
	const finishedRunIds = new Set([...thread.finishedRunIds, run.id]);
	return thread.activeRun?.id === run.id
		? { ...thread, activeRun: null, finishedRunIds }
		: { ...thread, finishedRunIds };
}

const hasAnswer = (thread: ChatThread, runId: string): boolean =>
	thread.messages.some((message) => message.role !== ChatRole.user && message.runId === runId);

/** An `error` before the answer started: shown until its `run_finished` says how the run ended. */
function failedUnanswered(thread: ChatThread, event: ChatEvent): ChatThread {
	const runId = event.runId;
	if (!runId || hasAnswer(thread, runId) || runId in thread.unansweredRuns) return thread;
	return {
		...thread,
		unansweredRuns: {
			...thread.unansweredRuns,
			[runId]: { status: ChatStatus.failed, reason: event.code ?? null }
		}
	};
}

function awaiting(thread: ChatThread, runId: string | undefined): ChatThread {
	const run = thread.activeRun;
	if (!run || (runId && run.id !== runId)) return thread;
	return { ...thread, activeRun: { ...run, status: ChatStatus.awaitingConfirmation } };
}

function withAssistantMessage(thread: ChatThread, event: ChatEvent): ChatThread {
	const id = event.messageId;
	if (!id || thread.messages.some((message) => message.id === id)) return thread;
	const assistant: ChatMessage = {
		id,
		conversationId: thread.conversationId,
		role: ChatRole.assistant,
		status: ChatStatus.inProgress,
		reason: null,
		runId: event.runId ?? null,
		parts: [],
		createdAt: event.createdAt,
		updatedAt: event.createdAt
	};
	return withMessages(thread, [...thread.messages, assistant]);
}

function editPart(
	thread: ChatThread,
	event: ChatEvent,
	transform: (part: ChatMessagePart | undefined) => ChatMessagePart
): ChatThread {
	const id = event.messageId;
	const index = event.partIndex;
	if (!id || index == null || index < 0) return thread;
	const withMessage = withAssistantMessage(thread, event);
	return withMessages(
		withMessage,
		withMessage.messages.map((message) => {
			if (message.id !== id) return message;
			const parts = [...message.parts];
			while (parts.length < index) parts.push({ type: ChatPartType.gap });
			const edited = transform(parts[index]);
			if (index < parts.length) parts[index] = edited;
			else parts.push(edited);
			return { ...message, parts, updatedAt: event.createdAt };
		})
	);
}

function resolveAction(thread: ChatThread, event: ChatEvent): ChatThread {
	const status = event.status;
	if (!status) return thread;
	const actionId = event.actionId;
	const atIndex = thread.messages.find((message) => message.id === event.messageId)?.parts[
		event.partIndex ?? -1
	];
	if (atIndex?.type === ChatPartType.action && (!actionId || atIndex.actionId === actionId)) {
		return editPart(thread, event, () => ({ ...atIndex, status }));
	}
	if (!actionId) return thread;
	return withMessages(
		thread,
		thread.messages.map((message) => ({
			...message,
			parts: message.parts.map((part) =>
				part.type === ChatPartType.action && part.actionId === actionId ? { ...part, status } : part
			)
		}))
	);
}

function finishRun(thread: ChatThread, event: ChatEvent): ChatThread {
	const runId = event.runId ?? event.run?.id;
	const messageId = event.messageId;
	const finalStatus = event.status ?? event.run?.status;
	const settled =
		!messageId || !finalStatus
			? thread.messages
			: thread.messages.map((message) =>
					message.id === messageId && message.status === ChatStatus.inProgress
						? {
								...message,
								status: finalStatus,
								reason: event.reason ?? event.run?.reason ?? null,
								updatedAt: event.createdAt
							}
						: message
				);
	const unanswered =
		runId && !messageId && finalStatus && !hasAnswer(thread, runId)
			? {
					...thread.unansweredRuns,
					[runId]: { status: finalStatus, reason: event.reason ?? event.run?.reason ?? null }
				}
			: thread.unansweredRuns;
	return {
		...thread,
		messages: settled,
		activeRun: runId && thread.activeRun?.id === runId ? null : thread.activeRun,
		finishedRunIds: runId ? new Set([...thread.finishedRunIds, runId]) : thread.finishedRunIds,
		unansweredRuns: unanswered
	};
}

export function actionPart(action: ChatAction): ChatMessagePart {
	return {
		type: ChatPartType.action,
		actionId: action.id,
		toolUseId: action.toolUseId,
		name: action.name,
		label: action.label,
		status: action.status,
		preview: action.preview,
		...(action.expiresAt ? { expiresAt: action.expiresAt } : {})
	};
}
