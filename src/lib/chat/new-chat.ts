import { goto } from '$lib/i18n';
import { chatService } from '$lib/services/chat-service.svelte';

/** Opens a chat that exists only here until its first message is sent. */
export function openNewChat(carryText?: string | null, options: { date?: string | null } = {}) {
	const id = chatService.startNewChat(carryText);
	const query = new URLSearchParams({ new: '1' });
	if (options.date) query.set('date', options.date);
	return goto(`/chat/${id}?${query.toString()}`);
}
