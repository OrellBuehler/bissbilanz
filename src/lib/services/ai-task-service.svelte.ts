import { browser } from '$app/env';
import * as Sentry from '@sentry/sveltekit';
import { api } from '$lib/api/client';
import { apiFetch, NO_QUEUE_HEADER } from '$lib/utils/api';
import { entryService } from '$lib/services/entry-service.svelte';
import {
	hasUnreadReply,
	newChangingReplies,
	unreadReplies,
	type ProposalAcceptBody
} from '$lib/utils/claude-tasks';
import { IDEMPOTENCY_KEY_HEADER } from '$lib/sync/contract';
import { snapshots } from '$lib/db/snapshots';
import { OutboxHttpError } from '$lib/outbox/http-error';
import { isOutage, outbox } from '$lib/outbox/outbox.svelte';
import {
	filesOf,
	freshUpload,
	storePhotos,
	type StoredPhoto,
	type UploadedPhotos
} from '$lib/outbox/photos';
import type { OutboxItem, OutboxState } from '$lib/outbox/types';
import { addSyncConflict } from '$lib/stores/sync-state.svelte';
import { isoDateOf } from '$lib/utils/dates';
import * as m from '$lib/paraglide/messages';
import type { paths } from '$lib/api/generated/schema';

type AiTasksResponse =
	paths['/api/ai-tasks']['get']['responses']['200']['content']['application/json'];
export type AiTask = AiTasksResponse['tasks'][number];
export type AiTaskStatus = AiTask['status'];
export type AcceptResult = 'logged' | 'waiting' | 'conflict' | 'failed';
// 'sent', 'waiting' (kept until the server can be reached), 'failed' or a rejection code.
export type ReplyResult = 'sent' | 'waiting' | 'failed' | (string & {});
export type NewReply = { task: AiTask; messageId: string; text: string };

/** What the user captured: one meal for the assistant. */
export type AiTaskInput = {
	description?: string;
	date: string;
	mealType?: string;
	eatenAt?: string;
};

type Keyed = {
	/** Idempotency key: the same for every attempt, a new one once the request changes. */
	key: string;
};
type WithPhotos = { photos: StoredPhoto[]; uploaded: UploadedPhotos | null };
type TaskPayload = Keyed & WithPhotos & { input: AiTaskInput };
type ReplyPayload = Keyed & { taskId: string; text: string };
type TaskChange =
	| { type: 'status'; status: AiTaskStatus }
	| { type: 'accept'; body: ProposalAcceptBody }
	| { type: 'delete' }
	| ({ type: 'edit'; input: AiTaskInput; photoUrls: string[] } & WithPhotos);
type ChangePayload = Keyed & { taskId: string; change: TaskChange };

/** Why the server did not take something, as a code the components have a text for. */
export type AiTaskRefusal = { code: string };

/** A captured meal that waits on this device. */
export type WaitingTask = {
	id: string;
	input: AiTaskInput;
	photos: StoredPhoto[];
	state: OutboxState;
	refusal: AiTaskRefusal | null;
};

export type WaitingReply = {
	id: string;
	text: string;
	state: OutboxState;
	refusal: AiTaskRefusal | null;
};

const LANE = 'ai-tasks';
const SNAPSHOT_KEY = 'ai-tasks';
/** From here on, when the meal was captured is no longer when it arrives. */
const LATE_MS = 10 * 60_000;
/** A dialog does not stay open for a slow upload: the meal goes on by itself. */
const DIALOG_WAIT_MS = 8_000;
const EDIT_HOLD_MS = 15 * 60_000;

// Which dismissals this browser has already announced. Server-side
// acknowledgement is what clears the badge, and it only happens when the user
// actually opens the list — so without a device-local record every refresh in
// the meantime would re-raise the same notification.
const NOTIFIED_KEY = 'ai-task-notified';
// The same for Claude's answers in a task's thread, by message id.
const REPLIES_NOTIFIED_KEY = 'ai-task-replies-notified';

