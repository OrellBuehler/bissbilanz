import { beforeEach, describe, expect, it, vi } from 'vitest';

const goto = vi.hoisted(() => vi.fn());
const startNewChat = vi.hoisted(() => vi.fn());

vi.mock('$lib/i18n', () => ({ goto }));
vi.mock('$lib/services/chat-service.svelte', () => ({ chatService: { startNewChat } }));

import { openNewChat } from '$lib/chat/new-chat';

describe('openNewChat', () => {
	beforeEach(() => {
		goto.mockReset();
		startNewChat.mockReset();
		startNewChat.mockReturnValue('11111111-1111-4111-8111-111111111111');
	});

	it('opens a fresh chat marked as new', async () => {
		await openNewChat();
		expect(startNewChat).toHaveBeenCalledWith(undefined);
		expect(goto).toHaveBeenCalledWith('/chat/11111111-1111-4111-8111-111111111111?new=1');
	});

	it('carries a question and the diary date along', async () => {
		await openNewChat('How many calories?', { date: '2026-12-01' });
		expect(startNewChat).toHaveBeenCalledWith('How many calories?');
		expect(goto).toHaveBeenCalledWith(
			'/chat/11111111-1111-4111-8111-111111111111?new=1&date=2026-12-01'
		);
	});
});
