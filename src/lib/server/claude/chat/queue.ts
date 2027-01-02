import { and, asc, count, eq, isNull, sql } from 'drizzle-orm';
import { getDB } from '../../db';
import type { TxOrDb } from '../../ownership';
import { getUserTimeZone } from '../../preferences';
import { chatConversations, chatQueuedMessages, type ChatQueuedMessage } from '../../schema';
import type { ClaudeGateState } from '../capability';
import { loadChatApprovals } from './approvals';
import { getChatGateState } from './capability';
import type { ChatHoldReason } from './codes';
import {
	appendEvents,
	notifyConversation,
	type ChatEvent,
	type ChatQueuedMessageView
} from './events';
import { getActiveRun } from './store';
import { hasRoom, storeTurn, type TurnContext } from './turns';

export function serializeQueued(row: ChatQueuedMessage): ChatQueuedMessageView {
	return {
		id: row.id,
		conversationId: row.conversationId,
		text: row.text,
		imageUrls: row.imageUrls ?? [],
		holdReason: row.holdReason,
		createdAt: row.createdAt.toISOString()
	};
}

export const chatGateCode = (gate: ClaudeGateState) =>
	gate.blockedBy === 'user_budget_exhausted' || gate.blockedBy === 'global_budget_exhausted'
		? 'budget_exhausted'
		: 'chat_unavailable';

const oldestFirst = [asc(chatQueuedMessages.createdAt), asc(chatQueuedMessages.id)];

export async function listQueued(db: TxOrDb, conversationId: string): Promise<ChatQueuedMessage[]> {
	return db
		.select()
		.from(chatQueuedMessages)
		.where(eq(chatQueuedMessages.conversationId, conversationId))
		.orderBy(...oldestFirst);
}

/** What a conversation's queue holds, and how many of its messages wait for a run rather than for the user. */
export async function queueSize(tx: TxOrDb, conversationId: string) {
	const [row] = await tx
		.select({
			messages: count(),
			waiting:
				sql<number>`count(*) filter (where ${chatQueuedMessages.holdReason} is null)`.mapWith(
					Number
				),
			images:
				sql<number>`coalesce(sum(coalesce(array_length(${chatQueuedMessages.imageUrls}, 1), 0)), 0)`.mapWith(
					Number
				),
			imageBytes: sql<number>`coalesce(sum(${chatQueuedMessages.imageBytes}), 0)`.mapWith(Number)
		})
		.from(chatQueuedMessages)
		.where(eq(chatQueuedMessages.conversationId, conversationId));
	return {
		messages: Number(row?.messages ?? 0),
		waiting: row?.waiting ?? 0,
		images: row?.images ?? 0,
		imageBytes: row?.imageBytes ?? 0
	};
}

/** Queued messages count against the daily limit before they run. */
export async function queuedByUser(userId: string): Promise<number> {
	const [row] = await getDB()
		.select({ count: count() })
		.from(chatQueuedMessages)
		.where(eq(chatQueuedMessages.userId, userId));
	return Number(row?.count ?? 0);
}

/** Makes the waiting messages of a conversation wait for the user; returns the events that say so. */
export async function holdQueue(
	tx: TxOrDb,
	conversationId: string,
	reason: ChatHoldReason
): Promise<ChatEvent[]> {
	const held = await tx
		.update(chatQueuedMessages)
		.set({ holdReason: reason })
		.where(
			and(
				eq(chatQueuedMessages.conversationId, conversationId),
				isNull(chatQueuedMessages.holdReason)
			)
		)
		.returning();
	return held
		.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
		.map((row) => ({ type: 'message_queued', queued: serializeQueued(row) }));
}

const nextWaiting = async (db: TxOrDb, conversationId: string) => {
	const [row] = await db
		.select()
		.from(chatQueuedMessages)
		.where(
			and(
				eq(chatQueuedMessages.conversationId, conversationId),
				isNull(chatQueuedMessages.holdReason)
			)
		)
		.orderBy(...oldestFirst)
		.limit(1);
	return row ?? null;
};

/**
 * Turns the oldest waiting message into the conversation's next turn when no
 * run is active and returns its run for the executor. When the gates are
 * closed or the conversation is full, the whole queue waits for the user
 * instead: a budget that comes back next month must not wake old messages.
 */
export async function startNextQueued(
	conversationId: string
): Promise<{ runId: string; userId: string } | null> {
	const db = getDB();
	const candidate = await nextWaiting(db, conversationId);
	if (!candidate || (await getActiveRun(db, conversationId))) return null;
	const gate = await getChatGateState(candidate.userId);
	const timeZone = await getUserTimeZone(candidate.userId);
	const approvals = await loadChatApprovals(candidate.userId);

	const started = await db.transaction(async (tx) => {
		const [conversation] = await tx
			.select()
			.from(chatConversations)
			.where(eq(chatConversations.id, conversationId))
			.for('update');
		if (!conversation || (await getActiveRun(tx, conversationId))) return null;
		const next = await nextWaiting(tx, conversationId);
		if (!next) return null;
		const images = next.imageUrls ?? [];
		const hold = !gate.available
			? chatGateCode(gate)
			: (await hasRoom(tx, conversationId, images.length, next.imageBytes))
				? null
				: 'conversation_too_long';
		if (hold) {
			await appendEvents(tx, conversationId, await holdQueue(tx, conversationId, hold));
			return null;
		}
		return storeTurn(tx, conversation, {
			id: next.id,
			userId: next.userId,
			text: next.text,
			imageUrls: images,
			imageBytes: next.imageBytes,
			context: next.context as TurnContext,
			timeZone,
			receivedAt: next.createdAt,
			approvals
		});
	});
	notifyConversation(conversationId);
	return started ? { runId: started.run.id, userId: candidate.userId } : null;
}

/** Conversations whose queue should move: a restart can leave one behind. */
export async function conversationsWithWaitingMessages(): Promise<string[]> {
	const rows = await getDB()
		.selectDistinct({ conversationId: chatQueuedMessages.conversationId })
		.from(chatQueuedMessages)
		.where(isNull(chatQueuedMessages.holdReason));
	return rows.map((row) => row.conversationId);
}
