import { json } from '@sveltejs/kit';
import * as Sentry from '@sentry/sveltekit';
import { and, asc, count, eq, gt, lte, min, sql } from 'drizzle-orm';
import { getDB } from '../../db';
import { ApiError, rateLimitedResponse, RateLimitError } from '../../errors';
import {
	dropUploadFiles,
	ownsUpload,
	unlinkUploads,
	UPLOAD_DIR,
	UPLOAD_FILENAME_PATTERN,
	writeUploadFile
} from '../../images';
import { uploadQuotaBytes, usedUploadBytes } from '../../food-bulk';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getUserTimeZone } from '../../preferences';
import {
	chatActiveRunStatusValues,
	chatConversations,
	chatEvents,
	chatMessageLog,
	chatMessages,
	chatQueuedMessages,
	chatRuns,
	chatToolCalls,
	uploads,
	users,
	type ChatMessageRow,
	type ChatQueuedMessage
} from '../../schema';
import type { ChatMessageCreate } from '../../validation/chat';
import { modelSupport } from '../models';
import { loadChatApprovals } from './approvals';
import type { ChatErrorCode } from './codes';
import { getChatCapabilitySafe, getChatGateState, toChatCapability } from './capability';
import {
	CHAT_DAY_WINDOW_MS,
	MAX_CHAT_MESSAGES_PER_DAY,
	MAX_QUEUED_MESSAGES_PER_CONVERSATION
} from './constants';
import {
	appendEvents,
	foldParts,
	notifyConversation,
	toEventRecord,
	type ChatPart,
	type ChatQueuedMessageView
} from './events';
import {
	continueQueue,
	enqueueChatRun,
	isChatRunActiveHere,
	reconcileConversation,
	stopChatRun
} from './executor';
import { finalizeRun, finalizeRunInTx } from './finalize';
import { toChatLocale } from './labels';
import { wellFormedText } from './prompt';
import { chatGateCode, listQueued, queuedByUser, queueSize, serializeQueued } from './queue';
import {
	deleteConversationRow,
	getActiveRun,
	getConversation,
	getRunForUser,
	listMessages,
	listPendingActions,
	serializeAction,
	serializeConversation,
	serializeMessage,
	serializeRun
} from './store';
import { transcriptSize } from './transcript';
import { hasRoom, storeTurn, type StoredTurn } from './turns';

const STATUS: Record<ChatErrorCode, number> = {
	conversation_not_found: 404,
	conversation_exists: 409,
	message_id_conflict: 409,
	run_active: 409,
	conversation_too_long: 409,
	daily_limit_reached: 429,
	chat_unavailable: 403,
	budget_exhausted: 403,
	invalid_image: 400,
	upload_quota_exceeded: 409,
	run_not_found: 404,
	run_not_active: 409,
	action_not_found: 404,
	action_not_pending: 409,
	action_expired: 409,
	images_unsupported: 400,
	queue_full: 409,
	queued_message_not_found: 404,
	message_started: 409
};

const MESSAGES: Record<ChatErrorCode, string> = {
	conversation_not_found: 'Conversation not found',
	conversation_exists: 'A conversation with this id already exists',
	message_id_conflict: 'This message id is already used elsewhere',
	run_active: 'The assistant is still answering in this conversation',
	conversation_too_long: 'This conversation is too long; start a new one',
	daily_limit_reached: `At most ${MAX_CHAT_MESSAGES_PER_DAY} messages per day`,
	chat_unavailable: 'The assistant is not available for this account right now',
	budget_exhausted: "The assistant's budget is used up for this month",
	invalid_image: 'An image is not one of your uploads',
	upload_quota_exceeded: 'Your photo storage is full',
	run_not_found: 'Run not found',
	run_not_active: 'The run has already finished',
	action_not_found: 'Action not found',
	action_not_pending: 'The action was already decided',
	action_expired: 'The action expired',
	images_unsupported:
		'The assistant model of this account cannot read photos; start a new chat without photos',
	queue_full: `At most ${MAX_QUEUED_MESSAGES_PER_CONVERSATION} messages can wait in a conversation`,
	queued_message_not_found: 'Queued message not found',
	message_started: 'The assistant already started on this message'
};

