import * as Sentry from '@sentry/sveltekit';
import {
	applyClientVersionHeaders,
	isUpdateRequired,
	reloadForUpdate
} from '$lib/utils/client-version';
import { watchRequest } from '$lib/stores/server-health';
import { ChatApiError } from './errors';
import type { ChatEventSource } from './follower';
import { readEventStream, type StreamItem } from './sse';
import type {
	ChatActionDecisionResult,
	ChatConversation,
	ChatConversationDetail,
	ChatConversationList,
	ChatErrorBody,
	ChatEventsPage,
	ChatMessageAccepted,
	ChatMessageContext,
	ChatMessageQueued,
	ChatRun
} from './types';

export const STREAM_IDLE_MS = 45_000;

const parseRetryAfter = (value: string | null): number | null => {
	if (value === null || !/^\d+$/.test(value.trim())) return null;
	return Number(value.trim());
};

const errorBodyOf = async (response: Response): Promise<ChatErrorBody | null> => {
	const text = await response.text();
	if (!text) return null;
	try {
		const parsed: unknown = JSON.parse(text);
		return parsed && typeof parsed === 'object' ? (parsed as ChatErrorBody) : null;
	} catch (error) {
		Sentry.addBreadcrumb({
			category: 'chat',
			level: 'info',
			message: 'Chat error response was not JSON',
			data: {
				status: response.status,
				reason: error instanceof Error ? error.message : String(error)
			}
		});
		return null;
	}
};

/**
 * One chat request, never part of the sync queue: what cannot go out waits in the outbox
 * (`$lib/outbox`). As docs/ai-chat.md §2 asks there is no Idempotency-Key, the message id is it.
 */
async function chatFetch(
	path: string,
	init: { method?: string; body?: unknown; accept?: string; signal?: AbortSignal } = {}
): Promise<Response> {
	const headers = applyClientVersionHeaders(
		new Headers({ Accept: init.accept ?? 'application/json' })
	);
	if (init.body !== undefined) headers.set('Content-Type', 'application/json');
	const response = await watchRequest(
		(signal) =>
			fetch(path, {
				method: init.method ?? 'GET',
				headers,
				body: init.body === undefined ? undefined : JSON.stringify(init.body),
				signal
			}),
		{ signal: init.signal }
	);
	if (isUpdateRequired(response)) await reloadForUpdate();
	if (!response.ok) {
		throw new ChatApiError(
			response.status,
			await errorBodyOf(response),
			parseRetryAfter(response.headers.get('Retry-After'))
		);
	}
	return response;
}

async function chatJson<T>(
	path: string,
	init: { method?: string; body?: unknown; signal?: AbortSignal } = {}
): Promise<T> {
	const response = await chatFetch(path, init);
	return (await response.json()) as T;
}

const conversationPath = (id: string) => `/api/chat/conversations/${encodeURIComponent(id)}`;

type OutgoingMessage = {
	id: string;
	text: string;
	imageFilenames?: string[];
	context?: ChatMessageContext;
};

export const chatApi = {
	listConversations: (limit: number, offset = 0, signal?: AbortSignal) =>
		chatJson<ChatConversationList>(`/api/chat/conversations?limit=${limit}&offset=${offset}`, {
			signal
		}),

	createConversation: (id: string, title?: string | null) =>
		chatJson<{ conversation: ChatConversation }>('/api/chat/conversations', {
			method: 'POST',
			body: title === undefined ? { id } : { id, title }
		}),

	getConversation: (id: string, signal?: AbortSignal) =>
		chatJson<ChatConversationDetail>(conversationPath(id), { signal }),

	renameConversation: (id: string, title: string | null) =>
		chatJson<{ conversation: ChatConversation }>(conversationPath(id), {
			method: 'PATCH',
			body: { title }
		}),

	deleteConversation: async (id: string): Promise<void> => {
		await chatFetch(conversationPath(id), { method: 'DELETE' });
	},

	sendMessage: (conversationId: string, message: OutgoingMessage) =>
		chatJson<ChatMessageAccepted>(`${conversationPath(conversationId)}/messages`, {
			method: 'POST',
			body: message
		}),

	queueMessage: (conversationId: string, message: OutgoingMessage) =>
		chatJson<ChatMessageQueued>(`${conversationPath(conversationId)}/queue`, {
			method: 'POST',
			body: message
		}),

	removeQueuedMessage: async (conversationId: string, messageId: string): Promise<void> => {
		await chatFetch(`${conversationPath(conversationId)}/queue/${encodeURIComponent(messageId)}`, {
			method: 'DELETE'
		});
	},

	cancelRun: (runId: string) =>
		chatJson<{ run: ChatRun }>(`/api/chat/runs/${encodeURIComponent(runId)}/cancel`, {
			method: 'POST'
		}),

	decideAction: (actionId: string, decision: 'approve' | 'reject') =>
		chatJson<ChatActionDecisionResult>(`/api/chat/actions/${encodeURIComponent(actionId)}`, {
			method: 'POST',
			body: { decision }
		})
};

async function* streamEvents(
	conversationId: string,
	after: number,
	signal: AbortSignal
): AsyncGenerator<StreamItem> {
	const response = await chatFetch(`${conversationPath(conversationId)}/events?after=${after}`, {
		accept: 'text/event-stream',
		signal
	});
	const type = response.headers.get('Content-Type') ?? '';
	if (!type.includes('text/event-stream') || !response.body) {
		throw new Error(`Chat stream answered with ${type || 'no content type'}`);
	}
	yield { kind: 'opened' };
	yield* readEventStream(response.body, { idleMs: STREAM_IDLE_MS, signal });
}

export const chatEventSource: ChatEventSource = {
	stream: streamEvents,
	poll: (conversationId, after, signal) =>
		chatJson<ChatEventsPage>(
			`${conversationPath(conversationId)}/events?after=${after}&limit=500`,
			{ signal }
		)
};
