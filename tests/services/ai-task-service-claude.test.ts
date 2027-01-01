import 'fake-indexeddb/auto';
import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';

vi.mock('$lib/api/client', () => ({
	api: { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), DELETE: vi.fn() }
}));

vi.mock('$lib/services/entry-service.svelte', () => ({
	entryService: { refresh: vi.fn() }
}));

vi.mock('@sentry/sveltekit', () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn() }));

import { aiTaskService, type AiTask } from '../../src/lib/services/ai-task-service.svelte';
import { entryService } from '$lib/services/entry-service.svelte';
import { api } from '../../src/lib/api/client';
import { db } from '../../src/lib/db';
import { outbox } from '../../src/lib/outbox/outbox.svelte';
import { clearSyncConflicts, getSyncState } from '../../src/lib/stores/sync-state.svelte';
import { IDEMPOTENCY_KEY_HEADER } from '../../src/lib/sync/contract';
import { NO_QUEUE_HEADER } from '../../src/lib/utils/api';
import * as Sentry from '@sentry/sveltekit';

const mockApi = api as unknown as {
	GET: ReturnType<typeof vi.fn>;
	POST: ReturnType<typeof vi.fn>;
	PATCH: ReturnType<typeof vi.fn>;
	DELETE: ReturnType<typeof vi.fn>;
};

const task = (overrides: Partial<AiTask> = {}) =>
	({
		id: 't1',
		userId: 'u1',
		status: 'pending',
		description: '2 eggs',
		photoUrl: null,
		photoUrls: [],
		date: '2026-10-12',
		mealType: null,
		eatenAt: null,
		source: 'web',
		resultSummary: null,
		createdEntryIds: null,
		completedAt: null,
		dismissedAt: null,
		acknowledgedAt: null,
		processedBy: null,
		processedByKind: null,
		claudeProcessing: null,
		...overrides
	}) as AiTask;

const ONLINE_ONLY = { [NO_QUEUE_HEADER]: '1', [IDEMPOTENCY_KEY_HEADER]: expect.any(String) };

beforeEach(async () => {
	vi.clearAllMocks();
	await db.outbox.clear();
	outbox.reset();
	vi.stubGlobal('navigator', { onLine: true });
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response('{"ok":true}'))
	);
	mockApi.GET.mockResolvedValue({ data: { tasks: [task()], total: 1 } });
	await aiTaskService.refresh();
	mockApi.GET.mockClear();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('aiTaskService.acceptProposal', () => {
	test('posts the body, replaces the task and refreshes the diary on 200', async () => {
		mockApi.GET.mockResolvedValue({ data: { tasks: [task()], total: 1 } });
		await aiTaskService.refresh();
		const completed = task({ status: 'completed', processedByKind: 'claude' });
		mockApi.POST.mockResolvedValue({
			data: { task: completed },
			response: new Response(null, { status: 200 })
		});

		const result = await aiTaskService.acceptProposal('t1', { itemIds: ['a'] });

		expect(result).toBe('logged');
		expect(mockApi.POST).toHaveBeenCalledWith('/api/ai-tasks/{id}/proposal/accept', {
			params: { path: { id: 't1' } },
			body: { itemIds: ['a'] },
			headers: ONLINE_ONLY
		});
		expect(aiTaskService.tasks[0].status).toBe('completed');
		expect(entryService.refresh).toHaveBeenCalledWith('2026-10-12');
	});

	test('sends the no-queue header so offline never parks the write', async () => {
		mockApi.POST.mockResolvedValue({
			data: { task: task() },
			response: new Response(null, { status: 200 })
		});
		await aiTaskService.acceptProposal('t1', { itemIds: ['a', 'b'] });
		expect(mockApi.POST.mock.calls[0][1].headers).toEqual(ONLINE_ONLY);
		expect(mockApi.POST.mock.calls[0][1].body).toEqual({ itemIds: ['a', 'b'] });
	});

	test.each([409, 404, 400])('refreshes the list and reports a conflict on %i', async (status) => {
		mockApi.POST.mockResolvedValue({
			error: { error: 'nope' },
			response: new Response(null, { status })
		});
		mockApi.GET.mockResolvedValue({ data: { tasks: [task()], total: 1 } });

		const result = await aiTaskService.acceptProposal('t1', { itemIds: ['a'] });

		expect(result).toBe('conflict');
		expect(Sentry.captureException).not.toHaveBeenCalled();
		expect(Sentry.addBreadcrumb).toHaveBeenCalled();
		expect(mockApi.GET).toHaveBeenCalledWith('/api/ai-tasks', expect.anything());
	});

	test('waits out an outage, shows the meal as logged meanwhile and sends the same request again', async () => {
		mockApi.POST.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		expect(await aiTaskService.acceptProposal('t1', { itemIds: ['a'] })).toBe('waiting');
		expect(aiTaskService.tasks[0].status).toBe('completed');
		expect(aiTaskService.isChangeWaiting('t1')).toBe(true);
		expect(entryService.refresh).not.toHaveBeenCalled();

		mockApi.POST.mockResolvedValueOnce({
			error: undefined,
			response: new Response(null, { status: 502 })
		});
		await outbox.retryNow();
		mockApi.POST.mockResolvedValue({
			data: { task: task({ status: 'completed' }) },
			response: new Response(null, { status: 200 })
		});
		await outbox.retryNow();
		expect(aiTaskService.isChangeWaiting('t1')).toBe(false);
		expect(aiTaskService.tasks[0].status).toBe('completed');
		expect(entryService.refresh).toHaveBeenCalledWith('2026-10-12');
		const keys = mockApi.POST.mock.calls.map(([, init]) => init.headers[IDEMPOTENCY_KEY_HEADER]);
		expect(keys).toHaveLength(3);
		expect(new Set(keys).size).toBe(1);
		expect(Sentry.captureException).not.toHaveBeenCalled();
	});

	test('offline waits without sending a request', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		expect(await aiTaskService.acceptProposal('t1', { itemIds: ['a'] })).toBe('waiting');
		expect(mockApi.POST).not.toHaveBeenCalled();
		expect(await db.outbox.count()).toBe(1);
	});

	test('a server error is reported once and tried again', async () => {
		mockApi.POST.mockResolvedValue({
			error: { error: 'boom' },
			response: new Response(null, { status: 500 })
		});
		expect(await aiTaskService.acceptProposal('t1', { itemIds: ['a'] })).toBe('waiting');
		await outbox.retryNow();
		expect(Sentry.captureException).toHaveBeenCalledOnce();
		expect(mockApi.POST).toHaveBeenCalledTimes(2);
	});

	test('a proposal answered on another device meanwhile stands, and the user is told', async () => {
		clearSyncConflicts();
		vi.stubGlobal('navigator', { onLine: false });
		await aiTaskService.acceptProposal('t1', { itemIds: ['a'] });
		vi.stubGlobal('navigator', { onLine: true });
		mockApi.POST.mockResolvedValue({
			error: { error: 'nope' },
			response: new Response(null, { status: 409 })
		});
		mockApi.GET.mockResolvedValue({
			data: { tasks: [task({ status: 'dismissed' })], total: 1 }
		});
		await outbox.retryNow();
		await vi.waitFor(() => expect(aiTaskService.tasks[0].status).toBe('dismissed'));
		await vi.waitFor(async () => expect(await db.outbox.count()).toBe(0));
		expect(getSyncState().conflicts).toHaveLength(1);
	});
});

