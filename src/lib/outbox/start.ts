import { toast } from 'svelte-sonner';
import { goto } from '$lib/i18n';
import * as m from '$lib/paraglide/messages';
import { outbox } from './outbox.svelte';
import type { OutboxItem } from './types';

const loadAiTasks = () => import('$lib/services/ai-task-service.svelte');
const loadChat = () => import('$lib/services/chat-service.svelte');

outbox.loadWith('ai-task', loadAiTasks);
outbox.loadWith('ai-reply', loadAiTasks);
outbox.loadWith('ai-change', loadAiTasks);
outbox.loadWith('chat', loadChat);
outbox.loadWith('chat-change', loadChat);

/** Something the user sent a while ago did not go through: say so wherever they are now. */
outbox.onRefusedLate = ({ kind, payload }: OutboxItem) => {
	const isChat = kind === 'chat';
	const message = isChat
		? m.offline_chat_refused()
		: kind === 'ai-task'
			? m.offline_task_refused()
			: m.offline_reply_refused();
	const path = isChat
		? `/chat/${(payload as { conversationId: string }).conversationId}`
		: '/ai-tasks';
	toast.error(message, {
		action: { label: m.ai_tasks_notification_view(), onClick: () => void goto(path) }
	});
};

export const startOutbox = () => outbox.start();