let tasks = $state<AiTask[]>([]);
let loading = $state(false);
let loaded = $state(false);
/** The list is the server's own, not the copy of an earlier visit. */
let answered = false;

// Bumped whenever a local accept or edit lands, so a list read that started
// earlier (and may predate it) is dropped instead of undoing the change.
let mutationGeneration = 0;
let pollInFlight = false;

const isUnread = (task: AiTask) => task.status === 'dismissed' && !task.acknowledgedAt;

const itemsOf = <Payload>(kind: OutboxItem['kind']) =>
	outbox.items.filter((item) => item.kind === kind) as OutboxItem<Payload, AiTaskRefusal>[];

/** The task as it will be once the change is through, which the user already sees. */
function withChange(task: AiTask, change: TaskChange): AiTask | null {
	switch (change.type) {
		case 'status':
			return { ...task, status: change.status };
		case 'accept':
			return { ...task, status: 'completed', claudeProcessing: null };
		case 'edit':
			return {
				...task,
				description: change.input.description ?? null,
				date: change.input.date,
				mealType: change.input.mealType ?? null,
				eatenAt: change.input.eatenAt ?? null,
				photoUrls: change.photoUrls
			};
		case 'delete':
			return null;
	}
}

function visibleTasks(): AiTask[] {
	const changes = itemsOf<ChangePayload>('ai-change').filter((item) => item.refusal === null);
	if (changes.length === 0) return tasks;
	return tasks.flatMap((task) => {
		let current: AiTask | null = task;
		for (const { payload } of changes) {
			if (current && payload.taskId === task.id) current = withChange(current, payload.change);
		}
		return current ? [current] : [];
	});
}

const needsAttention = (task: AiTask) => isUnread(task) || hasUnreadReply(task);

function readNotified(key = NOTIFIED_KEY): Set<string> {
	if (!browser) return new Set();
	try {
		const raw = localStorage.getItem(key);
		return new Set(raw ? (JSON.parse(raw) as string[]) : []);
	} catch (err) {
		Sentry.captureException(err, { level: 'warning', extra: { context: 'readNotified' } });
		return new Set();
	}
}

function writeNotified(ids: Set<string>, key = NOTIFIED_KEY): void {
	if (!browser) return;
	try {
		localStorage.setItem(key, JSON.stringify([...ids]));
	} catch (err) {
		// Private mode or blocked storage — worst case a notification repeats.
		Sentry.captureException(err, { level: 'warning', extra: { context: 'writeNotified' } });
	}
}

function syncAppBadge(): void {
	if (!browser) return;
	const count = tasks.filter(needsAttention).length;
	try {
		if (count > 0) void navigator.setAppBadge?.(count);
		else void navigator.clearAppBadge?.();
	} catch (err) {
		// Unsupported or denied — the in-app badge still shows the count.
		Sentry.captureException(err, { level: 'warning', extra: { context: 'syncAppBadge' } });
	}
}

async function showSystemNotification(title: string, body: string): Promise<boolean> {
	if (!browser || !('Notification' in window) || Notification.permission !== 'granted') {
		return false;
	}
	try {
		// Chrome on Android forbids the Notification constructor for installed
		// PWAs, so go through the service worker registration where we can.
		if ('serviceWorker' in navigator) {
			const registration = await navigator.serviceWorker.getRegistration();
			if (registration) {
				await registration.showNotification(title, { body, tag: 'ai-task-dismissed' });
				return true;
			}
		}
		new Notification(title, { body, tag: 'ai-task-dismissed' });
		return true;
	} catch (err) {
		Sentry.captureException(err, { extra: { context: 'showSystemNotification' } });
		return false;
	}
}

/**
 * Announces dismissals this browser has not shown yet. Returns the tasks that
 * were announced so callers can also surface them in-app.
 */
