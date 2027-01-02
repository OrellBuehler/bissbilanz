import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { chatApi, chatEventSource } from '$lib/chat/api';
import { refreshChatChanges } from '$lib/chat/data-refresh';
import {
	ChatApiError,
	ChatRefusedError,
	ChatStreamIdleError,
	isPermanentFailure
} from '$lib/chat/errors';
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
import { snapshots, type Snapshots } from '$lib/db/snapshots';
import { isOutage, outbox as appOutbox, type Outbox } from '$lib/outbox/outbox.svelte';
import {
	filesOf,
	freshUpload,
	previewsOf,
	shrinkPhoto,
	type StoredPhoto,
	type UploadedPhotos
} from '$lib/outbox/photos';
import type { OutboxItem } from '$lib/outbox/types';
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
	type ChatConversationList,
	type ChatConversationListItem,
	type ChatEvent,
	type ChatMessageContext,
	type ChatMessageQueued
} from '$lib/chat/types';
import { isoTime } from '$lib/utils/dates';
import { aiTaskService } from './ai-task-service.svelte';
import { preferencesService } from './preferences-service.svelte';

export const LIST_PAGE_SIZE = 50;
const LIST_MAX_LIMIT = 200;
const LIST_WATCH_MS = 5_000;
const TOOL_REFRESH_MS = 800;
const FINISH_REFRESH_MS = 100;
const WATCH_INTERVAL_MS = 5_000;
const WATCH_MAX_MS = 20 * 60_000;
const MAX_GAP_RELOADS = 3;
/** A message that took longer than this to go out says when it was written. */
const LATE_MS = 60_000;
/** An open chat is shown from its copy when the server takes longer than this. */
const COPY_AFTER_MS = 3_000;
const KEPT_CHATS = 30;
const LIST_COPY = 'chats';
const copyKey = (id: string) => `chat:${id}`;
const RECONNECT_MS = 10_000;
const MAX_RECONNECT_MS = 60_000;
const WAITING_TITLE_LENGTH = 80;

export type ChatLoadState = 'idle' | 'loading' | 'ready' | 'missing' | 'failed';
export type ChatListState = 'idle' | 'loading' | 'ready' | 'failed';

/** A message of this device that the server has not accepted yet (or refused). */
export type PendingMessage = {
	/** The message id: reused for every retry, so a retry never stores the message twice. */
	id: string;
	conversationId: string;
	text: string;
	photos: StoredPhoto[];
	/** 'waiting' goes out on its own, 'failed' needs the user. */
	state: 'sending' | 'waiting' | 'failed';
	notice: ChatNotice | null;
};

type MessagePayload = {
	conversationId: string;
	text: string;
	photos: StoredPhoto[];
	/** Photos once uploaded, so a retry does not upload them again. */
	uploaded: UploadedPhotos | null;
	context: ChatMessageContext;
	/** The chat did not exist on the server when this was written. */
	createsConversation: boolean;
};
type Refusal = ChatNotice & { newId?: boolean };
type ChangePayload = {
	conversationId: string;
	change: { type: 'rename'; title: string | null } | { type: 'delete' };
};

/** Where what is shown comes from while the server cannot be reached; null for a live chat. */
export type ChatCopy = 'saved' | 'none';

/** Codes that lift by themselves while the same message waits. */
const PASSING_CODES: readonly string[] = ['run_active', 'queue_full'];
/** A cached answer about a budget may be from before it was renewed. */
const PASSING_BLOCKS: readonly string[] = ['user_budget_exhausted', 'global_budget_exhausted'];

type Draft = { text: string; photos: ComposerPhoto[] };