export class ChatRequestError extends ApiError {
	constructor(
		readonly code: ChatErrorCode,
		readonly retryAfterSeconds: number | null = null,
		readonly extra: Record<string, unknown> = {}
	) {
		super(STATUS[code], MESSAGES[code]);
		this.name = 'ChatRequestError';
	}
}

export function chatErrorResponse(error: ChatRequestError): Response {
	Sentry.addBreadcrumb({
		category: 'chat',
		level: 'info',
		message: 'Chat request rejected',
		data: { code: error.code }
	});
	const body = { error: error.message, code: error.code, ...error.extra };
	if (error.status === 429) {
		return rateLimitedResponse(new RateLimitError(error.retryAfterSeconds ?? 60), body);
	}
	return json(body, { status: error.status });
}

async function requireConversation(userId: string, conversationId: string) {
	const conversation = await getConversation(getDB(), userId, conversationId);
	if (!conversation) throw new ChatRequestError('conversation_not_found');
	return conversation;
}

export async function getConversationDetail(userId: string, conversationId: string) {
	await requireConversation(userId, conversationId);
	await reconcileConversation(conversationId);
	const capability = await getChatCapabilitySafe(userId);
	// One snapshot: lastSeq, the messages and the active run always agree, so a
	// detail never shows no active run beside a message still in progress.
	const { conversation, rows, pending, queued, activeRun, owner, liveParts } =
		await getDB().transaction(
			async (tx) => {
				const found = await getConversation(tx, userId, conversationId);
				if (!found) throw new ChatRequestError('conversation_not_found');
				const messages = await listMessages(tx, conversationId);
				const actions = await listPendingActions(tx, conversationId);
				const waiting = await listQueued(tx, conversationId);
				const run = await getActiveRun(tx, conversationId);
				const [user] = await tx
					.select({ locale: users.locale })
					.from(users)
					.where(eq(users.id, userId));
				let parts: ChatPart[] | null = null;
				if (run?.assistantMessageId) {
					const events = await tx
						.select()
						.from(chatEvents)
						.where(
							and(
								eq(chatEvents.conversationId, conversationId),
								eq(chatEvents.runId, run.id),
								lte(chatEvents.seq, found.nextSeq)
							)
						)
						.orderBy(asc(chatEvents.seq));
					parts = foldParts(events.map(toEventRecord));
				}
				return {
					conversation: found,
					rows: messages,
					pending: actions,
					queued: waiting,
					activeRun: run,
					owner: user,
					liveParts: parts
				};
			},
			{ isolationLevel: 'repeatable read', accessMode: 'read only' }
		);
	const lastSeq = conversation.nextSeq;
	const locale = toChatLocale(owner?.locale);
	return {
		conversation: serializeConversation(conversation),
		messages: rows.map((row) => {
			const view = serializeMessage(row);
			return liveParts && row.id === activeRun?.assistantMessageId
				? { ...view, parts: liveParts }
				: view;
		}),
		pendingActions: pending.map((row) => serializeAction(row, locale)),
		queuedMessages: queued.map(serializeQueued),
		activeRun: activeRun ? serializeRun(activeRun) : null,
		lastSeq,
		capability
	};
}

export async function deleteConversation(userId: string, conversationId: string): Promise<void> {
	await requireConversation(userId, conversationId);
	// Emptied first: the end of the run stopped below would start the next queued message.
	await getDB()
		.delete(chatQueuedMessages)
		.where(eq(chatQueuedMessages.conversationId, conversationId));
	const run = await getActiveRun(getDB(), conversationId);
	if (run && isChatRunActiveHere(run.id)) await stopChatRun(run.id, 'deleted');
	await deleteConversationRow(userId, conversationId);
}