describe('aiTaskService.updateStatus', () => {
	test('replaces the task on success', async () => {
		mockApi.GET.mockResolvedValue({ data: { tasks: [task()], total: 1 } });
		await aiTaskService.refresh();
		mockApi.PATCH.mockResolvedValue({
			data: { task: task({ status: 'dismissed' }) },
			response: new Response(null, { status: 200 })
		});
		await aiTaskService.updateStatus('t1', 'dismissed');
		expect(aiTaskService.tasks[0].status).toBe('dismissed');
	});

	test('offline shows the change at once and sends it later', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		expect(await aiTaskService.updateStatus('t1', 'dismissed')).toBe('waiting');
		expect(mockApi.PATCH).not.toHaveBeenCalled();
		expect(aiTaskService.tasks[0].status).toBe('dismissed');
		vi.stubGlobal('navigator', { onLine: true });
		mockApi.PATCH.mockResolvedValue({
			data: { task: task({ status: 'dismissed' }) },
			response: new Response(null, { status: 200 })
		});
		await outbox.retryNow();
		expect(mockApi.PATCH).toHaveBeenCalledOnce();
		expect(outbox.items).toEqual([]);
	});

	test('sends the no-queue header', async () => {
		mockApi.PATCH.mockResolvedValue({
			data: { task: task({ status: 'dismissed' }) },
			response: new Response(null, { status: 200 })
		});
		await aiTaskService.updateStatus('t1', 'dismissed');
		expect(mockApi.PATCH.mock.calls[0][1].headers).toEqual(ONLINE_ONLY);
	});

	test('without room on the device to wait it fails', async () => {
		const put = vi.spyOn(db.outbox, 'put').mockRejectedValue(new Error('QuotaExceededError'));
		mockApi.PATCH.mockRejectedValue(new TypeError('Failed to fetch'));
		await expect(aiTaskService.updateStatus('t1', 'dismissed')).rejects.toThrow('no_room');
		expect(aiTaskService.tasks[0].status).toBe('pending');
		expect(outbox.items).toEqual([]);
		put.mockRestore();
	});

	test('404 and 409 refresh the list and throw a conflict without reporting', async () => {
		mockApi.GET.mockResolvedValue({ data: { tasks: [task()], total: 1 } });
		mockApi.PATCH.mockResolvedValue({
			error: { error: 'gone' },
			response: new Response(null, { status: 409 })
		});
		await expect(aiTaskService.updateStatus('t1', 'dismissed')).rejects.toThrow('conflict');
		expect(mockApi.GET).toHaveBeenCalled();
		expect(Sentry.captureException).not.toHaveBeenCalled();
		expect(Sentry.addBreadcrumb).toHaveBeenCalled();
	});

	test('a refusal throws and leaves the task as it was', async () => {
		mockApi.PATCH.mockResolvedValue({
			error: { error: 'boom' },
			response: new Response(null, { status: 400 })
		});
		await expect(aiTaskService.updateStatus('t1', 'dismissed')).rejects.toThrow('update_failed');
		expect(aiTaskService.tasks[0].status).toBe('pending');
	});
});

