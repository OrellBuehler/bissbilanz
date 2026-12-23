import type { components } from '$lib/api/generated/schema';

type Schemas = components['schemas'];

export type ChatMessage = Schemas['ChatMessage'];
export type ChatMessagePart = Schemas['ChatMessagePart'];
export type ChatEvent = Schemas['ChatEvent'];
export type ChatRun = Schemas['ChatRun'];
export type ChatAction = Schemas['ChatAction'];
export type ChatChange = Schemas['ChatChange'];
export type ChatCapability = Schemas['ChatCapability'];
export type ChatConversation = Schemas['ChatConversation'];
export type ChatConversationList = Schemas['ChatConversationsResponse'];
export type ChatActionDecisionResult = Schemas['ChatActionDecisionResponse'];
export type ChatConversationListItem = Schemas['ChatConversationListItem'];
export type ChatConversationDetail = Schemas['ChatConversationDetailResponse'];
export type ChatEventsPage = Schemas['ChatEventsResponse'];
export type ChatMessageAccepted = Schemas['ChatMessageAcceptedResponse'];
export type ChatQueuedMessage = Schemas['ChatQueuedMessage'];
export type ChatMessageQueued = Schemas['ChatMessageQueuedResponse'];
export type ChatErrorBody = Schemas['ChatErrorResponse'];
export type ChatMessageContext = Schemas['ChatMessageContext'];

/** The open string vocabularies of docs/ai-chat.md: compared as plain strings, never closed unions. */
export const ChatEventType = {
	messageCreated: 'message_created',
	runStarted: 'run_started',
	runResumed: 'run_resumed',
	textDelta: 'text_delta',
	toolStarted: 'tool_started',
	toolFinished: 'tool_finished',
	actionRequired: 'action_required',
	actionResolved: 'action_resolved',
	messageCompleted: 'message_completed',
	runFinished: 'run_finished',
	error: 'error',
	messageQueued: 'message_queued',
	queueRemoved: 'queue_removed'
} as const;

export const ChatPartType = {
	text: 'text',
	image: 'image',
	tool: 'tool',
	action: 'action',
	gap: 'gap'
} as const;

export const ChatRole = { user: 'user', assistant: 'assistant' } as const;

export const ChatStatus = {
	queued: 'queued',
	running: 'running',
	awaitingConfirmation: 'awaiting_confirmation',
	inProgress: 'in_progress',
	completed: 'completed',
	failed: 'failed',
	cancelled: 'cancelled',
	interrupted: 'interrupted',
	toolRunning: 'running',
	toolOk: 'ok',
	toolError: 'error',
	actionPending: 'pending',
	actionApproved: 'approved',
	actionRejected: 'rejected',
	actionExpired: 'expired',
	actionCancelled: 'cancelled'
} as const;

export const ChatLimits = {
	maxTextLength: 4000,
	maxPhotosPerMessage: 5,
	maxPhotosPerConversation: 20,
	maxUserMessagesPerConversation: 40,
	maxQueuedMessages: 10,
	maxTitleLength: 120
} as const;

const ACTIVE_RUN: readonly string[] = [
	ChatStatus.queued,
	ChatStatus.running,
	ChatStatus.awaitingConfirmation
];

/** An unknown run status counts as final. */
export const isActiveRun = (status: string | null | undefined): boolean =>
	status != null && ACTIVE_RUN.includes(status);

/** A run that is working right now, as opposed to waiting for the user. */
export const isWorkingRun = (status: string | null | undefined): boolean =>
	status === ChatStatus.queued || status === ChatStatus.running;

export const isUserMessage = (message: ChatMessage): boolean => message.role === ChatRole.user;

export const textOf = (message: ChatMessage): string =>
	message.parts
		.filter((part) => part.type === ChatPartType.text)
		.map((part) => part.text ?? '')
		.join('\n');

export const isPhotoPart = (part: ChatMessagePart): boolean => part.type === ChatPartType.image;