async function collectNewDismissals(): Promise<AiTask[]> {
	if (!browser) return [];

	const notified = readNotified();
	const fresh = tasks.filter((t) => isUnread(t) && !notified.has(t.id));

	// Prune ids the server no longer returns so the set cannot grow forever — but
	// only against a list we actually got. A failed or not-yet-run refresh leaves
	// `tasks` empty, and pruning against that would clear the whole set and
	// re-announce every dismissal on the next successful refresh.
	if (tasks.length > 0) {
		const known = new Set(tasks.map((t) => t.id));
		const pruned = new Set([...notified].filter((id) => known.has(id)));
		for (const task of fresh) pruned.add(task.id);
		writeNotified(pruned);
	} else if (fresh.length > 0) {
		for (const task of fresh) notified.add(task.id);
		writeNotified(notified);
	}

	return fresh;
}

/**
 * Claude answers this browser has not announced yet, like collectNewDismissals.
 * Known message ids are pruned against the list so the set cannot grow forever.
 */
function collectNewReplies(): NewReply[] {
	if (!browser) return [];
	const notified = readNotified(REPLIES_NOTIFIED_KEY);
	const fresh = tasks.flatMap((task) =>
		unreadReplies(task)
			.filter((message) => !notified.has(message.id))
			.map((message) => ({ task, messageId: message.id, text: message.text }))
	);
	const known = new Set(
		tasks.flatMap((task) => (task.claudeThread?.messages ?? []).map((message) => message.id))
	);
	const kept = tasks.length > 0 ? [...notified].filter((id) => known.has(id)) : [...notified];
	writeNotified(new Set([...kept, ...fresh.map((reply) => reply.messageId)]), REPLIES_NOTIFIED_KEY);
	return fresh;
}

/** Shows the tasks of the last visit until the server answers, or while it cannot be reached. */
async function showSaved(): Promise<void> {
	const saved = await snapshots.read<AiTask[]>(SNAPSHOT_KEY);
	if (saved && !answered && tasks.length === 0) {
		tasks = saved;
		loaded = true;
	}
}

const keepSaved = () => void snapshots.write(SNAPSHOT_KEY, $state.snapshot(tasks));

async function refresh(options: { quiet?: boolean } = {}): Promise<void> {
	if (!browser) return;
	if (!answered) void showSaved();
	loading = true;
	const generation = mutationGeneration;
	try {
		const { data } = await api.GET('/api/ai-tasks', { params: { query: { limit: 100 } } });
		if (data && generation === mutationGeneration) {
			// A correction that changed the diary is news for the day's entries too.
			if (answered) {
				for (const task of newChangingReplies(tasks, data.tasks)) {
					void entryService.refresh(task.date);
				}
			}
			tasks = data.tasks;
			answered = true;
			keepSaved();
		}
	} catch (err) {
		// fire-and-forget — offline or network error; keep showing stale state
		if (options.quiet) {
			Sentry.addBreadcrumb({
				category: 'ai-task',
				level: 'warning',
				message: 'ai task poll failed',
				data: { reason: err instanceof Error ? err.message : String(err) }
			});
		} else if (!isOutage(err)) {
			Sentry.captureException(err, { extra: { context: 'ai-task-service.refresh' } });
		}
	} finally {
		loading = false;
		loaded = true;
		syncAppBadge();
	}
}

/** One request per meal — the endpoint takes repeated `photo` parts. */
async function uploadPhotos(files: File[]): Promise<string[]> {
	const formData = new FormData();
	for (const file of files) formData.append('photo', file);
	const res = await apiFetch('/api/ai-tasks/photo', { method: 'POST', body: formData });
	if (!res.ok) throw await OutboxHttpError.read('photo_upload_failed', res);
	const body = (await res.json()) as { photoUrls: string[] };
	return body.photoUrls;
}

