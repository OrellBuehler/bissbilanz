import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { chatApi, chatEventSource } from '$lib/chat/api';
import { refreshChatChanges } from '$lib/chat/data-refresh';
import { ChatApiError, ChatStreamIdleError, isPermanentFailure } from '$lib/chat/errors';
import {
	acceptQueued,
	applyEvent,
	emptyThread,
	isFollowed,
	polledThread,
	reseedThread,
	seedThread,
	skipEvent,
	withAction,
	withoutQueued,
	withRun,
	type ChatThread
} from '$lib/chat/folder';
import {
	ChatEventFollower,
	sleep,
	type ChatConnection,
	type ChatFeedItem
} from '$lib/chat/follower';
import {
	noticeForCapability,
	noticeForFailure,
	notice as makeNotice,
	type ChatNotice
} from '$lib/chat/notices';
import {
	acceptPhotoFiles,
	conversationPhotoCount,
	photoCapacity,
	readPreview,
	type ComposerPhoto
} from '$lib/chat/photos';
import {
	emptyPlan,
	finishedToolPlan,
	isEmptyPlan,
	mergePlans,
	planOf,
	planOfRun,
	type ChatRefreshPlan
} from '$lib/chat/refresh-plan';
import { offersRetry, retryPrompt } from '$lib/chat/retry';
import {
	ChatEventType,
	ChatLimits,
	ChatStatus,
	isActiveRun,
	isUserMessage,
	isWorkingRun,
	type ChatCapability,
	type ChatConversation,
	type ChatConversationDetail,
	type ChatConversationListItem,
	type ChatEvent,
	type ChatMessageContext,
	type ChatMessageQueued
} from '$lib/chat/types';
import { syncQueue } from '$lib/stores/sync';
import { aiTaskService } from './ai-task-service.svelte';
import { preferencesService } from './preferences-service.svelte';

export const LIST_PAGE_SIZE = 50;
const LIST_MAX_LIMIT = 200;
const LIST_WATCH_MS = 5_000;
const TOOL_REFRESH_MS = 800;
const FINISH_REFRESH_MS = 100;
const WATCH_INTERVAL_MS = 5_000;
const WATCH_MAX_MS = 20 * 60_000;
const FLUSH_TIMEOUT_MS = 5_000;
const MAX_GAP_RELOADS = 3;

export type ChatLoadState = 'idle' | 'loading' | 'ready' | 'missing' | 'failed';
export type ChatListState = 'idle' | 'loading' | 'ready' | 'failed';

/** A message of this device that the server has not accepted yet (or refused). */
export type PendingMessage = {
	/** The message id: reused for every retry, so a retry never stores the message twice. */
	id: string;
	conversationId: string;
	text: string;
	files: File[];
	previews: string[];
	/** Photos once uploaded, so a retry does not upload them again. */
	imageFilenames: string[] | null;
	context: ChatMessageContext;
	state: 'sending' | 'failed';
	notice: ChatNotice | null;
};

type Draft = { text: string; photos: ComposerPhoto[] };