/** One chat session: every instance keeps its own state, the app uses the one below. */
export function createChatService(outbox: Outbox = appOutbox, copies: Snapshots = snapshots) {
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
	let copy = $state<ChatCopy | null>(null);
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
	let listIsCopy = false;
	let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	let reconnectDelay = RECONNECT_MS;
	/** Chats this device created, which the list may not know yet. */
	const created = new SvelteSet<string>();
	const follower = new ChatEventFollower(chatEventSource);
	const drafts = new SvelteMap<string, string>();
	const watching = new SvelteMap<string, AbortController>();

	let refreshPlan: ChatRefreshPlan = emptyPlan;
	let refreshTimer: ReturnType<typeof setTimeout> | null = null;
	let refreshDueAt = 0;
	let refreshChain: Promise<void> = Promise.resolve();

	const isOffline = () => browser && !navigator.onLine;

	/**
	 * Expected failures (a 4xx answer, an outage, a stalled stream) leave a breadcrumb; anything
	 * else, and a server error, is an exception.
	 */
	function report(error: unknown, context: string) {
		const expected =
			isOutage(error) ||
			(error instanceof ChatApiError && error.status < 500) ||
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
			const known = capability === null ? await preferencesService.cachedChatCapability() : null;
			if (known && capability === null && !PASSING_BLOCKS.includes(known.blockedReason ?? '')) {
				capability = known;
			}
		}
	}

	// Reading without a connection

	/** Asks the server again from time to time while what is shown is a copy. */
	function expectReconnect() {
		if (reconnectTimer !== null || (copy === null && !listIsCopy)) return;
		reconnectTimer = setTimeout(() => {
			reconnectTimer = null;
			reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_MS);
			resume();
		}, reconnectDelay);
	}

	function reconnected() {
		if (copy !== null || listIsCopy) return;
		if (reconnectTimer !== null) clearTimeout(reconnectTimer);
		reconnectTimer = null;
		reconnectDelay = RECONNECT_MS;
	}

	/** Keeps the open chat as it is shown, to read while the server cannot be reached. */
	function keepCopy() {
		if (!browser || copy !== null || thread === null || conversation === null) return;
		if (thread.messages.length === 0) return;
		const detail: ChatConversationDetail = {
			conversation,
			messages: thread.messages,
			queuedMessages: thread.queued,
			pendingActions: [],
			activeRun: null,
			lastSeq: thread.lastSeq,
			capability: capability ?? { available: true }
		};
		void copies
			.write(copyKey(conversation.id), detail)
			.then(() => copies.prune(copyKey(''), KEPT_CHATS));
	}

	/** Shows the copy of a chat, or, when `orEmpty`, an empty chat that can still be written to. */
	async function showCopy(id: string, started: number, orEmpty: boolean): Promise<boolean> {
		const saved = await copies.read<ChatConversationDetail>(copyKey(id));
		if (epoch !== started || currentId !== id || status === 'ready') return true;
		if (!saved && !orEmpty) return false;
		thread = saved ? seedThread({ ...saved, activeRun: null }) : emptyThread(id);
		conversation = saved?.conversation ?? listItems.find((item) => item.id === id) ?? null;
		copy = saved ? 'saved' : 'none';
		status = 'ready';
		loadNotice = null;
		expectReconnect();
		return true;
	}

	// The conversation list

	async function fetchList(limit: number): Promise<void> {
		const page = await chatApi.listConversations(limit);
		listItems = page.conversations;
		listTotal = page.total;
		listIsCopy = false;
		reconnected();
		syncOpenConversation();
		if (browser) void copies.write(LIST_COPY, page);
	}

	async function showListCopy(): Promise<void> {
		const saved = await copies.read<ChatConversationList>(LIST_COPY);
		if (!saved || listStatus === 'ready' || listItems.length > 0) return;
		listItems = saved.conversations.map((item) => ({ ...item, activeRun: null }));
		listTotal = saved.conversations.length;
	}

	/** The list knows the title of a chat that was created here, which nothing has loaded yet. */
	function syncOpenConversation() {
		const open = listItems.find((item) => item.id === currentId);
		if (!open) return;
		conversation = { ...(conversation ?? open), title: open.title, updatedAt: open.updatedAt };
		keepCopy();
	}

	async function loadList(): Promise<void> {
		if (listStatus === 'loading') return;
		if (listStatus === 'ready') return refreshList();
		listStatus = 'loading';
		listNotice = null;
		void loadCapability();
		const copied = showListCopy();
		try {
			await fetchList(LIST_PAGE_SIZE);
			listStatus = 'ready';
		} catch (error) {
			report(error, 'list');
			await copied;
			listIsCopy = isOutage(error);
			if (listIsCopy && (listItems.length > 0 || newChats().length > 0)) {
				listStatus = 'ready';
			} else {
				listStatus = 'failed';
				listNotice = noticeForFailure(error);
			}
			expectReconnect();
		}
	}

	async function refreshList(): Promise<void> {
		if (listStatus === 'idle') return;
		const limit = Math.min(LIST_MAX_LIMIT, Math.max(LIST_PAGE_SIZE, listItems.length));
		try {
			await fetchList(limit);
			listStatus = 'ready';
			listNotice = null;
		} catch (error) {
			report(error, 'list refresh');
			if (listItems.length === 0 && newChats().length === 0) {
				listStatus = 'failed';
				listNotice = noticeForFailure(error);
			} else if (listStatus === 'failed') {
				listStatus = 'ready';
				listNotice = null;
				listIsCopy = true;
			}
			expectReconnect();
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

	/** Changes of the chat itself wait behind its messages: the first of them may create it. */
	async function applyChange(
		conversationId: string,
		change: ChangePayload['change']
	): Promise<void> {
		const id = crypto.randomUUID();
		const result = await outbox.submit<ChangePayload>({
			id,
			kind: 'chat-change',
			lane: laneOf(conversationId),
			payload: { conversationId, change }
		});
		if (result !== 'refused') return;
		const refusal = outbox.find(id)?.refusal as Refusal | undefined;
		await outbox.remove(id);
		throw new ChatRefusedError(refusal ?? makeNotice('failed'));
	}

	function rename(id: string, title: string): Promise<void> {
		const trimmed = title.trim().slice(0, ChatLimits.maxTitleLength);
		return applyChange(id, { type: 'rename', title: trimmed === '' ? null : trimmed });
	}

	async function remove(id: string): Promise<void> {
		const unsent = outbox.items.filter((item) => item.lane === laneOf(id));
		const neverSent =
			unsent.length > 0 &&
			unsent.every((item) => item.attempts === 0) &&
			createsConversation(id) &&
			!created.has(id);
		await outbox.remove(...unsent.map((item) => item.id));
		if (!neverSent) await applyChange(id, { type: 'delete' });
		if (currentId === id) closeConversation();
		watching.get(id)?.abort();
		drafts.delete(id);
		void copies.drop(copyKey(id));
	}

	const changesOf = (id: string): ChangePayload['change'][] =>
		outbox.items.flatMap((item) => {
			const payload = item.payload as ChangePayload;
			return item.kind === 'chat-change' && payload.conversationId === id ? [payload.change] : [];
		});

	const isBeingDeleted = (id: string) => changesOf(id).some((change) => change.type === 'delete');

	/** The title as it will be once a waiting rename is through. */
	function titleOf(id: string, title: string | null): string | null {
		const renames = changesOf(id).flatMap((change) => (change.type === 'rename' ? [change] : []));
		return renames.length > 0 ? renames[renames.length - 1].title : title;
	}

	/** Chats whose first message still waits on this device, newest first. */
	function newChats(): ChatConversationListItem[] {
		const first = messageItems().filter(
			({ payload }) => payload.createsConversation && !isListed(payload.conversationId)
		);
		return first
			.filter(
				({ id, payload }) =>
					first.find((item) => item.payload.conversationId === payload.conversationId)?.id === id
			)
			.map(({ payload, createdAt }) => {
				const writtenAt = isoTime(createdAt);
				return {
					id: payload.conversationId,
					title: titleOf(payload.conversationId, payload.text.slice(0, WAITING_TITLE_LENGTH)),
					createdAt: writtenAt,
					updatedAt: writtenAt,
					lastMessageAt: writtenAt,
					lastSeq: 0,
					activeRun: null
				};
			})
			.toReversed();
	}

	const visibleList = (): ChatConversationListItem[] => [
		...newChats(),
		...listItems
			.filter((item) => !isBeingDeleted(item.id))
			.map((item) => ({ ...item, title: titleOf(item.id, item.title) }))
	];

	/** What a chat of the list still has on this device. */
	function unsentState(id: string): 'waiting' | 'failed' | null {
		const unsent = pendingOf(id);
		if (unsent.length === 0) return null;
		return unsent.some((message) => message.state === 'failed') ? 'failed' : 'waiting';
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
		keepCopy();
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
		copy = null;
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
		exists = isKnown(id) || !(options.isNew || createsConversation(id));
		draft = { text: drafts.get(id) ?? '', photos: [] };
		if (capability === null) void loadCapability();
		if (isBeingDeleted(id)) {
			status = 'missing';
			return;
		}
		if (!exists) {
			thread = emptyThread(id);
			status = 'ready';
			return;
		}
		status = 'loading';
		await load(id, false);
	}

	const isListed = (id: string) => listItems.some((item) => item.id === id);

	const isKnown = (id: string) => created.has(id) || isListed(id);

	async function load(id: string, quiet: boolean): Promise<void> {
		const started = epoch;
		let slow: ReturnType<typeof setTimeout> | undefined;
		if (!quiet) {
			status = 'loading';
			loadNotice = null;
			slow = setTimeout(() => void showCopy(id, started, false), COPY_AFTER_MS);
		}
		try {
			const detail = await chatApi.getConversation(id);
			if (epoch !== started || currentId !== id) return;
			applyDetail(detail, quiet);
		} catch (error) {
			if (epoch !== started || currentId !== id) return;
			report(error, 'load');
			if (error instanceof ChatApiError && error.status === 404) {
				copy = null;
				void copies.drop(copyKey(id));
				stopFollowing();
				if (pendingOf(id).length > 0) startOver(id);
				else status = 'missing';
				return;
			}
			if (isOutage(error) && (await showCopy(id, started, true))) {
				expectReconnect();
				return;
			}
			if (error instanceof ChatApiError && error.body?.capability)
				capability = error.body.capability;
			if (!quiet || thread === null) {
				status = 'failed';
				loadNotice = noticeForFailure(error);
			}
		} finally {
			clearTimeout(slow);
		}
	}

	/** A chat that was deleted elsewhere while messages for it waited here: they begin it anew. */
	function startOver(id: string) {
		created.delete(id);
		exists = false;
		conversation = null;
		thread = emptyThread(id);
		status = 'ready';
	}

	function applyDetail(detail: ChatConversationDetail, quiet: boolean) {
		const previous = thread;
		const next = reseedThread(previous, detail);
		thread = next;
		conversation = detail.conversation;
		capability = detail.capability;
		status = 'ready';
		loadNotice = null;
		copy = null;
		reconnected();
		keepCopy();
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
		keepCopy();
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

	const laneOf = (conversationId: string) => `chat:${conversationId}`;

	const messageItems = () =>
		outbox.items.filter((item) => item.kind === 'chat') as OutboxItem<MessagePayload, Refusal>[];

	const createsConversation = (id: string) =>
		messageItems().some(
			({ payload }) => payload.conversationId === id && payload.createsConversation
		);

	function pendingOf(conversationId: string | null): PendingMessage[] {
		return messageItems()
			.filter(({ payload }) => payload.conversationId === conversationId)
			.map(({ id, payload, refusal }) => {
				const state = outbox.stateOf(id);
				return {
					id,
					conversationId: payload.conversationId,
					text: payload.text,
					photos: payload.photos,
					state: state === 'refused' ? 'failed' : (state ?? 'sending'),
					notice: refusal
				};
			});
	}

	/** Without those the server already has, whose answer is only on its way. */
	function pendingHere(): PendingMessage[] {
		const arrived = [...(thread?.messages ?? []), ...queuedHere()].map((message) => message.id);
		return pendingOf(currentId).filter((message) => !arrived.includes(message.id));
	}

	const messagesToCome = () => queuedHere().length + pendingHere().length;

	const isFull = () =>
		userMessageCount() + pendingHere().length >= ChatLimits.maxUserMessagesPerConversation;

	function blockedNotice(): ChatNotice | null {
		const failed = pendingHere().find((message) => message.state === 'failed');
		if (failed?.notice) return failed.notice;
		const gate = noticeForCapability(capability);
		if (gate) return gate;
		if (isFull()) return makeNotice('conversation_too_long');
		if (messagesToCome() >= ChatLimits.maxQueuedMessages) return makeNotice('queue_full');
		return actionNotice;
	}

	function canSendNow(): boolean {
		if (status !== 'ready' || thread === null || noticeForCapability(capability) !== null) {
			return false;
		}
		const unsent = pendingHere();
		if (unsent.some((message) => message.state === 'failed')) return false;
		if (isFull() || messagesToCome() >= ChatLimits.maxQueuedMessages) return false;
		// A server without the queue takes one message at a time.
		return (
			canQueue() ||
			capability === null ||
			(unsent.length === 0 && !isWorkingRun(thread.activeRun?.status))
		);
	}

	async function createOnServer(conversationId: string): Promise<void> {
		await chatApi.createConversation(conversationId);
		created.add(conversationId);
		if (currentId === conversationId) exists = true;
	}

	async function uploadedPhotos(
		id: string,
		payload: MessagePayload
	): Promise<string[] | undefined> {
		if (payload.photos.length === 0) return undefined;
		const known = freshUpload(payload.uploaded);
		if (known) return known;
		const urls = await aiTaskService.uploadPhotos(filesOf(payload.photos));
		const uploaded: UploadedPhotos = { urls, at: Date.now() };
		await outbox.change(id, { payload: { ...payload, uploaded } });
		return urls;
	}

	async function deliver(item: OutboxItem<MessagePayload, Refusal>): Promise<void> {
		const { id, createdAt, payload } = item;
		const { conversationId } = payload;
		if (capability === null) await loadCapability();
		if (payload.createsConversation && !created.has(conversationId)) {
			await createOnServer(conversationId);
		}
		const late = Date.now() - createdAt > LATE_MS;
		const outgoing = {
			id,
			text: payload.text,
			imageFilenames: await uploadedPhotos(id, payload),
			context: late ? { ...payload.context, writtenAt: isoTime(createdAt) } : payload.context
		};
		const post = async (): Promise<ChatMessageQueued> =>
			canQueue()
				? chatApi.queueMessage(conversationId, outgoing)
				: { ...(await chatApi.sendMessage(conversationId, outgoing)), queued: null };
		let accepted: ChatMessageQueued;
		try {
			accepted = await post();
		} catch (error) {
			const gone = error instanceof ChatApiError && error.status === 404;
			if (!gone || !(late || item.attempts > 0 || payload.createsConversation)) throw error;
			// Deleted elsewhere while the message waited: what the user wrote still counts.
			await createOnServer(conversationId);
			accepted = await post();
		}
		if (currentId === conversationId && thread) {
			thread = acceptQueued(thread, accepted);
			gapReloads = 0;
			actionNotice = null;
			if (copy === null) follow();
			else void reload();
		} else {
			void watchRuns(conversationId, accepted.run?.id ?? id);
		}
		void refreshList();
	}

	function refusalOf(error: unknown, final: boolean): Refusal | null {
		const code = error instanceof ChatApiError ? error.code : undefined;
		if (code && PASSING_CODES.includes(code)) return null;
		if (code && error instanceof ChatApiError && error.status < 500) {
			return code === 'message_id_conflict'
				? { ...noticeForFailure(error), newId: true }
				: noticeForFailure(error);
		}
		if (isOutage(error)) return null;
		const status = (error as { status?: unknown } | null)?.status;
		const answered = typeof status === 'number' && status < 500;
		return answered || final ? noticeForFailure(error) : null;
	}

	outbox.handle<MessagePayload, Refusal>('chat', {
		holdsLane: true,
		refusalOf,
		async send(item) {
			try {
				await deliver(item);
			} catch (error) {
				if (error instanceof ChatApiError) {
					if (error.body?.capability) capability = error.body.capability;
					if (error.code === 'run_active' || error.status === 404) void reload();
				}
				throw error;
			}
		},
		goneElsewhere({ payload }) {
			if (currentId !== payload.conversationId) return;
			exists = true;
			void reload();
		}
	});

	outbox.handle<ChangePayload, Refusal>('chat-change', {
		holdsLane: false,
		refusalOf,
		async send({ payload: { conversationId: id, change } }) {
			try {
				if (change.type === 'rename') {
					const { conversation: updated } = await chatApi.renameConversation(id, change.title);
					listItems = listItems.map((item) =>
						item.id === id ? { ...item, title: updated.title, updatedAt: updated.updatedAt } : item
					);
					if (currentId === id) conversation = updated;
					return;
				}
				await chatApi.deleteConversation(id);
			} catch (error) {
				const gone = error instanceof ChatApiError && error.status === 404;
				if (!gone || change.type === 'rename') throw error;
			}
			const before = listItems.length;
			listItems = listItems.filter((item) => item.id !== id);
			listTotal = Math.max(0, listTotal - (before - listItems.length));
		},
		// The chat was deleted elsewhere, or the title is not one: nothing for the user to do.
		refusedLate({ id }) {
			void outbox.remove(id);
			void refreshList();
		}
	});

	async function enqueue(
		text: string,
		photos: ComposerPhoto[],
		context: ChatMessageContext
	): Promise<boolean> {
		if (currentId === null) return false;
		const payload: Omit<MessagePayload, 'photos'> = {
			conversationId: currentId,
			text,
			uploaded: null,
			context,
			createsConversation: !exists
		};
		const stored = await Promise.all(
			photos.map(async ({ file }) => ({
				name: file.name,
				type: file.type,
				data: await file.arrayBuffer()
			}))
		);
		const result = await outbox.submit<MessagePayload>({
			id: crypto.randomUUID(),
			kind: 'chat',
			lane: laneOf(payload.conversationId),
			payload: { ...payload, photos: stored }
		});
		return result !== 'refused';
	}

	/** Sends what is in the composer; false when it cannot go (nothing written, blocked, refused). */
	async function submit(context: ChatMessageContext): Promise<boolean> {
		const text = draft.text.trim();
		if (currentId === null || text === '' || text.length > ChatLimits.maxTextLength) return false;
		if (!canSendNow()) return false;
		const photos = draft.photos;
		draft = { text: '', photos: [] };
		drafts.delete(currentId);
		return enqueue(text, photos, context);
	}

	async function retryPending(id: string): Promise<boolean> {
		const item = messageItems().find((candidate) => candidate.id === id);
		if (!item?.refusal) return false;
		if (!item.refusal.newId) return (await outbox.retry(id)) !== 'refused';
		await outbox.remove(id);
		const { kind, lane, payload } = item;
		const result = await outbox.submit({ id: crypto.randomUUID(), kind, lane, payload });
		return result !== 'refused';
	}

	const discardPending = (id: string) => outbox.remove(id);

	/** Puts a message that was not sent back into the composer to be changed. */
	async function editPending(id: string): Promise<void> {
		const message = pendingHere().find((candidate) => candidate.id === id);
		if (!message || message.state === 'sending') return;
		const files = filesOf(message.photos);
		const previews = await previewsOf(message.photos);
		await outbox.remove(id);
		if (message.conversationId !== currentId) return;
		const photos = files.map((file, index) => ({
			id: crypto.randomUUID(),
			file,
			preview: previews[index]
		}));
		draft = {
			text: [message.text, draft.text].filter((part) => part.trim() !== '').join('\n'),
			photos: [...photos, ...draft.photos].slice(0, ChatLimits.maxPhotosPerMessage)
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
		pendingHere().reduce((total, message) => total + message.photos.length, 0);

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
			accepted.map(async (original) => {
				const file = await shrinkPhoto(original);
				return { id: crypto.randomUUID(), file, preview: await readPreview(file) };
			})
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
		listIsCopy = false;
		reconnected();
	}

	return {
		get list() {
			return visibleList();
		},
		get listTotal() {
			return listTotal;
		},
		get hasMore() {
			return !listIsCopy && listItems.length < listTotal;
		},
		unsentState,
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
		get title() {
			if (currentId === null) return null;
			const unsent = newChats().find((item) => item.id === currentId);
			return titleOf(currentId, conversation?.title ?? unsent?.title ?? null);
		},
		get conversation() {
			return conversation;
		},
		/** Set while what is shown is not the server's answer. */
		get copy() {
			return copy;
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