/** The names of a waiting item's photos on the server, uploaded now unless that was just done. */
async function uploadedUrls(
	id: string,
	payload: Keyed,
	part: WithPhotos,
	merge: (uploaded: UploadedPhotos) => Keyed
): Promise<string[]> {
	if (part.photos.length === 0) return [];
	const known = freshUpload(part.uploaded);
	if (known) return known;
	const urls = await uploadPhotos(filesOf(part.photos));
	await outbox.change(id, { payload: { ...payload, ...merge({ urls, at: Date.now() }) } });
	return urls;
}

const keepTask = (task: AiTask) => {
	mutationGeneration++;
	tasks = tasks.some((t) => t.id === task.id)
		? tasks.map((t) => (t.id === task.id ? task : t))
		: [task, ...tasks];
	keepSaved();
	syncAppBadge();
};

const writeHeaders = (key: string) => ({ [NO_QUEUE_HEADER]: '1', [IDEMPOTENCY_KEY_HEADER]: key });

/** A failure the user has to look at, or null while the request can still go through. */
const refusalOf =
	(codeOf: (error: OutboxHttpError | null) => string) =>
	(error: unknown, final: boolean): AiTaskRefusal | null => {
		if (isOutage(error)) return null;
		const answer = error instanceof OutboxHttpError ? error : null;
		if (!final && (answer === null || answer.status >= 500)) return null;
		return { code: codeOf(answer) };
	};

outbox.handle<TaskPayload, AiTaskRefusal>('ai-task', {
	holdsLane: false,
	async send({ id, createdAt, payload }) {
		const { input } = payload;
		const photoUrls = await uploadedUrls(id, payload, payload, (uploaded) => ({
			...payload,
			uploaded
		}));
		const captured = new Date(createdAt);
		// Without a time, the server takes the moment a task of today arrives.
		const late =
			!input.eatenAt && Date.now() - createdAt > LATE_MS && input.date === isoDateOf(captured);
		const { data, error, response } = await api.POST('/api/ai-tasks', {
			body: {
				description: input.description,
				photoUrls: photoUrls.length > 0 ? photoUrls : undefined,
				date: input.date,
				mealType: input.mealType,
				eatenAt: late ? captured.toISOString() : input.eatenAt,
				source: 'web'
			},
			headers: writeHeaders(payload.key)
		});
		if (error || !data) throw OutboxHttpError.of('create_failed', response, error);
		keepTask(data.task);
	},
	refusalOf: refusalOf((error) => error?.message ?? 'create_failed'),
	goneElsewhere: () => void refresh({ quiet: true })
});

const isConflict = (status: number) => status === 409 || status === 404;

outbox.handle<ChangePayload, AiTaskRefusal>('ai-change', {
	holdsLane: false,
	async send({ id, payload }) {
		const { taskId, change } = payload;
		const params = { path: { id: taskId } };
		const headers = writeHeaders(payload.key);
		if (change.type === 'delete') {
			const { response } = await api.DELETE('/api/ai-tasks/{id}', { params, headers });
			if (!response.ok && response.status !== 404) {
				throw OutboxHttpError.of('delete_failed', response);
			}
			mutationGeneration++;
			tasks = tasks.filter((t) => t.id !== taskId);
			keepSaved();
			syncAppBadge();
			return;
		}
		if (change.type === 'accept') {
			const { data, error, response } = await api.POST('/api/ai-tasks/{id}/proposal/accept', {
				params,
				body: change.body,
				headers
			});
			if (!data?.task) throw OutboxHttpError.of('accept_failed', response, error);
			keepTask(data.task);
			void entryService.refresh(data.task.date);
			return;
		}
		const body =
			change.type === 'status'
				? { status: change.status }
				: {
						description: change.input.description ?? null,
						photoUrls: [
							...change.photoUrls,
							...(await uploadedUrls(id, payload, change, (uploaded) => ({
								...payload,
								change: { ...change, uploaded }
							})))
						],
						date: change.input.date,
						mealType: change.input.mealType ?? null,
						eatenAt: change.input.eatenAt ?? null
					};
		const { data, error, response } = await api.PATCH('/api/ai-tasks/{id}', {
			params,
			body,
			headers
		});
		if (!data?.task) throw OutboxHttpError.of('update_failed', response, error);
		keepTask(data.task);
	},
	refusalOf: refusalOf((error) =>
		error &&
		(isConflict(error.status) || (error.status === 400 && error.message === 'accept_failed'))
			? 'conflict'
			: (error?.message ?? 'update_failed')
	),
	// The task changed on another device meanwhile: that stands, as for an edit of the diary.
	refusedLate({ id }) {
		void outbox.remove(id);
		void refresh({ quiet: true });
		addSyncConflict(m.ai_tasks_dismiss_conflict());
	},
	goneElsewhere: () => void refresh({ quiet: true })
});