describe('aiTaskService stale reads', () => {
	test('a list read that started before a local accept is dropped', async () => {
		mockApi.GET.mockResolvedValue({ data: { tasks: [task()], total: 1 } });
		await aiTaskService.refresh();
		let release: (value: unknown) => void = () => {};
		mockApi.GET.mockReturnValue(new Promise((resolve) => (release = resolve)));
		const stale = aiTaskService.refresh();
		mockApi.POST.mockResolvedValue({
			data: { task: task({ status: 'completed' }) },
			response: new Response(null, { status: 200 })
		});

		await aiTaskService.acceptProposal('t1', { itemIds: ['a'] });
		release({ data: { tasks: [task()], total: 1 } });
		await stale;

		expect(aiTaskService.tasks[0].status).toBe('completed');
	});

	test('a list read that started before a local dismiss is dropped', async () => {
		mockApi.GET.mockResolvedValue({ data: { tasks: [task()], total: 1 } });
		await aiTaskService.refresh();
		let release: (value: unknown) => void = () => {};
		mockApi.GET.mockReturnValue(new Promise((resolve) => (release = resolve)));
		const stale = aiTaskService.refresh();
		mockApi.PATCH.mockResolvedValue({
			data: { task: task({ status: 'dismissed' }) },
			response: new Response(null, { status: 200 })
		});

		await aiTaskService.updateStatus('t1', 'dismissed');
		release({ data: { tasks: [task()], total: 1 } });
		await stale;

		expect(aiTaskService.tasks[0].status).toBe('dismissed');
	});
});

describe('aiTaskService.poll', () => {
	test('never overlaps and breadcrumbs failures instead of reporting them', async () => {
		let release: (value: unknown) => void = () => {};
		mockApi.GET.mockReturnValue(new Promise((resolve) => (release = resolve)));

		const first = aiTaskService.poll();
		await aiTaskService.poll();
		expect(mockApi.GET).toHaveBeenCalledTimes(1);

		release({ data: { tasks: [task()], total: 1 } });
		await first;
		expect(Sentry.captureException).not.toHaveBeenCalled();

		mockApi.GET.mockRejectedValue(new TypeError('Failed to fetch'));
		await aiTaskService.poll();
		expect(Sentry.captureException).not.toHaveBeenCalled();
		expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
			expect.objectContaining({ category: 'ai-task', message: 'ai task poll failed' })
		);
	});

	test('acknowledges unread dismissals after the refresh', async () => {
		mockApi.GET.mockResolvedValue({
			data: { tasks: [task({ status: 'dismissed', acknowledgedAt: null })], total: 1 }
		});
		mockApi.POST.mockResolvedValue({ data: {}, response: new Response(null, { status: 200 }) });

		await aiTaskService.poll();

		expect(mockApi.POST).toHaveBeenCalledWith('/api/ai-tasks/acknowledge', {
			body: { ids: ['t1'] }
		});
	});
});

describe('aiTaskService delete and quiet acknowledge', () => {
	test('a list read that started before a local delete is dropped', async () => {
		mockApi.GET.mockResolvedValue({ data: { tasks: [task()], total: 1 } });
		await aiTaskService.refresh();
		let release: (value: unknown) => void = () => {};
		mockApi.GET.mockReturnValue(new Promise((resolve) => (release = resolve)));
		const stale = aiTaskService.refresh();
		mockApi.DELETE.mockResolvedValue({ response: new Response(null, { status: 200 }) });

		await aiTaskService.remove('t1');
		expect(mockApi.DELETE.mock.calls[0][1].headers).toEqual(ONLINE_ONLY);
		release({ data: { tasks: [task()], total: 1 }, response: new Response(null) });
		await stale;

		expect(aiTaskService.tasks).toHaveLength(0);
	});

	test('a delete waits without a connection, and a task already gone counts as deleted', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		await aiTaskService.remove('t1');
		expect(aiTaskService.tasks).toEqual([]);
		vi.stubGlobal('navigator', { onLine: true });
		mockApi.DELETE.mockResolvedValue({ response: new Response(null, { status: 404 }) });
		await outbox.retryNow();
		expect(outbox.items).toEqual([]);
		expect(aiTaskService.tasks).toEqual([]);
	});

	test('a failed poll acknowledge leaves a breadcrumb and no report', async () => {
		mockApi.GET.mockResolvedValue({
			data: { tasks: [task({ status: 'dismissed', acknowledgedAt: null })], total: 1 }
		});
		mockApi.POST.mockRejectedValue(new TypeError('Failed to fetch'));

		await aiTaskService.poll();

		expect(Sentry.captureException).not.toHaveBeenCalled();
		expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'ai task acknowledge failed' })
		);
	});
});
