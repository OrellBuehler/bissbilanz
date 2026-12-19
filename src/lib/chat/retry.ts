import {
	ChatLimits,
	ChatStatus,
	isActiveRun,
	isUserMessage,
	textOf,
	type ChatMessage,
	type ChatRun
} from './types';

/**
 * "Try again" on a failed answer. The server cannot run a failed turn again, and the same text
 * posted again would be a second copy of the question in the conversation (and in what the
 * assistant reads), its photos copied twice. So Try again asks in a message of its own: the
 * server kept the failed turn, the question, its photos and the steps that ran, and the
 * assistant picks up from there.
 *
 * Only an ending a second attempt can change offers it: a failure the server reports as an
 * error of its own (`api_error`, `internal_error`, a reason this build does not know) and an
 * interruption. A closed gate, a used-up budget, a refusal, a full chat and a model that cannot
 * read photos end the same way again.
 */
const FINAL_REASONS: readonly string[] = [
	'not_configured',
	'disabled',
	'no_access',
	'user_budget_exhausted',
	'global_budget_exhausted',
	'refusal',
	'conversation_too_long',
	'images_unsupported'
];

export const RETRY_PROMPTS: readonly string[] = [
	'Please try again.',
	'Bitte versuch es noch einmal.'
];

export const isRetryPrompt = (text: string): boolean => RETRY_PROMPTS.includes(text.trim());

export function isRetryable(status: string, reason: string | null): boolean {
	if (status === ChatStatus.interrupted) return true;
	return status === ChatStatus.failed && !FINAL_REASONS.includes(reason ?? '');
}

export type RetryContext = {
	isLast: boolean;
	run: ChatRun | null;
	hasPending: boolean;
	canSend: boolean;
	userMessages: number;
};

/** Only the last message of the chat offers it, while nothing runs or is on its way. */
export function offersRetry(message: ChatMessage, context: RetryContext): boolean {
	if (!context.isLast || !context.canSend || context.hasPending) return false;
	if (isActiveRun(context.run?.status) || isUserMessage(message)) return false;
	if (context.userMessages >= ChatLimits.maxUserMessagesPerConversation) return false;
	return isRetryable(message.status, message.reason);
}

/**
 * What a full chat hands to a new one: the text of the user's last message, or, when that is a
 * Try again, of the message it stood for. A question of photos alone hands over nothing, never
 * an older question that was already answered (its entries logged twice).
 */
export function questionOf(messages: readonly ChatMessage[]): string | null {
	for (const message of [...messages].reverse()) {
		if (!isUserMessage(message)) continue;
		const text = textOf(message);
		if (isRetryPrompt(text)) continue;
		return text === '' ? null : text;
	}
	return null;
}

/** `questionOf` for the answer that ended because the chat is full: up to the message its run answered. */
export function questionAnsweredBy(
	answer: ChatMessage | null,
	messages: readonly ChatMessage[]
): string | null {
	const asked = answer?.runId
		? messages.findLastIndex((message) => isUserMessage(message) && message.runId === answer.runId)
		: -1;
	return questionOf(asked === -1 ? messages : messages.slice(0, asked + 1));
}

/** The message "Try again" sends, in the app's language. */
export const retryPrompt = (locale: string): string =>
	locale.toLowerCase().startsWith('de') ? RETRY_PROMPTS[1] : RETRY_PROMPTS[0];