outbox.handle<ReplyPayload, AiTaskRefusal>('ai-reply', {
	holdsLane: false,
	async send({ payload }) {
		const { data, error, response } = await api.POST('/api/ai-tasks/{id}/replies', {
			params: { path: { id: payload.taskId } },
			body: { text: payload.text },
			headers: writeHeaders(payload.key)
		});
		if (!data?.task) throw OutboxHttpError.of('failed', response, error);
		keepTask(data.task);
	},
	refusalOf(error, final) {
		// A reply limit is a 429 with a code of its own, and it does not lift in a minute.
		if (error instanceof OutboxHttpError && error.code) return { code: error.code };
		return refusalOf(() => 'failed')(error, final);
	},
	goneElsewhere: () => void refresh({ quiet: true })
});

const cleanInput = (input: AiTaskInput): AiTaskInput => ({
	description: input.description?.trim() || undefined,
	date: input.date,
	mealType: input.mealType || undefined,
	eatenAt: input.eatenAt || undefined
});

/**
 * The refusal of an item somebody waited for is theirs to show, so the item goes. Without
 * room on the device to wait, what did not go through now is refused too.
 */
async function takeRefusal(
	id: string,
	result: 'sent' | 'waiting' | 'refused'
): Promise<string | null> {
	if (result === 'sent' || (result === 'waiting' && outbox.isSaved(id))) return null;
	const refusal = outbox.find(id)?.refusal as AiTaskRefusal | null | undefined;
	await outbox.remove(id);
	return refusal?.code ?? 'no_room';
}

async function finish(
	id: string,
	attempt: Promise<'sent' | 'waiting' | 'refused'>
): Promise<'sent' | 'waiting'> {
	const result = await attempt;
	const refusal = await takeRefusal(id, result);
	if (refusal) throw new Error(refusal);
	return result === 'sent' ? 'sent' : 'waiting';
}

/** Hands a meal over. 'waiting' when it stays on the device until the server can be reached. */
async function create(input: AiTaskInput & { photoFiles?: File[] }): Promise<'sent' | 'waiting'> {
	const id = crypto.randomUUID();
	const payload = await taskPayload(input);
	return finish(
		id,
		outbox.submit<TaskPayload>({ id, kind: 'ai-task', lane: LANE, payload }, DIALOG_WAIT_MS)
	);
}

async function taskPayload(input: AiTaskInput & { photoFiles?: File[] }): Promise<TaskPayload> {
	const photos = await storePhotos(input.photoFiles ?? []);
	const clean = cleanInput(input);
	if (!clean.description && photos.length === 0) throw new Error('missing_input');
	return { key: crypto.randomUUID(), input: clean, photos, uploaded: null };
}

/** Changes a meal that still waits; 'gone' when it was sent in the meantime. */
async function updateWaiting(
	id: string,
	input: AiTaskInput & { photoFiles?: File[] }
): Promise<'sent' | 'waiting' | 'gone'> {
	const payload = await taskPayload(input);
	if (!outbox.find(id)) return 'gone';
	return finish(id, outbox.retry(id, payload, DIALOG_WAIT_MS));
}

