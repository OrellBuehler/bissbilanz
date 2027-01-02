import { and, count, eq, sql } from 'drizzle-orm';
import type { TxOrDb } from '../../ownership';
import {
	chatConversations,
	chatMessageLog,
	chatMessages,
	chatQueuedMessages,
	chatRuns,
	type ChatConversation,
	type ChatRun
} from '../../schema';
import {
	AUTO_TITLE_CHARS,
	MAX_CONVERSATION_BYTES,
	MAX_CONVERSATION_IMAGE_BYTES,
	MAX_IMAGES_PER_CONVERSATION,
	MAX_USER_MESSAGES_PER_CONVERSATION
} from './constants';
import { appendEvents, type ChatMessageView, type ChatPart } from './events';
import type { ChatApprovals } from './approvals';
import { buildUserContent } from './prompt';
import { serializeMessage, serializeRun } from './store';
import { appendRaw, transcriptSize } from './transcript';

export type TurnContext = {
	date: string | null;
	timezone: string | null;
	locale: string;
	// Only on a message that waited on the device before it was sent.
	writtenAt?: string;
};

export type Turn = {
	id: string;
	userId: string;
	text: string;
	imageUrls: string[];
	imageBytes: number;
	context: TurnContext;
	// The user's time zone preference and the moment the server took the message.
	timeZone: string;
	receivedAt: Date;
	approvals: ChatApprovals;
};

const LATE_AFTER_MS = 60_000;
const LATE_AT_MOST_MS = 90 * 86_400_000;

/** When the user wrote a message that waited on their device; null for one sent right away. */
export function writtenLate(context: TurnContext, receivedAt: Date): Date | null {
	if (!context.writtenAt) return null;
	const written = new Date(context.writtenAt);
	const age = receivedAt.getTime() - written.getTime();
	return age >= LATE_AFTER_MS && age <= LATE_AT_MOST_MS ? written : null;
}

export type StoredTurn = { message: ChatMessageView; run: ChatRun; seq: number };

function autoTitle(text: string): string {
	const flat = text.replace(/\s+/g, ' ').trim();
	return flat.length <= AUTO_TITLE_CHARS
		? flat
		: `${flat.slice(0, AUTO_TITLE_CHARS - 1).trimEnd()}…`;
}

/** Whether the conversation can take one more message with these photos, beside what is reserved. */
export async function hasRoom(
	tx: TxOrDb,
	conversationId: string,
	images: number,
	imageBytes: number,
	reserved = { messages: 0, images: 0, imageBytes: 0 }
): Promise<boolean> {
	const [sent] = await tx
		.select({
			messages: count(),
			images:
				sql<number>`coalesce(sum(coalesce(array_length(${chatMessages.imageUrls}, 1), 0)), 0)`.mapWith(
					Number
				)
		})
		.from(chatMessages)
		.where(and(eq(chatMessages.conversationId, conversationId), eq(chatMessages.role, 'user')));
	const size = await transcriptSize(tx, conversationId);
	return (
		Number(sent?.messages ?? 0) + reserved.messages < MAX_USER_MESSAGES_PER_CONVERSATION &&
		size.bytes < MAX_CONVERSATION_BYTES &&
		(sent?.images ?? 0) + reserved.images + images <= MAX_IMAGES_PER_CONVERSATION &&
		size.imageBytes + reserved.imageBytes + imageBytes <= MAX_CONVERSATION_IMAGE_BYTES
	);
}

/**
 * Stores a message as the conversation's next user turn, with a queued run to
 * answer it. The caller holds the lock on the conversation and has checked
 * that no run is active.
 */
export async function storeTurn(
	tx: TxOrDb,
	conversation: ChatConversation,
	turn: Turn
): Promise<StoredTurn> {
	const parts: ChatPart[] = [
		...turn.imageUrls.map((url): ChatPart => ({ type: 'image', url })),
		{ type: 'text', text: turn.text }
	];
	const writtenAt = writtenLate(turn.context, turn.receivedAt);
	const content = buildUserContent(
		turn.text,
		turn.imageUrls.map((url) => url.slice('/uploads/'.length)),
		{
			now: writtenAt ?? turn.receivedAt,
			arrivedAt: writtenAt ? new Date() : null,
			timeZone: turn.timeZone,
			viewedDate: turn.context.date,
			deviceTimeZone: turn.context.timezone,
			locale: turn.context.locale,
			approvals: turn.approvals
		}
	);
	await tx.insert(chatMessageLog).values({ userId: turn.userId });
	const [message] = await tx
		.insert(chatMessages)
		.values({
			id: turn.id,
			conversationId: conversation.id,
			userId: turn.userId,
			role: 'user',
			status: 'completed',
			parts,
			imageUrls: turn.imageUrls.length > 0 ? turn.imageUrls : null,
			context: turn.context
		})
		.returning();
	await appendRaw(tx, conversation.id, null, [
		{ role: 'user', content, imageBytes: turn.imageBytes }
	]);
	const [run] = await tx
		.insert(chatRuns)
		.values({
			conversationId: conversation.id,
			userId: turn.userId,
			userMessageId: message!.id,
			status: 'queued'
		})
		.returning();
	await tx.update(chatMessages).set({ runId: run!.id }).where(eq(chatMessages.id, message!.id));
	await tx
		.update(chatConversations)
		.set({
			lastMessageAt: sql`now()`,
			updatedAt: sql`now()`,
			...(conversation.title === null ? { title: autoTitle(turn.text) } : {})
		})
		.where(eq(chatConversations.id, conversation.id));
	const view = { ...serializeMessage(message!), runId: run!.id };
	const [created] = await appendEvents(tx, conversation.id, [
		{ type: 'message_created', message: view, run: serializeRun(run!) }
	]);
	await tx
		.update(chatMessages)
		.set({ createdSeq: created!.seq })
		.where(eq(chatMessages.id, message!.id));
	await tx
		.delete(chatQueuedMessages)
		.where(
			and(
				eq(chatQueuedMessages.id, turn.id),
				eq(chatQueuedMessages.conversationId, conversation.id)
			)
		);
	return { message: view, run: run!, seq: created!.seq };
}
