import * as m from '$lib/paraglide/messages';
import { shiftDate } from '$lib/utils/dates';
import { appLocale, dayLabel, shortDayLabel, timeLabel } from '$lib/utils/ledger-dates';
import type { ChatNotice, ChatNoticeKind } from './notices';
import { ChatLimits } from './types';

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;

/** "in 5 minutes" for a Retry-After in seconds, rounded up to the unit that reads best. */
export function relativeRetry(seconds: number): string {
	const formatter = new Intl.RelativeTimeFormat(appLocale(), { numeric: 'auto' });
	const wait = Math.max(1, Math.ceil(seconds));
	if (wait < SECONDS_PER_MINUTE) return formatter.format(wait, 'second');
	if (wait < SECONDS_PER_HOUR)
		return formatter.format(Math.ceil(wait / SECONDS_PER_MINUTE), 'minute');
	if (wait < SECONDS_PER_DAY) return formatter.format(Math.ceil(wait / SECONDS_PER_HOUR), 'hour');
	return formatter.format(Math.ceil(wait / SECONDS_PER_DAY), 'day');
}

const FIXED_TEXTS: Record<
	Exclude<ChatNoticeKind, 'daily_limit' | 'rate_limited' | 'server'>,
	() => string
> = {
	cut_off: () => m.chat_web_notice_cut_off(),
	iteration_limit: () => m.chat_web_notice_iteration_limit(),
	incomplete: () => m.chat_web_notice_incomplete(),
	interrupted: () => m.chat_web_notice_interrupted(),
	stopped: () => m.chat_web_notice_stopped(),
	action_expired: () => m.chat_web_notice_action_expired(),
	unavailable: () => m.chat_web_notice_unavailable(),
	not_configured: () => m.chat_web_notice_not_configured(),
	disabled: () => m.chat_web_notice_disabled(),
	no_access: () => m.chat_web_notice_no_access(),
	user_budget_exhausted: () => m.chat_web_notice_user_budget(),
	global_budget_exhausted: () => m.chat_web_notice_global_budget(),
	budget_exhausted: () => m.chat_web_notice_budget(),
	refusal: () => m.chat_web_notice_refusal(),
	conversation_too_long: () => m.chat_web_notice_too_long(),
	images_unsupported: () => m.chat_web_notice_images_unsupported(),
	failed: () => m.chat_web_notice_failed(),
	action_not_pending: () => m.chat_web_notice_action_not_pending(),
	run_active: () => m.chat_web_notice_run_active(),
	invalid_image: () => m.chat_web_notice_invalid_image(),
	upload_quota: () => m.chat_web_notice_upload_quota(),
	photo_upload: () => m.chat_web_notice_photo_upload(),
	conversation_missing: () => m.chat_web_notice_missing(),
	offline: () => m.chat_web_notice_offline(),
	signed_out: () => m.chat_web_notice_signed_out(),
	queue_full: () => m.chat_web_notice_queue_full({ count: ChatLimits.maxQueuedMessages }),
	held_stopped: () => m.chat_web_notice_held_stopped(),
	held: () => m.chat_web_not_sent()
};

/** The line shown for a notice, in the app language. */
export function noticeText(value: ChatNotice): string {
	switch (value.kind) {
		case 'daily_limit':
			return value.retryAfter == null
				? m.chat_web_notice_daily_limit()
				: m.chat_web_notice_daily_limit_retry({ when: relativeRetry(value.retryAfter) });
		case 'rate_limited':
			return value.retryAfter == null
				? m.chat_web_notice_rate_limited()
				: m.chat_web_notice_rate_limited_retry({ when: relativeRetry(value.retryAfter) });
		case 'server':
			return value.message || m.chat_web_notice_failed();
		default:
			return FIXED_TEXTS[value.kind]();
	}
}

/** Who receives the chat data, named in the first-use notice; generic when the server does not say. */
export function providerName(
	capability: { provider?: string; providers?: string[] } | null | undefined
): string {
	switch ((capability?.providers ?? [capability?.provider]).toSorted().join()) {
		case 'anthropic':
			return m.chat_web_privacy_provider_anthropic();
		case 'openrouter':
			return m.chat_web_privacy_provider_openrouter();
		case 'anthropic,openrouter':
			return m.chat_web_privacy_provider_both();
		default:
			return m.chat_web_privacy_provider_unknown();
	}
}

const localIso = (date: Date): string =>
	`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** The day a chat last had a message: "Today", "Yesterday", otherwise "Mon 30 Nov". */
export function conversationDay(instant: string): string {
	const when = new Date(instant);
	return Number.isNaN(when.getTime()) ? '' : dayLabel(localIso(when));
}

/** When a chat last had a message: the time today, "Yesterday", otherwise the day. */
export function conversationStamp(instant: string, now: Date = new Date()): string {
	const when = new Date(instant);
	if (Number.isNaN(when.getTime())) return '';
	const day = localIso(when);
	const todayIso = localIso(now);
	if (day === todayIso) return timeLabel(when);
	if (day === shiftDate(todayIso, -1)) return m.dashboard_yesterday();
	return shortDayLabel(day);
}