/** Sends a refused meal again. The server repeats its answer for a known key, so it gets a new one. */
async function retryWaiting(id: string): Promise<void> {
	const item = outbox.find(id) as OutboxItem<TaskPayload> | undefined;
	if (item) await outbox.retry(id, { ...item.payload, key: crypto.randomUUID() });
}

const change = (taskId: string, next: TaskChange, waitMs?: number) => {
	const id = crypto.randomUUID();
	const payload: ChangePayload = { key: crypto.randomUUID(), taskId, change: next };
	return { id, attempt: outbox.submit({ id, kind: 'ai-change', lane: LANE, payload }, waitMs) };
};

async function update(
	id: string,
	input: AiTaskInput & { photoUrls: string[]; photoFiles?: File[] }
): Promise<'sent' | 'waiting'> {
	const photos = await storePhotos(input.photoFiles ?? []);
	const clean = cleanInput(input);
	if (!clean.description && photos.length + input.photoUrls.length === 0) {
		throw new Error('missing_input');
	}
	// An edit that still waits is replaced, except for its photos, which exist nowhere else yet.
	const earlier = itemsOf<ChangePayload>('ai-change').flatMap(({ id: itemId, payload }) =>
		payload.taskId === id && payload.change.type === 'edit' && stateOf(itemId) === 'waiting'
			? [{ itemId, photos: payload.change.photos }]
			: []
	);
	await outbox.remove(...earlier.map((edit) => edit.itemId));
	const edit = change(
		id,
		{
			type: 'edit',
			input: clean,
			photoUrls: input.photoUrls,
			photos: [...earlier.flatMap((edit) => edit.photos), ...photos],
			uploaded: null
		},
		DIALOG_WAIT_MS
	);
	return finish(edit.id, edit.attempt);
}

/** Runs one change of a task; returns why the server refused it, or null. */
async function applyChange(taskId: string, next: TaskChange) {
	const { id, attempt } = change(taskId, next);
	const result = await attempt;
	const refusal = await takeRefusal(id, result);
	if (refusal === 'conflict') await refresh();
	return { result, refusal };
}

async function updateStatus(id: string, status: AiTaskStatus): Promise<'sent' | 'waiting'> {
	const { result, refusal } = await applyChange(id, { type: 'status', status });
	if (refusal) throw new Error(refusal);
	return result === 'sent' ? 'sent' : 'waiting';
}

async function acceptProposal(id: string, body: ProposalAcceptBody): Promise<AcceptResult> {
	const { result, refusal } = await applyChange(id, { type: 'accept', body });
	if (refusal) return refusal === 'conflict' ? 'conflict' : 'failed';
	return result === 'sent' ? 'logged' : 'waiting';
}

async function remove(id: string): Promise<void> {
	const { refusal } = await applyChange(id, { type: 'delete' });
	if (refusal) throw new Error(refusal);
}

/** Poll tick: one read at a time, failures are breadcrumbs, then clears the unread badge like opening the list. */
async function poll(): Promise<void> {
	if (pollInFlight) return;
	pollInFlight = true;
	try {
		await refresh({ quiet: true });
		await acknowledgeAll({ quiet: true });
	} finally {
		pollInFlight = false;
	}
}

/**
 * Marks what this list shows as seen: the unread dismissals and the unread
 * answers in it, by id, so anything that arrived after the last read stays
 * unread until it is shown too.
 */