const normalizeImage = (value: string) => value.replace(/^\/uploads\//, '');

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;

type ChatImage = { source: string; bytes: Uint8Array };

/** The user's uploads to attach: theirs, on disk, small enough to send. */
async function readImages(userId: string, images: string[]): Promise<ChatImage[]> {
	const filenames = [...new Set(images.map(normalizeImage))];
	const read: ChatImage[] = [];
	for (const source of filenames) {
		if (!UPLOAD_FILENAME_PATTERN.test(source) || !(await ownsUpload(userId, source))) {
			throw new ChatRequestError('invalid_image');
		}
		let bytes: Uint8Array;
		try {
			bytes = await readFile(join(UPLOAD_DIR, source));
		} catch (error) {
			Sentry.addBreadcrumb({
				category: 'chat',
				level: 'info',
				message: 'Chat image upload is not readable',
				data: { error: error instanceof Error ? error.message : String(error) }
			});
			throw new ChatRequestError('invalid_image');
		}
		if (bytes.byteLength > MAX_PHOTO_BYTES) throw new ChatRequestError('invalid_image');
		read.push({ source, bytes });
	}
	return read;
}

async function dailyWindow(userId: string) {
	const [row] = await getDB()
		.select({ count: count(), oldest: min(chatMessageLog.createdAt) })
		.from(chatMessageLog)
		.where(
			and(
				eq(chatMessageLog.userId, userId),
				gt(chatMessageLog.createdAt, new Date(Date.now() - CHAT_DAY_WINDOW_MS))
			)
		);
	return { count: Number(row?.count ?? 0), oldest: row?.oldest ?? null };
}

async function replay(row: ChatMessageRow) {
	const [run] = await getDB().select().from(chatRuns).where(eq(chatRuns.userMessageId, row.id));
	if (!run) throw new Error('A stored chat message has no run');
	return {
		message: serializeMessage(row),
		run: serializeRun(run),
		seq: row.createdSeq ?? 0,
		created: false
	};
}

async function existingMessage(userId: string, conversationId: string, id: string) {
	const [row] = await getDB().select().from(chatMessages).where(eq(chatMessages.id, id));
	if (!row) return null;
	if (row.userId !== userId || row.conversationId !== conversationId || row.role !== 'user') {
		throw new ChatRequestError('message_id_conflict');
	}
	return row;
}

/**
 * Stores the user's message and queues the run that answers it. The message id
 * is the idempotency key: sending it again returns the stored message and its
 * run and never starts a second one. Photos are copied into uploads of the
 * chat, so later edits elsewhere never change what the transcript replays. A
 * run waiting for a confirmation is cancelled by the new message (its pending
 * action is declined), but only once the message passed every check.
 */
export async function postMessage(
	userId: string,
	conversationId: string,
	input: ChatMessageCreate
) {
	await requireConversation(userId, conversationId);
	const known = await existingMessage(userId, conversationId, input.id);
	if (known) return replay(known);
	const outcome = await acceptMessage(userId, conversationId, input, false);
	if ('queued' in outcome) throw new Error('A message sent to run now was queued');
	return outcome;
}

async function queuedRow(userId: string, conversationId: string, id: string) {
	const [row] = await getDB()
		.select()
		.from(chatQueuedMessages)
		.where(eq(chatQueuedMessages.id, id));
	if (row && (row.userId !== userId || row.conversationId !== conversationId)) {
		throw new ChatRequestError('message_id_conflict');
	}
	return row ?? null;
}

/**
 * postMessage for a client that lets the user write on while the assistant
 * works: when a run is active, or messages already wait, the message joins
 * the queue and the server starts it in its turn, whether or not the client
 * is still there. Sending the id of a message that waits for the user (it has
 * a holdReason) lets it go on.
 */
export async function queueMessage(
	userId: string,
	conversationId: string,
	input: ChatMessageCreate
) {
	await requireConversation(userId, conversationId);
	const started = async () => {
		const known = await existingMessage(userId, conversationId, input.id);
		return known ? { ...(await replay(known)), queued: null } : null;
	};
	const already = await started();
	if (already) return already;

	const row = await queuedRow(userId, conversationId, input.id);
	if (row) {
		if (row.holdReason) await releaseQueued(row);
		await continueQueue(conversationId);
		const running = await started();
		if (running) return running;
		const waiting = await queuedRow(userId, conversationId, input.id);
		if (!waiting) throw new ChatRequestError('queued_message_not_found');
		return { queued: serializeQueued(waiting), message: null, run: null, seq: null };
	}

	const outcome = await acceptMessage(userId, conversationId, input, true);
	if (!('queued' in outcome)) return { ...outcome, queued: null };
	await continueQueue(conversationId);
	return { ...outcome, message: null, run: null };
}

async function releaseQueued(row: ChatQueuedMessage): Promise<void> {
	await getDB().transaction(async (tx) => {
		await tx
			.select({ id: chatConversations.id })
			.from(chatConversations)
			.where(eq(chatConversations.id, row.conversationId))
			.for('update');
		const [released] = await tx
			.update(chatQueuedMessages)
			.set({ holdReason: null })
			.where(eq(chatQueuedMessages.id, row.id))
			.returning();
		if (!released) return;
		await appendEvents(tx, row.conversationId, [
			{ type: 'message_queued', queued: serializeQueued(released) }
		]);
	});
	notifyConversation(row.conversationId);
}

export async function removeQueuedMessage(
	userId: string,
	conversationId: string,
	messageId: string
): Promise<void> {
	await requireConversation(userId, conversationId);
	const removed = await getDB().transaction(async (tx) => {
		await tx
			.select({ id: chatConversations.id })
			.from(chatConversations)
			.where(eq(chatConversations.id, conversationId))
			.for('update');
		const [row] = await tx
			.delete(chatQueuedMessages)
			.where(
				and(
					eq(chatQueuedMessages.id, messageId),
					eq(chatQueuedMessages.conversationId, conversationId)
				)
			)
			.returning();
		if (row) await appendEvents(tx, conversationId, [{ type: 'queue_removed', messageId }]);
		return row ?? null;
	});
	if (!removed) {
		const [message] = await getDB()
			.select({ id: chatMessages.id })
			.from(chatMessages)
			.where(and(eq(chatMessages.id, messageId), eq(chatMessages.conversationId, conversationId)));
		throw new ChatRequestError(message ? 'message_started' : 'queued_message_not_found');
	}
	notifyConversation(conversationId);
	await unlinkUploads(removed.imageUrls ?? [], userId);
}

async function acceptMessage(
	userId: string,
	conversationId: string,
	input: ChatMessageCreate,
	mayWait: boolean
) {
	const gate = await getChatGateState(userId);
	const capability = toChatCapability(gate);
	if (!gate.available) {
		throw new ChatRequestError(chatGateCode(gate), null, { capability });
	}
	// Every run replays the photos the conversation already holds, so a model that cannot read
	// them fails every run: refuse the message now instead.
	if (gate.model && !modelSupport(gate.model).images) {
		const photos =
			(input.imageFilenames?.length ?? 0) > 0 ||
			(await transcriptSize(getDB(), conversationId)).imageBytes > 0;
		if (photos) throw new ChatRequestError('images_unsupported');
	}
	const text = wellFormedText(input.text);
	const images = await readImages(userId, input.imageFilenames ?? []);
	const window = await dailyWindow(userId);
	const reserved = mayWait ? await queuedByUser(userId) : 0;
	if (window.count + reserved >= MAX_CHAT_MESSAGES_PER_DAY) {
		const retryAfter = window.oldest
			? Math.max(1, Math.ceil((window.oldest.getTime() + CHAT_DAY_WINDOW_MS - Date.now()) / 1000))
			: 60;
		throw new ChatRequestError('daily_limit_reached', retryAfter);
	}

	const [owner] = await getDB()
		.select({ locale: users.locale })
		.from(users)
		.where(eq(users.id, userId));
	const timeZone = await getUserTimeZone(userId);
	const approvals = await loadChatApprovals(userId);
	const context = {
		date: input.context?.date ?? null,
		timezone: input.context?.timezone ?? null,
		locale: input.context?.locale ?? owner?.locale ?? 'en',
		...(input.context?.writtenAt ? { writtenAt: input.context.writtenAt } : {})
	};

	const copyBytes = images.reduce((sum, image) => sum + image.bytes.byteLength, 0);
	if (copyBytes > 0 && (await usedUploadBytes(userId)) + copyBytes > uploadQuotaBytes()) {
		throw new ChatRequestError('upload_quota_exceeded');
	}
	const copies: string[] = [];
	const imageBytes = images.reduce((sum, image) => sum + base64Length(image.bytes.byteLength), 0);

	let outcome:
		| StoredTurn
		| { replayOf: ChatMessageRow }
		| { queued: ChatQueuedMessageView; seq: number | null };
	try {
		for (const image of images) copies.push(await writeUploadFile(image.bytes));
		const imageUrls = copies.map((filename) => `/uploads/${filename}`);
		outcome = await getDB().transaction(async (tx) => {
			const [locked] = await tx
				.select()
				.from(chatConversations)
				.where(and(eq(chatConversations.id, conversationId), eq(chatConversations.userId, userId)))
				.for('update');
			if (!locked) throw new ChatRequestError('conversation_not_found');
			const [again] = await tx.select().from(chatMessages).where(eq(chatMessages.id, input.id));
			if (again) {
				if (
					again.userId !== userId ||
					again.conversationId !== conversationId ||
					again.role !== 'user'
				) {
					throw new ChatRequestError('message_id_conflict');
				}
				return { replayOf: again };
			}
			if (mayWait) {
				const [waiting] = await tx
					.select()
					.from(chatQueuedMessages)
					.where(eq(chatQueuedMessages.id, input.id));
				if (waiting && (waiting.userId !== userId || waiting.conversationId !== conversationId)) {
					throw new ChatRequestError('message_id_conflict');
				}
				if (waiting) return { queued: serializeQueued(waiting), seq: null };
			}

			const active = await getActiveRun(tx, conversationId);
			const working = !!active && active.status !== 'awaiting_confirmation';
			const queue = mayWait ? await queueSize(tx, conversationId) : null;
			const waits = !!queue && (working || queue.waiting > 0);
			if (working && !waits) throw new ChatRequestError('run_active');
			if (queue && waits && queue.messages >= MAX_QUEUED_MESSAGES_PER_CONVERSATION) {
				throw new ChatRequestError('queue_full');
			}
			if (!(await hasRoom(tx, conversationId, copies.length, imageBytes, queue ?? undefined))) {
				throw new ChatRequestError('conversation_too_long');
			}
			if (active && !waits) {
				await finalizeRunInTx(
					tx,
					active,
					{
						status: 'cancelled',
						reason: 'superseded',
						actionStatus: 'cancelled',
						onlyIf: ['awaiting_confirmation']
					},
					capability
				);
			}

			if (copies.length > 0) {
				await tx.insert(uploads).values(
					images.map((image, index) => ({
						filename: copies[index]!,
						userId,
						sizeBytes: image.bytes.byteLength
					}))
				);
			}
			if (waits) {
				const [row] = await tx
					.insert(chatQueuedMessages)
					.values({
						id: input.id,
						conversationId,
						userId,
						text,
						imageUrls: imageUrls.length > 0 ? imageUrls : null,
						imageBytes,
						context
					})
					.returning();
				const queued = serializeQueued(row!);
				const [event] = await appendEvents(tx, conversationId, [
					{ type: 'message_queued', queued }
				]);
				return { queued, seq: event!.seq };
			}
			return storeTurn(tx, locked, {
				id: input.id,
				userId,
				text,
				imageUrls,
				imageBytes,
				context,
				timeZone,
				receivedAt: new Date(),
				approvals
			});
		});
	} catch (error) {
		await dropUploadFiles(copies);
		throw error;
	}

	if ('replayOf' in outcome) {
		await dropUploadFiles(copies);
		return replay(outcome.replayOf);
	}
	if ('queued' in outcome) {
		if (outcome.seq === null) await dropUploadFiles(copies);
		else notifyConversation(conversationId);
		return outcome;
	}
	notifyConversation(conversationId);
	enqueueChatRun(outcome.run.id, userId);
	return {
		message: outcome.message,
		run: serializeRun(outcome.run),
		seq: outcome.seq,
		created: true
	};
}

export async function decideAction(
	userId: string,
	actionId: string,
	decision: 'approve' | 'reject'
) {
	const db = getDB();
	const [found] = await db
		.select()
		.from(chatToolCalls)
		.where(and(eq(chatToolCalls.id, actionId), eq(chatToolCalls.userId, userId)));
	if (!found || found.actionStatus === null) throw new ChatRequestError('action_not_found');
	const [owner] = await db.select({ locale: users.locale }).from(users).where(eq(users.id, userId));
	const locale = toChatLocale(owner?.locale);

	const outcome = await db.transaction(async (tx) => {
		await tx
			.select({ id: chatConversations.id })
			.from(chatConversations)
			.where(eq(chatConversations.id, found.conversationId))
			.for('update');
		const [action] = await tx
			.select()
			.from(chatToolCalls)
			.where(eq(chatToolCalls.id, actionId))
			.for('update');
		if (!action) return { error: 'action_not_found' as ChatErrorCode };
		if (action.actionStatus !== 'pending') return { error: 'action_not_pending' as ChatErrorCode };
		if (action.expiresAt && action.expiresAt.getTime() <= Date.now()) {
			return { error: 'action_expired' as ChatErrorCode };
		}
		const [run] = await tx
			.update(chatRuns)
			.set({ status: 'queued', updatedAt: sql`now()` })
			.where(and(eq(chatRuns.id, action.runId), eq(chatRuns.status, 'awaiting_confirmation')))
			.returning();
		if (!run) return { error: 'action_not_pending' as ChatErrorCode };
		const status = decision === 'approve' ? 'approved' : 'rejected';
		const [decided] = await tx
			.update(chatToolCalls)
			.set({ actionStatus: status, decidedAt: sql`now()` })
			.where(eq(chatToolCalls.id, actionId))
			.returning();
		if (run.assistantMessageId && action.partIndex !== null) {
			await appendEvents(tx, action.conversationId, [
				{
					type: 'action_resolved',
					runId: run.id,
					messageId: run.assistantMessageId,
					partIndex: action.partIndex,
					actionId,
					status
				}
			]);
		}
		return { action: decided!, run };
	});

	if ('error' in outcome && outcome.error) {
		if (outcome.error === 'action_expired') {
			await finalizeRun(found.runId, {
				status: 'cancelled',
				reason: 'action_expired',
				actionStatus: 'expired',
				onlyIf: ['awaiting_confirmation']
			});
		}
		const [latest] = await db.select().from(chatToolCalls).where(eq(chatToolCalls.id, actionId));
		throw new ChatRequestError(outcome.error, null, {
			...(latest ? { action: serializeAction(latest, locale) } : {})
		});
	}
	if (!('run' in outcome)) throw new Error('Chat action was not decided');
	notifyConversation(found.conversationId);
	enqueueChatRun(outcome.run.id, userId);
	return { action: serializeAction(outcome.action, locale), run: serializeRun(outcome.run) };
}

export async function cancelRun(userId: string, runId: string) {
	const run = await getRunForUser(userId, runId);
	if (!run) throw new ChatRequestError('run_not_found');
	if (!(chatActiveRunStatusValues as readonly string[]).includes(run.status)) {
		throw new ChatRequestError('run_not_active', null, { run: serializeRun(run) });
	}
	await stopChatRun(runId, 'cancel');
	await finalizeRun(runId, { status: 'cancelled', reason: 'user_cancelled' });
	const latest = await getRunForUser(userId, runId);
	if (!latest) throw new ChatRequestError('run_not_found');
	return { run: serializeRun(latest) };
}
