import { getLocale } from '$lib/i18n';
import { isValidIsoDate } from '$lib/utils/dates';
import type { ChatMessageContext } from './types';

const MAX_TIME_ZONE_LENGTH = 64;

/** What the assistant is told about the user's situation with every message (docs/ai-chat.md §4). */
export function chatContext(date: string | null | undefined): ChatMessageContext {
	const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	return {
		...(date && isValidIsoDate(date) ? { date } : {}),
		...(timezone && timezone.length <= MAX_TIME_ZONE_LENGTH ? { timezone } : {}),
		locale: getLocale()
	};
}
