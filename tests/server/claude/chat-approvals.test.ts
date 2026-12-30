import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../../helpers/mock-db';

const { db, queueResults, reset, getCalls } = createMockDB();
vi.mock('$lib/server/db', () => ({ getDB: () => db }));

const {
	CHAT_APPROVAL_KINDS,
	NO_CHAT_APPROVALS,
	approvalsContext,
	isPreApproved,
	loadChatApprovals
} = await import('$lib/server/claude/chat/approvals');
const { userPreferences } = await import('$lib/server/schema');

beforeEach(() => reset());

describe('chat approvals', () => {
	test('everything asks for a user without a preferences row', async () => {
		queueResults([[]]);
		expect(await loadChatApprovals('user-1')).toEqual(NO_CHAT_APPROVALS);
		expect(Object.values(NO_CHAT_APPROVALS)).toEqual([false, false, false, false, false, false]);
	});

	test('reads each kind from its own preferences column', async () => {
		queueResults([[{ ...NO_CHAT_APPROVALS, libraryChanges: true }]]);
		expect(await loadChatApprovals('user-1')).toEqual({
			...NO_CHAT_APPROVALS,
			libraryChanges: true
		});
		expect(getCalls().find((call) => call.method === 'select')!.args[0]).toEqual({
			all: userPreferences.chatAutoApproveAll,
			diaryDeletes: userPreferences.chatAutoApproveDiaryDeletes,
			libraryDeletes: userPreferences.chatAutoApproveLibraryDeletes,
			libraryChanges: userPreferences.chatAutoApproveLibraryChanges,
			bulkChanges: userPreferences.chatAutoApproveBulkChanges,
			preferences: userPreferences.chatAutoApprovePreferences
		});
	});

	test('a call runs without a card only when every kind it needs is approved, or everything is', () => {
		const diary = { ...NO_CHAT_APPROVALS, diaryDeletes: true };
		expect(isPreApproved(NO_CHAT_APPROVALS, ['diaryDeletes'])).toBe(false);
		expect(isPreApproved(diary, ['diaryDeletes'])).toBe(true);
		expect(isPreApproved(diary, ['libraryDeletes'])).toBe(false);
		expect(isPreApproved(diary, ['libraryDeletes', 'diaryDeletes'])).toBe(false);
		expect(
			isPreApproved({ ...diary, libraryDeletes: true }, ['libraryDeletes', 'diaryDeletes'])
		).toBe(true);
		expect(isPreApproved({ ...NO_CHAT_APPROVALS, all: true }, [...CHAT_APPROVAL_KINDS])).toBe(true);
	});

	test('the context line names what runs at once and is absent when everything asks', () => {
		expect(approvalsContext(NO_CHAT_APPROVALS)).toBeNull();
		const some = approvalsContext({ ...NO_CHAT_APPROVALS, diaryDeletes: true, bulkChanges: true })!;
		expect(some).toContain('deleting diary records');
		expect(some).toContain('copying a day');
		expect(some).not.toContain('merging');
		expect(some).not.toContain('every tool');
		expect(some).not.toContain('\n');
		const all = approvalsContext({ ...NO_CHAT_APPROVALS, all: true, diaryDeletes: true })!;
		expect(all).toContain('turned it off for every tool');
		expect(all).not.toContain('deleting diary records');
	});
});