/** One chat session: every instance keeps its own state, the app uses the one below. */
export function createChatService() {
	let listItems = $state.raw<ChatConversationListItem[]>([]);
	let listTotal = $state(0);
	let listStatus = $state<ChatListState>('idle');
	let listNotice = $state.raw<ChatNotice | null>(null);
	let listLoadingMore = $state(false);
	let listTimer: ReturnType<typeof setInterval> | null = null;

	let currentId = $state<string | null>(null);
	let conversation = $state.raw<ChatConversation | null>(null);
	let thread = $state.raw<ChatThread | null>(null);
	let status = $state<ChatLoadState>('idle');
	let loadNotice = $state.raw<ChatNotice | null>(null);
	let capability = $state.raw<ChatCapability | null>(null);
	let connection = $state<ChatConnection>('live');
	let pending = $state.raw<PendingMessage[]>([]);
	let actionNotice = $state.raw<ChatNotice | null>(null);
	let cancellingRunId = $state<string | null>(null);
	let deciding = $state.raw<ReadonlySet<string>>(new SvelteSet());
	let resending = $state.raw<ReadonlySet<string>>(new SvelteSet());
	let draft = $state<Draft>({ text: '', photos: [] });
	let exists = $state(true);

	let viewedDate: string | null = null;
	let epoch = 0;
	let followAbort: AbortController | null = null;
	let gapReloads = 0;
	const follower = new ChatEventFollower(chatEventSource);
	const drafts = new SvelteMap<string, string>();
	const watching = new SvelteMap<string, AbortController>();

	let refreshPlan: ChatRefreshPlan = emptyPlan;
	let refreshTimer: ReturnType<typeof setTimeout> | null = null;
	let refreshDueAt = 0;
	let refreshChain: Promise<void> = Promise.resolve();

	const isOffline = () => browser && !navigator.onLine;

	/**
	 * Expected failures (a 4xx answer, no network, a stalled stream) leave a breadcrumb; anything
	 * else, and a server error, is an exception.
	 */
	function report(error: unknown, context: string) {
		const expected =
			(error instanceof ChatApiError && error.status < 500) ||
			error instanceof TypeError ||
			error instanceof ChatStreamIdleError ||
			isOffline();
		if (expected) {
			Sentry.addBreadcrumb({
				category: 'chat',
				level: 'info',
				message: `Chat ${context} failed`,
				data: { reason: error instanceof Error ? error.message : String(error) }
			});
			return;
		}
		Sentry.captureException(error, { extra: { context: `chat-service.${context}` } });
	}

	function scheduleRefresh(plan: ChatRefreshPlan, delay: number) {
		if (isEmptyPlan(plan)) return;
		refreshPlan = mergePlans(refreshPlan, plan);
		const due = Date.now() + delay;
		if (refreshTimer !== null) {
			if (due >= refreshDueAt) return;
			clearTimeout(refreshTimer);
		}
		refreshDueAt = due;
		refreshTimer = setTimeout(flushRefresh, delay);
	}

	function flushRefresh() {
		refreshTimer = null;
		const plan = refreshPlan;
		refreshPlan = emptyPlan;
		if (isEmptyPlan(plan)) return;
		const dates = viewedDate ? [viewedDate] : [];
		refreshChain = refreshChain
			.then(() => refreshChatChanges(plan, dates))
			.catch((error: unknown) => report(error, 'refresh'));
	}

	async function loadCapability(): Promise<void> {
		try {
			const { data } = await preferencesService.fetchRemote();
			const chat = data?.claude?.chat;
			if (chat) capability = chat;
		} catch (error) {
			report(error, 'capability');
		}
	}

	// The conversation list

	async function fetchList(limit: number): Promise<void> {
		const page = await chatApi.listConversations(limit);
		listItems = page.conversations;
		listTotal = page.total;
	}

	function syncOpenConversation() {
		const open = listItems.find((item) => item.id === currentId);
		if (open && conversation) {
			conversation = { ...conversation, title: open.title, updatedAt: open.updatedAt };
		}
	}

	async function loadList(): Promise<void> {
		if (listStatus === 'loading') return;
		if (listStatus === 'ready') return refreshList();
		listStatus = 'loading';
		listNotice = null;
		void loadCapability();
		try {
			await fetchList(LIST_PAGE_SIZE);
			listStatus = 'ready';
		} catch (error) {
			listStatus = 'failed';
			listNotice = noticeForFailure(error);
			report(error, 'list');
		}
	}

	async function refreshList(): Promise<void> {
		if (listStatus === 'idle') return;
		const limit = Math.min(LIST_MAX_LIMIT, Math.max(LIST_PAGE_SIZE, listItems.length));
		try {
			await fetchList(limit);
			listStatus = 'ready';
			listNotice = null;
			syncOpenConversation();
		} catch (error) {
			report(error, 'list refresh');
			if (listItems.length === 0) {
				listStatus = 'failed';
				listNotice = noticeForFailure(error);
			}
		}
	}

	async function loadMore(): Promise<void> {
		if (listLoadingMore || listItems.length >= listTotal) return;
		listLoadingMore = true;
		try {
			const page = await chatApi.listConversations(LIST_PAGE_SIZE, listItems.length);
			const known = new SvelteSet(listItems.map((item) => item.id));
			listItems = [...listItems, ...page.conversations.filter((item) => !known.has(item.id))];
			listTotal = page.total;
		} catch (error) {
			listNotice = noticeForFailure(error);
			report(error, 'list more');
		} finally {
			listLoadingMore = false;
		}
	}

	/** Polls the list while a listed conversation has a run going; returns what stops it. */
	function startListWatch(): () => void {
		stopListWatch();
		listTimer = setInterval(() => {
			const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
			if (hidden || !listItems.some((item) => isActiveRun(item.activeRun?.status))) return;
			void refreshList();
		}, LIST_WATCH_MS);
		return stopListWatch;
	}

	function stopListWatch() {
		if (listTimer !== null) clearInterval(listTimer);
		listTimer = null;
	}

	async function rename(id: string, title: string): Promise<void> {
		const trimmed = title.trim().slice(0, ChatLimits.maxTitleLength);
		try {
			const { conversation: updated } = await chatApi.renameConversation(
				id,
				trimmed === '' ? null : trimmed
			);
			listItems = listItems.map((item) =>
				item.id === id ? { ...item, title: updated.title, updatedAt: updated.updatedAt } : item
			);
			if (currentId === id) conversation = updated;
		} catch (error) {
			report(error, 'rename');
			throw error;
		}
	}

	async function remove(id: string): Promise<void> {
		try {
			await chatApi.deleteConversation(id);
		} catch (error) {
			if (!(error instanceof ChatApiError && error.status === 404)) {
				report(error, 'delete');
				throw error;
			}
		}
		if (currentId === id) closeConversation();
		watching.get(id)?.abort();
		drafts.delete(id);
		pending = pending.filter((message) => message.conversationId !== id);
		const before = listItems.length;
		listItems = listItems.filter((item) => item.id !== id);
		listTotal = Math.max(0, listTotal - (before - listItems.length));
	}

	// One conversation

	function stopFollowing() {
		followAbort?.abort();
		followAbort = null;
	}

	function closeConversation() {
		if (currentId === null) return;
		const id = currentId;
		const left = thread;
		stopFollowing();
		if (draft.text.trim()) drafts.set(id, draft.text);
		else drafts.delete(id);
		draft = { text: '', photos: [] };
		currentId = null;
		thread = null;
		conversation = null;
		status = 'idle';
		loadNotice = null;
		actionNotice = null;
		cancellingRunId = null;
		deciding = new SvelteSet();
		resending = new SvelteSet();
		connection = 'live';
		gapReloads = 0;
		exists = true;
		epoch++;
		if (left && isFollowed(left)) void watchRuns(id, left.activeRun?.id ?? left.queued[0].id);
	}

	async function open(id: string, options: { isNew?: boolean } = {}): Promise<void> {
		if (currentId === id) {
			if (status === 'failed') await load(id, false);
			return;
		}
		closeConversation();
		currentId = id;
		epoch++;
		exists = !options.isNew;
		draft = { text: drafts.get(id) ?? '', photos: [] };
		if (capability === null) void loadCapability();
		if (options.isNew) {
			thread = emptyThread(id);
			status = 'ready';
			return;
		}
		status = 'loading';
		await load(id, false);
	}

	async function load(id: string, quiet: boolean): Promise<void> {
		const started = epoch;
		if (!quiet) {
			status = 'loading';
			loadNotice = null;
		}
		try {
			const detail = await chatApi.getConversation(id);
			if (epoch !== started || currentId !== id) return;
			applyDetail(detail, quiet);
		} catch (error) {
			if (epoch !== started || currentId !== id) return;
			report(error, 'load');
			if (error instanceof ChatApiError && error.status === 404) {
				status = 'missing';
				stopFollowing();
				return;
			}
			if (error instanceof ChatApiError && error.body?.capability)
				capability = error.body.capability;
			if (!quiet || thread === null) {
				status = 'failed';
				loadNotice = noticeForFailure(error);
			}
		}
	}

	function applyDetail(detail: ChatConversationDetail, quiet: boolean) {
		const previous = thread;
		const next = reseedThread(previous, detail);
		thread = next;
		conversation = detail.conversation;
		capability = detail.capability;
		status = 'ready';
		loadNotice = null;
		if (quiet && previous) {
			scheduleRefresh(finishedToolPlan(previous.messages, next.messages), FINISH_REFRESH_MS);
		}
		if (isFollowed(next)) {
			follow();
		} else {
			stopFollowing();
			connection = 'live';
		}
		if (cancellingRunId !== next.activeRun?.id) cancellingRunId = null;
	}

	function reload(): Promise<void> {
		return currentId ? load(currentId, true) : Promise.resolve();
	}

	function follow() {
		if (currentId === null || followAbort !== null) return;
		const id = currentId;
		const abort = new AbortController();
		followAbort = abort;
		void runFollow(id, abort);
	}

	async function runFollow(id: string, abort: AbortController): Promise<void> {
		try {
			const items = follower.follow(
				id,
				() => thread?.lastSeq ?? 0,
				abort.signal,
				() => queuedHere().some((message) => message.holdReason === null)
			);
			for await (const item of items) {
				if (abort.signal.aborted || currentId !== id) break;
				handleFeed(item);
				if (thread && !isFollowed(thread)) break;
			}
		} catch (error) {
			if (!abort.signal.aborted && currentId === id) followFailed(error);
		} finally {
			abort.abort();
			if (followAbort === abort) followAbort = null;
		}
	}

	function followFailed(error: unknown) {
		report(error, 'follow');
		if (error instanceof ChatApiError && error.body?.capability) capability = error.body.capability;
		actionNotice = noticeForFailure(error);
		if (error instanceof ChatApiError && error.status === 404) status = 'missing';
	}

	function handleFeed(item: ChatFeedItem) {
		switch (item.kind) {
			case 'connection':
				connection = item.state;
				break;
			case 'event':
				applyIncoming(item.event);
				break;
			case 'malformed':
				report(item.cause, 'event decode');
				if (thread) thread = skipEvent(thread, item.seq);
				void reload();
				break;
			case 'polled':
				handlePolled(item.activeRun);
				break;
		}
	}

	function handlePolled(activeRun: ChatThread['activeRun']) {
		if (!thread) return;
		if (activeRun) {
			gapReloads = 0;
			thread = polledThread(thread, activeRun);
			return;
		}
		if (!thread.activeRun) return;
		if (gapReloads < MAX_GAP_RELOADS) {
			gapReloads++;
			void reload();
		} else {
			thread = { ...thread, activeRun: null };
		}
	}

	function applyIncoming(event: ChatEvent) {
		const previous = thread;
		if (!previous) return;
		const next = applyEvent(previous, event);
		if (next === previous) return;
		thread = next;
		if (event.type === ChatEventType.toolFinished) {
			scheduleRefresh(planOf(event.changed, event.changes), TOOL_REFRESH_MS);
		} else if (event.type === ChatEventType.runFinished) {
			runFinished(event, next);
		}
	}

	function runFinished(event: ChatEvent, next: ChatThread) {
		if (event.capability) capability = event.capability;
		const runId = event.runId ?? event.run?.id;
		const plan = mergePlans(
			planOf(event.changed ?? event.run?.changed, event.changes ?? event.run?.changes),
			runId ? planOfRun(next.messages, runId) : emptyPlan
		);
		scheduleRefresh(plan, FINISH_REFRESH_MS);
		cancellingRunId = null;
		void refreshList();
	}

	/**
	 * Keeps an eye on the runs of a conversation that was left, so that what they change still
	 * reaches the cached data of the other pages: the conversation is read every few seconds until
	 * nothing runs or waits in it any more (at most 20 minutes), and what a run changed is
	 * refreshed when it ends. `since` is the run, or the waiting message, to start from.
	 */
	async function watchRuns(id: string, since: string): Promise<void> {
		if (watching.has(id)) return;
		const abort = new AbortController();
		watching.set(id, abort);
		const deadline = Date.now() + WATCH_MAX_MS;
		const refreshed = new SvelteSet<string>();
		try {
			while (!abort.signal.aborted && Date.now() < deadline) {
				await sleep(WATCH_INTERVAL_MS, abort.signal);
				if (abort.signal.aborted || currentId === id) return;
				let detail: ChatConversationDetail;
				try {
					detail = await chatApi.getConversation(id, abort.signal);
				} catch (error) {
					if (abort.signal.aborted) return;
					report(error, 'watch');
					if (isPermanentFailure(error)) return;
					continue;
				}
				capability = detail.capability;
				const running = seedThread(detail);
				const start = detail.messages.findIndex(
					(message) => message.runId === since || message.id === since
				);
				const ended = new SvelteSet(
					(start === -1 ? [] : detail.messages.slice(start)).flatMap((message) =>
						message.runId && message.runId !== running.activeRun?.id ? [message.runId] : []
					)
				);
				for (const runId of ended) {
					if (refreshed.has(runId)) continue;
					refreshed.add(runId);
					scheduleRefresh(planOfRun(detail.messages, runId), FINISH_REFRESH_MS);
				}
				if (isFollowed(running)) continue;
				void refreshList();
				return;
			}
		} finally {
			watching.delete(id);
		}
	}

	// Sending

	const queuedHere = () => thread?.queued ?? [];

	const userMessageCount = () =>
		(thread?.messages.filter(isUserMessage).length ?? 0) + queuedHere().length;

	const canQueue = () => capability?.queue === true;

	const pendingHere = () => pending.filter((message) => message.conversationId === currentId);

	function blockedNotice(): ChatNotice | null {
		const failed = pendingHere().find((message) => message.state === 'failed');
		if (failed?.notice) return failed.notice;
		const gate = noticeForCapability(capability);
		if (gate) return gate;
		if (userMessageCount() >= ChatLimits.maxUserMessagesPerConversation) {
			return makeNotice('conversation_too_long');
		}
		if (queuedHere().length >= ChatLimits.maxQueuedMessages) return makeNotice('queue_full');
		return actionNotice;
	}

	function canSendNow(): boolean {
		return (
			status === 'ready' &&
			thread !== null &&
			noticeForCapability(capability) === null &&
			userMessageCount() < ChatLimits.maxUserMessagesPerConversation &&
			(canQueue() || !isWorkingRun(thread.activeRun?.status)) &&
			queuedHere().length < ChatLimits.maxQueuedMessages &&
			pendingHere().length === 0
		);
	}

	async function flushLocalChanges(): Promise<void> {
		if (!browser || !navigator.onLine) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<'timeout'>((resolve) => {
			timer = setTimeout(() => resolve('timeout'), FLUSH_TIMEOUT_MS);
		});
		try {
			if ((await Promise.race([syncQueue(), timeout])) === 'timeout') {
				Sentry.addBreadcrumb({
					category: 'chat',
					level: 'info',
					message: 'Chat message sent before the sync queue drained'
				});
			}
		} finally {
			clearTimeout(timer);
		}
	}

	function updatePending(id: string, patch: Partial<PendingMessage>) {
		pending = pending.map((message) => (message.id === id ? { ...message, ...patch } : message));
	}

	function failPending(id: string, error: unknown) {
		const failure = noticeForFailure(error);
		if (error instanceof ChatApiError && error.body?.capability) capability = error.body.capability;
		const conflict = error instanceof ChatApiError && error.code === 'message_id_conflict';
		pending = pending.map((message) =>
			message.id === id
				? {
						...message,
						id: conflict ? crypto.randomUUID() : message.id,
						state: 'failed',
						notice: failure
					}
				: message
		);
		if (failure.kind === 'run_active' || failure.kind === 'conversation_missing') void reload();
		report(error, 'send');
	}

	async function deliver(id: string): Promise<boolean> {
		const message = pending.find((candidate) => candidate.id === id);
		if (!message) return false;
		const conversationId = message.conversationId;
		updatePending(id, { state: 'sending', notice: null });
		try {
			if (currentId === conversationId && !exists) {
				await chatApi.createConversation(conversationId);
				exists = true;
			}
			await flushLocalChanges();
			let imageFilenames = message.imageFilenames;
			if (imageFilenames === null) {
				imageFilenames =
					message.files.length > 0 ? await aiTaskService.uploadPhotos(message.files) : [];
				updatePending(id, { imageFilenames });
			}
			const outgoing = {
				id,
				text: message.text,
				imageFilenames: imageFilenames.length > 0 ? imageFilenames : undefined,
				context: message.context
			};
			const accepted: ChatMessageQueued = canQueue()
				? await chatApi.queueMessage(conversationId, outgoing)
				: { ...(await chatApi.sendMessage(conversationId, outgoing)), queued: null };
			pending = pending.filter((candidate) => candidate.id !== id);
			if (currentId === conversationId && thread) {
				thread = acceptQueued(thread, accepted);
				gapReloads = 0;
				actionNotice = null;
				follow();
			} else {
				void watchRuns(conversationId, accepted.run?.id ?? id);
			}
			void refreshList();
			return true;
		} catch (error) {
			failPending(id, error);
			return false;
		}
	}

	function enqueue(
		text: string,
		photos: ComposerPhoto[],
		context: ChatMessageContext
	): Promise<boolean> {
		if (currentId === null) return Promise.resolve(false);
		const message: PendingMessage = {
			id: crypto.randomUUID(),
			conversationId: currentId,
			text,
			files: photos.map((photo) => photo.file),
			previews: photos.map((photo) => photo.preview),
			imageFilenames: null,
			context,
			state: 'sending',
			notice: null
		};
		pending = [...pending, message];
		return deliver(message.id);
	}

	/** Sends what is in the composer; false when it cannot go yet (nothing written, blocked, running). */
	async function submit(context: ChatMessageContext): Promise<boolean> {
		const text = draft.text.trim();
		if (currentId === null || text === '' || text.length > ChatLimits.maxTextLength) return false;
		if (!canSendNow()) return false;
		const photos = draft.photos;
		draft = { text: '', photos: [] };
		drafts.delete(currentId);
		return enqueue(text, photos, context);
	}

	function retryPending(id: string): Promise<boolean> {
		const message = pending.find((candidate) => candidate.id === id);
		return message?.state === 'failed' ? deliver(id) : Promise.resolve(false);
	}

	function discardPending(id: string) {
		pending = pending.filter((message) => message.id !== id);
	}

	/** Puts a refused message back into the composer to be changed. */
	function editPending(id: string) {
		const message = pending.find((candidate) => candidate.id === id);
		if (!message || message.conversationId !== currentId) return;
		pending = pending.filter((candidate) => candidate.id !== id);
		draft = {
			text: message.text,
			photos: message.files.map((file, index) => ({
				id: crypto.randomUUID(),
				file,
				preview: message.previews[index]
			}))
		};
	}

	/** Lets a queued message that waits for the user go on: it starts, or waits for the active run. */
	async function resendQueued(id: string): Promise<void> {
		const conversationId = currentId;
		const message = queuedHere().find((candidate) => candidate.id === id);
		if (conversationId === null || !message || resending.has(id)) return;
		resending = new SvelteSet([...resending, id]);
		actionNotice = null;
		try {
			const result = await chatApi.queueMessage(conversationId, { id, text: message.text });
			if (currentId !== conversationId || !thread) return;
			thread = acceptQueued(thread, result);
			follow();
		} catch (error) {
			runRequestFailed(error, 'send queued');
		} finally {
			resending = new SvelteSet([...resending].filter((candidate) => candidate !== id));
		}
	}

	async function removeQueued(id: string): Promise<void> {
		const conversationId = currentId;
		if (conversationId === null) return;
		actionNotice = null;
		try {
			await chatApi.removeQueuedMessage(conversationId, id);
		} catch (error) {
			const gone = error instanceof ChatApiError && error.code === 'queued_message_not_found';
			if (!gone) {
				runRequestFailed(error, 'remove queued');
				return;
			}
		}
		if (currentId === conversationId && thread) thread = withoutQueued(thread, id);
	}

	/** "Try again" is a message of its own: the server cannot run a failed turn again. */
	async function retryAnswer(context: ChatMessageContext): Promise<boolean> {
		const last = thread?.messages.at(-1);
		if (!thread || !last || !canSendNow()) return false;
		const allowed = offersRetry(last, {
			isLast: true,
			run: thread.activeRun,
			hasPending: queuedHere().length > 0,
			canSend: true,
			userMessages: userMessageCount()
		});
		return allowed ? enqueue(retryPrompt(context.locale ?? 'en'), [], context) : false;
	}

	async function cancelRun(): Promise<void> {
		const run = thread?.activeRun;
		const id = currentId;
		if (!run || id === null || cancellingRunId === run.id) return;
		cancellingRunId = run.id;
		actionNotice = null;
		try {
			const { run: updated } = await chatApi.cancelRun(run.id);
			if (currentId !== id || !thread) return;
			thread = withRun(thread, updated);
			if (!isActiveRun(updated.status)) await reload();
		} catch (error) {
			cancellingRunId = null;
			runRequestFailed(error, 'cancel');
		}
	}

	async function decide(actionId: string, decision: 'approve' | 'reject'): Promise<void> {
		const id = currentId;
		if (id === null || deciding.has(actionId)) return;
		deciding = new SvelteSet([...deciding, actionId]);
		actionNotice = null;
		try {
			const result = await chatApi.decideAction(actionId, decision);
			if (currentId !== id || !thread) return;
			thread = withRun(withAction(thread, result.action), result.run);
			if (isActiveRun(result.run.status)) follow();
			else await reload();
		} catch (error) {
			runRequestFailed(error, 'decide');
		} finally {
			deciding = new SvelteSet([...deciding].filter((candidate) => candidate !== actionId));
		}
	}

	function runRequestFailed(error: unknown, context: string) {
		report(error, context);
		if (error instanceof ChatApiError) {
			if (error.body?.capability) capability = error.body.capability;
			if (thread && error.body?.action) thread = withAction(thread, error.body.action);
			if (thread && error.body?.run) thread = withRun(thread, error.body.run);
			if (error.status === 404 || error.status === 409) void reload();
			if (error.code === 'run_not_active' || error.code === 'message_started') return;
		}
		actionNotice = noticeForFailure(error);
	}

	// The composer

	function setDraftText(text: string) {
		draft.text = text;
	}

	const photosInConversation = () =>
		conversationPhotoCount(thread?.messages ?? []) +
		queuedHere().reduce((total, message) => total + message.imageUrls.length, 0) +
		pendingHere().reduce((total, message) => total + message.files.length, 0);

	const photoRoom = () =>
		photoCapacity(draft.photos.length, photosInConversation() + draft.photos.length);

	/** The conversation takes no more messages: chat is off for the account, or the chat is full. */
	function isBlocked(): boolean {
		const last = thread?.messages.at(-1);
		return (
			noticeForCapability(capability) !== null ||
			userMessageCount() >= ChatLimits.maxUserMessagesPerConversation ||
			actionNotice?.kind === 'conversation_too_long' ||
			(last?.status === ChatStatus.failed && last.reason === 'conversation_too_long')
		);
	}

	async function addPhotos(files: File[]): Promise<{ skipped: number }> {
		const conversationId = currentId;
		const { accepted, skipped } = acceptPhotoFiles(files, photoRoom());
		const added = await Promise.all(
			accepted.map(async (file) => ({
				id: crypto.randomUUID(),
				file,
				preview: await readPreview(file)
			}))
		);
		if (currentId !== conversationId) return { skipped: 0 };
		const fitting = added.slice(0, photoRoom());
		draft.photos = [...draft.photos, ...fitting];
		return { skipped: skipped + added.length - fitting.length };
	}

	function removePhoto(id: string) {
		draft.photos = draft.photos.filter((photo) => photo.id !== id);
	}

	/** The id of a chat that does not exist on the server yet; it is created with its first message. */
	function startNewChat(carryText?: string | null): string {
		const id = crypto.randomUUID();
		if (carryText?.trim()) drafts.set(id, carryText);
		return id;
	}

	function resume() {
		if (currentId !== null && exists && status !== 'loading') void reload();
		if (listStatus !== 'idle') void refreshList();
	}

	function setViewedDate(date: string | null) {
		viewedDate = date;
	}

	function close() {
		closeConversation();
		stopListWatch();
	}

	return {
		get list() {
			return listItems;
		},
		get listTotal() {
			return listTotal;
		},
		get listStatus() {
			return listStatus;
		},
		get listNotice() {
			return listNotice;
		},
		get listLoadingMore() {
			return listLoadingMore;
		},
		get conversationId() {
			return currentId;
		},
		get conversation() {
			return conversation;
		},
		get thread() {
			return thread;
		},
		get status() {
			return status;
		},
		get loadNotice() {
			return loadNotice;
		},
		get capability() {
			return capability;
		},
		get connection() {
			return connection;
		},
		get exists() {
			return exists;
		},
		get pending() {
			return pendingHere();
		},
		get queued() {
			return queuedHere();
		},
		get resending() {
			return resending;
		},
		get draft() {
			return draft;
		},
		get deciding() {
			return deciding;
		},
		get notice() {
			return blockedNotice();
		},
		get canSend() {
			return canSendNow();
		},
		get blocked() {
			return isBlocked();
		},
		get photoRoom() {
			return photoRoom();
		},
		get photosInConversation() {
			return photosInConversation();
		},
		get isRunning() {
			return isWorkingRun(thread?.activeRun?.status);
		},
		get isCancelling() {
			return cancellingRunId !== null && cancellingRunId === thread?.activeRun?.id;
		},
		loadList,
		refreshList,
		loadMore,
		startListWatch,
		loadCapability,
		rename,
		remove,
		open,
		leave: closeConversation,
		close,
		reload,
		resume,
		setViewedDate,
		startNewChat,
		setDraftText,
		addPhotos,
		removePhoto,
		submit,
		retryPending,
		discardPending,
		resendQueued,
		removeQueued,
		editPending,
		retryAnswer,
		cancelRun,
		decide
	};
}

export const chatService = createChatService();