async function acknowledgeAll(options: { quiet?: boolean } = {}): Promise<void> {
	if (!browser || !tasks.some(needsAttention)) return;
	const ids = tasks.filter(isUnread).map((t) => t.id);
	const replyIds = tasks.flatMap((t) => unreadReplies(t).map((message) => message.id));
	const replyChunks: string[][] = [];
	for (let start = 0; start < replyIds.length; start += ACKNOWLEDGE_MAX_IDS) {
		replyChunks.push(replyIds.slice(start, start + ACKNOWLEDGE_MAX_IDS));
	}
	try {
		const [first, ...rest] = replyChunks;
		await api.POST('/api/ai-tasks/acknowledge', {
			body: { ids, ...(first ? { replyIds: first } : {}) }
		});
		// Without ids a request acknowledges no task, so only the first one carries them.
		for (const chunk of rest) {
			await api.POST('/api/ai-tasks/acknowledge', { body: { replyIds: chunk } });
		}
		const seenAt = new Date().toISOString();
		tasks = tasks.map((t) => {
			const seen = isUnread(t) ? { ...t, acknowledgedAt: seenAt } : t;
			if (!seen.claudeThread || !hasUnreadReply(seen)) return seen;
			return {
				...seen,
				claudeThread: {
					...seen.claudeThread,
					unreadReplies: 0,
					messages: seen.claudeThread.messages.map((m) => ({ ...m, unread: false }))
				}
			};
		});
	} catch (err) {
		// Leave the badge up rather than pretending it was read.
		if (options.quiet) {
			Sentry.addBreadcrumb({
				category: 'ai-task',
				level: 'warning',
				message: 'ai task acknowledge failed',
				data: { reason: err instanceof Error ? err.message : String(err) }
			});
		} else if (!(browser && !navigator.onLine)) {
			Sentry.captureException(err, { extra: { context: 'ai-task-service.acknowledgeAll' } });
		}
	} finally {
		syncAppBadge();
	}
}

// The acknowledge request takes at most this many ids per list.
const ACKNOWLEDGE_MAX_IDS = 100;

/** Sends a reply to Claude about a task it processed, now or once the server can be reached. */
async function reply(taskId: string, text: string): Promise<ReplyResult> {
	const id = crypto.randomUUID();
	const result = await outbox.submit<ReplyPayload>({
		id,
		kind: 'ai-reply',
		lane: LANE,
		payload: { key: crypto.randomUUID(), taskId, text }
	});
	const refusal = await takeRefusal(id, result);
	if (!refusal) return result === 'sent' ? 'sent' : 'waiting';
	void refresh({ quiet: true });
	return refusal === 'no_room' ? 'failed' : refusal;
}

const stateOf = (id: string): OutboxState => outbox.stateOf(id) ?? 'sending';

export const aiTaskService = {
	get tasks() {
		return visibleTasks();
	},
	/** Captured meals the server does not have yet, oldest first. */
	get waiting(): WaitingTask[] {
		return itemsOf<TaskPayload>('ai-task').map(({ id, payload, refusal }) => ({
			id,
			input: payload.input,
			photos: payload.photos,
			state: stateOf(id),
			refusal
		}));
	},
	/** The reply to a task that is on its way; one at a time, as the server takes them. */
	waitingReply(taskId: string): WaitingReply | null {
		const item = itemsOf<ReplyPayload>('ai-reply').find((i) => i.payload.taskId === taskId);
		if (!item) return null;
		const { id, payload, refusal } = item;
		return { id, text: payload.text, state: stateOf(id), refusal };
	},
	/** Whether a change of this task waits for the server. */
	isChangeWaiting: (taskId: string) =>
		itemsOf<ChangePayload>('ai-change').some(
			(item) => item.payload.taskId === taskId && outbox.stateOf(item.id) === 'waiting'
		),
	get loading() {
		return loading;
	},
	get loaded() {
		return loaded;
	},
	get unreadCount() {
		return visibleTasks().filter(needsAttention).length;
	},
	isUnread,
	refresh,
	uploadPhotos,
	reply,
	collectNewReplies,
	poll,
	create,
	updateWaiting,
	retryWaiting,
	/** Takes back a meal or a reply that was not sent yet. */
	discardWaiting: (id: string) => outbox.remove(id),
	/** Keeps a waiting meal here while it is being edited. */
	holdWaiting: (id: string) => outbox.hold(id, EDIT_HOLD_MS),
	releaseWaiting: (id: string) => outbox.release(id),
	update,
	updateStatus,
	acceptProposal,
	acknowledgeAll,
	collectNewDismissals,
	showSystemNotification,
	remove
};
