import { describe, expect, it } from 'vitest';
import { approvalKinds, approvalStatusText, chatPossible } from '$lib/chat/approvals';

describe('approvalStatusText', () => {
	it('says how much runs without asking', () => {
		expect(approvalStatusText(undefined)).toBe('Asks first');
		expect(approvalStatusText({ chatAutoApproveAll: false })).toBe('Asks first');
		expect(
			approvalStatusText({ chatAutoApproveDiaryDeletes: true, chatAutoApproveBulkChanges: true })
		).toBe('2 of 5 on');
		expect(
			approvalStatusText({ chatAutoApproveAll: true, chatAutoApproveDiaryDeletes: true })
		).toBe('Approves everything');
	});

	it('has one switch per kind', () => {
		expect(new Set(approvalKinds().map((kind) => kind.key)).size).toBe(5);
		expect(new Set(approvalKinds().map((kind) => kind.label)).size).toBe(5);
	});
});

describe('chatPossible', () => {
	it('is true for a chat that is only paused or out of budget', () => {
		expect(chatPossible({ available: true, chat: { available: true } })).toBe(true);
		for (const blockedReason of ['disabled', 'user_budget_exhausted', 'something_new']) {
			expect(chatPossible({ available: false, chat: { available: false, blockedReason } })).toBe(
				true
			);
		}
	});

	it('is false without access or a configured model', () => {
		expect(chatPossible(undefined)).toBe(false);
		expect(chatPossible({ available: false })).toBe(false);
		for (const blockedReason of ['no_access', 'not_configured']) {
			expect(chatPossible({ available: false, chat: { available: false, blockedReason } })).toBe(
				false
			);
		}
	});

	it('falls back to the capability of a copy cached before the chat', () => {
		expect(chatPossible({ available: true })).toBe(true);
	});
});
