import { ChatApiError, ChatRefusedError } from './errors';
import { ChatStatus, type ChatCapability } from './types';

/**
 * Every line the chat has to say about how a run ended, why a request did not go through or why
 * the composer is off, mapped from the documented statuses, reasons and error codes
 * (docs/ai-chat.md §1, §4, §7, §8). Unknown codes fall back to the generic text of their status,
 * or to the server's own `error` message.
 */
export type ChatNoticeKind =
	| 'cut_off'
	| 'iteration_limit'
	| 'incomplete'
	| 'interrupted'
	| 'stopped'
	| 'action_expired'
	| 'unavailable'
	| 'not_configured'
	| 'disabled'
	| 'no_access'
	| 'user_budget_exhausted'
	| 'global_budget_exhausted'
	| 'budget_exhausted'
	| 'refusal'
	| 'conversation_too_long'
	| 'images_unsupported'
	| 'failed'
	| 'action_not_pending'
	| 'run_active'
	| 'invalid_image'
	| 'upload_quota'
	| 'photo_upload'
	| 'conversation_missing'
	| 'daily_limit'
	| 'rate_limited'
	| 'offline'
	| 'signed_out'
	| 'queue_full'
	| 'held_stopped'
	| 'held'
	| 'server';

export type ChatNotice = {
	kind: ChatNoticeKind;
	/** Seconds until a rate limit lifts, from `Retry-After`. */
	retryAfter?: number;
	/** The server's own words, for an error code this build does not know. */
	message?: string;
};

export const notice = (kind: ChatNoticeKind, extra: Omit<ChatNotice, 'kind'> = {}): ChatNotice => ({
	kind,
	...extra
});

/** "Start a new chat" is the way forward. */
export const offersNewChat = (value: ChatNotice): boolean =>
	value.kind === 'conversation_too_long' || value.kind === 'images_unsupported';

/** Sending the same again cannot work: the message goes back to the composer to be changed. */
export const returnsToComposer = (value: ChatNotice): boolean =>
	value.kind === 'upload_quota' || value.kind === 'invalid_image';

/**
 * The hint under an assistant message: null for a plain completion and for a run the user
 * replaced with a new message (docs/ai-chat.md §8).
 */
export function noticeForMessage(status: string, reason: string | null): ChatNotice | null {
	switch (status) {
		case ChatStatus.inProgress:
			return null;
		case ChatStatus.completed:
			if (reason == null) return null;
			if (reason === 'output_limit') return notice('cut_off');
			if (reason === 'iteration_limit') return notice('iteration_limit');
			return notice('incomplete');
		case ChatStatus.failed:
			switch (reason) {
				case 'not_configured':
				case 'disabled':
				case 'no_access':
					return notice('unavailable');
				case 'user_budget_exhausted':
				case 'global_budget_exhausted':
					return notice('budget_exhausted');
				case 'refusal':
					return notice('refusal');
				case 'conversation_too_long':
					return notice('conversation_too_long');
				case 'images_unsupported':
					return notice('images_unsupported');
				default:
					return notice('failed');
			}
		case ChatStatus.cancelled:
			if (reason === 'superseded') return null;
			return notice(reason === 'action_expired' ? 'action_expired' : 'stopped');
		default:
			return notice('interrupted');
	}
}

/** Why a queued message waits for the user (docs/ai-chat.md §4.1); null while it goes on by itself. */
export function noticeForHold(reason: string | null): ChatNotice | null {
	switch (reason) {
		case null:
			return null;
		case 'stopped':
			return notice('held_stopped');
		case 'chat_unavailable':
			return notice('unavailable');
		case 'budget_exhausted':
		case 'conversation_too_long':
			return notice(reason);
		default:
			return notice('held');
	}
}

/** Why the composer is off; null while chat is open, or while nothing is known. */
export function noticeForCapability(
	capability: ChatCapability | null | undefined
): ChatNotice | null {
	if (!capability || capability.available) return null;
	switch (capability.blockedReason) {
		case 'not_configured':
		case 'disabled':
		case 'no_access':
		case 'user_budget_exhausted':
		case 'global_budget_exhausted':
			return notice(capability.blockedReason);
		default:
			return notice('unavailable');
	}
}

const CODE_NOTICES: Record<string, ChatNoticeKind> = {
	budget_exhausted: 'budget_exhausted',
	chat_unavailable: 'unavailable',
	conversation_too_long: 'conversation_too_long',
	images_unsupported: 'images_unsupported',
	queue_full: 'queue_full',
	run_active: 'run_active',
	invalid_image: 'invalid_image',
	upload_quota_exceeded: 'upload_quota',
	conversation_not_found: 'conversation_missing',
	run_not_found: 'conversation_missing',
	action_not_found: 'action_not_pending',
	action_not_pending: 'action_not_pending',
	action_expired: 'action_expired',
	message_id_conflict: 'failed',
	conversation_exists: 'failed',
	run_not_active: 'failed'
};

/** A send, decision, cancel or read that did not go through. */
export function noticeForFailure(error: unknown): ChatNotice {
	if (error instanceof ChatApiError) return noticeForRejection(error);
	if (error instanceof ChatRefusedError) return error.notice;
	if (error instanceof Error && error.message === 'photo_upload_failed')
		return notice('photo_upload');
	if (error instanceof TypeError) return notice('offline');
	return notice('failed');
}

function noticeForRejection(error: ChatApiError): ChatNotice {
	const { code } = error;
	if (code === 'daily_limit_reached') {
		return notice('daily_limit', error.retryAfter == null ? {} : { retryAfter: error.retryAfter });
	}
	const known = code ? CODE_NOTICES[code] : undefined;
	if (known) return notice(known);
	switch (error.status) {
		case 401:
			return notice('signed_out');
		case 403:
			return notice('unavailable');
		case 404:
			return notice('conversation_missing');
		case 429:
			return notice(
				'rate_limited',
				error.retryAfter == null ? {} : { retryAfter: error.retryAfter }
			);
		default:
			return code && error.body?.error
				? notice('server', { message: error.body.error })
				: notice('failed');
	}
}
