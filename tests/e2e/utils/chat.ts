import type { Page, Route } from '@playwright/test';
import type { components } from '../../../src/lib/api/generated/schema';

type Schemas = components['schemas'];
type Conversation = Schemas['ChatConversationListItem'];
type Message = Schemas['ChatMessage'];
type Part = Schemas['ChatMessagePart'];

const NOW = '2026-03-15T10:00:00.000Z';

const messageOf = (
	conversationId: string,
	runId: string,
	id: string,
	role: 'user' | 'assistant',
	content: string | Part[]
): Message => ({
	id,
	conversationId,
	role,
	status: 'completed',
	reason: null,
	runId,
	parts: typeof content === 'string' ? [{ type: 'text', text: content }] : content,
	createdAt: NOW,
	updatedAt: NOW
});

export const conversation = (title: string | null, lastMessageAt = NOW): Conversation => ({
	id: crypto.randomUUID(),
	title,
	createdAt: lastMessageAt,
	updatedAt: lastMessageAt,
	lastMessageAt,
	lastSeq: 0,
	activeRun: null
});

/**
 * Stands in for the chat API, which needs a model provider: a sent message is answered with
 * `answer` in one go. `threads` holds the messages of conversations that already exist.
 */
export async function stubChat(
	page: Page,
	options: {
		answer?: string;
		conversations?: Conversation[];
		exchanges?: [string, string | Part[]][];
	} = {}
) {
	const answer = options.answer ?? 'Logged.';
	const conversations = [...(options.conversations ?? [])];
	const threads = new Map<string, Message[]>();
	const streams = new Map<string, string>();
	const created: string[] = [];
	const sent: string[] = [];

	for (const item of conversations) {
		threads.set(
			item.id,
			(options.exchanges ?? []).flatMap(([question, reply]) => {
				const runId = crypto.randomUUID();
				return [
					messageOf(item.id, runId, crypto.randomUUID(), 'user', question),
					messageOf(item.id, runId, crypto.randomUUID(), 'assistant', reply)
				];
			})
		);
	}

	const capability = { available: true, remainingBudgetUsd: 5, provider: 'anthropic' };
	const detail = (item: Conversation) => ({
		conversation: item,
		messages: threads.get(item.id) ?? [],
		pendingActions: [],
		activeRun: null,
		lastSeq: item.lastSeq,
		capability
	});

	const accept = async (route: Route, item: Conversation) => {
		const body = route.request().postDataJSON() as { id: string; text: string };
		const runId = crypto.randomUUID();
		const answerId = crypto.randomUUID();
		const question = messageOf(item.id, runId, body.id, 'user', body.text);
		const reply = messageOf(item.id, runId, answerId, 'assistant', answer);
		const run = {
			id: runId,
			conversationId: item.id,
			userMessageId: body.id,
			assistantMessageId: answerId,
			status: 'queued',
			reason: null,
			changed: [],
			changes: [],
			createdAt: NOW,
			startedAt: null,
			finishedAt: null
		};
		const seq = item.lastSeq + 1;
		const finished = { ...run, status: 'completed', startedAt: NOW, finishedAt: NOW };
		const events = [
			{ seq, type: 'message_created', createdAt: NOW, runId, message: question },
			{ seq: seq + 1, type: 'message_completed', createdAt: NOW, runId, message: reply },
			{ seq: seq + 2, type: 'run_finished', createdAt: NOW, runId, run: finished, capability }
		];
		streams.set(
			item.id,
			events
				.map(
					(event) => `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
				)
				.join('')
		);
		threads.set(item.id, [...(threads.get(item.id) ?? []), question, reply]);
		item.lastSeq = seq + 2;
		item.title ??= body.text;
		sent.push(body.text);
		await route.fulfill({ status: 202, json: { message: question, run, seq } });
	};

	await page.route(
		(url) => url.pathname === '/api/preferences',
		async (route) => {
			if (route.request().method() !== 'GET') return route.continue();
			const response = await route.fetch();
			const body = (await response.json()) as { claude?: object };
			await route.fulfill({
				response,
				json: { ...body, claude: { ...body.claude, chat: capability } }
			});
		}
	);
	await page.route(
		(url) => url.pathname.startsWith('/api/chat/'),
		async (route) => {
			const request = route.request();
			const [, , , , id, resource] = new URL(request.url()).pathname.split('/');
			if (!id && request.method() === 'POST') {
				const { id: newId } = request.postDataJSON() as { id: string };
				const item = { ...conversation(null), id: newId };
				conversations.unshift(item);
				created.push(newId);
				return route.fulfill({ status: 201, json: { conversation: item } });
			}
			if (!id) {
				return route.fulfill({ json: { conversations, total: conversations.length } });
			}
			const item = conversations.find((candidate) => candidate.id === id);
			if (!item) return route.fulfill({ status: 404, json: { error: 'Not found' } });
			if (resource === 'messages') return accept(route, item);
			if (resource === 'events') {
				return route.fulfill({
					headers: { 'content-type': 'text/event-stream' },
					body: streams.get(id) ?? ''
				});
			}
			return route.fulfill({ json: detail(item) });
		}
	);

	return { created, sent };
}
