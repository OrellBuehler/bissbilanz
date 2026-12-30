import type { Page, Route } from '@playwright/test';
import type { components } from '../../../src/lib/api/generated/schema';

type Schemas = components['schemas'];
type Conversation = Schemas['ChatConversationListItem'];
type Message = Schemas['ChatMessage'];
type Part = Schemas['ChatMessagePart'];
type Queued = Schemas['ChatQueuedMessage'];
type Run = Schemas['ChatRun'];

const NOW = '2026-03-15T10:00:00.000Z';

const messageOf = (
	conversationId: string,
	runId: string,
	id: string,
	role: 'user' | 'assistant',
	content: string | Part[],
	status = 'completed'
): Message => ({
	id,
	conversationId,
	role,
	status,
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

const runOf = (
	conversationId: string,
	id: string,
	userMessageId: string,
	assistantMessageId: string,
	status: string
): Run => ({
	id,
	conversationId,
	userMessageId,
	assistantMessageId,
	status,
	reason: null,
	changed: [],
	changes: [],
	createdAt: NOW,
	startedAt: status === 'queued' ? null : NOW,
	finishedAt: status === 'completed' || status === 'cancelled' ? NOW : null
});

const eventStream = (events: { seq: number; type: string }[]) =>
	events
		.map((event) => `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
		.join('');

export const stubCapability = (page: Page, capability: Schemas['ChatCapability']) =>
	page.route(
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
		const run = runOf(item.id, runId, body.id, answerId, 'queued');
		const seq = item.lastSeq + 1;
		const finished = runOf(item.id, runId, body.id, answerId, 'completed');
		const events = [
			{ seq, type: 'message_created', createdAt: NOW, runId, message: question },
			{ seq: seq + 1, type: 'message_completed', createdAt: NOW, runId, message: reply },
			{ seq: seq + 2, type: 'run_finished', createdAt: NOW, runId, run: finished, capability }
		];
		streams.set(item.id, eventStream(events));
		threads.set(item.id, [...(threads.get(item.id) ?? []), question, reply]);
		item.lastSeq = seq + 2;
		item.title ??= body.text;
		sent.push(body.text);
		await route.fulfill({ status: 202, json: { message: question, run, seq } });
	};

	await stubCapability(page, capability);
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

/**
 * Stands in for a chat whose assistant is busy with `question` until it is stopped, on a server
 * that lets messages wait. A message sent when nothing runs is answered with `answer`.
 */
export async function stubBusyChat(page: Page, question: string, answer: string) {
	const item = { ...conversation(question), lastSeq: 1 };
	const questionId = crypto.randomUUID();
	const answerId = crypto.randomUUID();
	const runId = crypto.randomUUID();
	const capability = {
		available: true,
		remainingBudgetUsd: 5,
		provider: 'anthropic',
		queue: true
	};
	const messages = [messageOf(item.id, runId, questionId, 'user', question)];
	let activeRun: Run | null = runOf(item.id, runId, questionId, answerId, 'running');
	let queued: Queued[] = [];
	const events: { seq: number; type: string }[] = [];
	let wake: (() => void)[] = [];
	const bodies: { id: string; text: string; imageFilenames?: string[] }[] = [];

	const emit = (type: string, extra: object) => {
		events.push({ seq: ++item.lastSeq, type, ...{ createdAt: NOW }, ...extra });
		for (const resume of wake) resume();
		wake = [];
		return item.lastSeq;
	};

	const start = (body: { id: string; text: string }) => {
		const nextRunId = crypto.randomUUID();
		const replyId = crypto.randomUUID();
		const message = messageOf(item.id, nextRunId, body.id, 'user', body.text);
		const reply = messageOf(item.id, nextRunId, replyId, 'assistant', answer);
		const run = runOf(item.id, nextRunId, body.id, replyId, 'queued');
		queued = queued.filter((waiting) => waiting.id !== body.id);
		messages.push(message, reply);
		const seq = emit('message_created', { runId: nextRunId, message, run });
		emit('message_completed', { runId: nextRunId, message: reply });
		emit('run_finished', {
			runId: nextRunId,
			run: runOf(item.id, nextRunId, body.id, replyId, 'completed'),
			capability
		});
		return { queued: null, message, run, seq };
	};

	const wait = (body: { id: string; text: string }) => {
		const waiting: Queued = {
			id: body.id,
			conversationId: item.id,
			text: body.text,
			imageUrls: [],
			holdReason: null,
			createdAt: NOW
		};
		queued.push(waiting);
		return {
			queued: waiting,
			message: null,
			run: null,
			seq: emit('message_queued', { queued: waiting })
		};
	};

	const stop = () => {
		queued = queued.map((waiting) => ({ ...waiting, holdReason: 'stopped' }));
		for (const waiting of queued) emit('message_queued', { queued: waiting });
		const run = runOf(item.id, runId, questionId, answerId, 'cancelled');
		activeRun = null;
		emit('run_finished', { runId, run, capability });
		return { run };
	};

	await stubCapability(page, capability);
	await page.route(
		(url) => url.pathname.startsWith('/api/chat/'),
		async (route) => {
			const request = route.request();
			const url = new URL(request.url());
			const [, , , collection, id, resource, messageId] = url.pathname.split('/');
			if (collection === 'runs') return route.fulfill({ json: stop() });
			if (!id) return route.fulfill({ json: { conversations: [item], total: 1 } });
			if (resource === 'queue' && request.method() === 'DELETE') {
				queued = queued.filter((waiting) => waiting.id !== messageId);
				emit('queue_removed', { messageId });
				return route.fulfill({ status: 204 });
			}
			if (resource === 'queue') {
				const body = request.postDataJSON() as (typeof bodies)[number];
				bodies.push(body);
				return route.fulfill({ status: 202, json: activeRun ? wait(body) : start(body) });
			}
			if (resource === 'events') {
				const after = Number(url.searchParams.get('after') ?? 0);
				const missed = () => events.filter((event) => event.seq > after);
				if (missed().length === 0) await new Promise<void>((resolve) => wake.push(resolve));
				return route.fulfill({
					headers: { 'content-type': 'text/event-stream' },
					body: `retry: 100\n\n${eventStream(missed())}`
				});
			}
			return route.fulfill({
				json: {
					conversation: item,
					messages,
					pendingActions: [],
					activeRun,
					queuedMessages: queued,
					lastSeq: item.lastSeq,
					capability
				}
			});
		}
	);

	return { id: item.id, bodies };
}
