import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as m from '$lib/paraglide/messages';

let locale = 'en';
vi.mock('$lib/paraglide/runtime', async (importOriginal) => ({
	...(await importOriginal<object>()),
	getLocale: () => locale
}));

const setLocale = (value: string) => {
	locale = value;
};

import { notice, type ChatNoticeKind } from '$lib/chat/notices';
import {
	conversationDay,
	conversationStamp,
	noticeText,
	providerName,
	relativeRetry
} from '$lib/chat/texts';

const KINDS: ChatNoticeKind[] = [
	'cut_off',
	'iteration_limit',
	'incomplete',
	'interrupted',
	'stopped',
	'action_expired',
	'unavailable',
	'not_configured',
	'disabled',
	'no_access',
	'user_budget_exhausted',
	'global_budget_exhausted',
	'budget_exhausted',
	'refusal',
	'conversation_too_long',
	'images_unsupported',
	'failed',
	'action_not_pending',
	'run_active',
	'invalid_image',
	'upload_quota',
	'photo_upload',
	'conversation_missing',
	'daily_limit',
	'rate_limited',
	'offline',
	'signed_out',
	'queue_full',
	'held_stopped',
	'held',
	'server'
];

describe('noticeText', () => {
	it.each(KINDS)('has a text for %s', (kind) => {
		expect(noticeText(notice(kind)).length).toBeGreaterThan(0);
	});

	it('names when a daily limit lifts', () => {
		setLocale('en');
		expect(noticeText(notice('daily_limit', { retryAfter: 1800 }))).toBe(
			m.chat_web_notice_daily_limit_retry({ when: 'in 30 minutes' }, { locale: 'en' })
		);
		expect(noticeText(notice('daily_limit'))).toBe(m.chat_web_notice_daily_limit());
	});

	it('names when a rate limit lifts', () => {
		setLocale('en');
		expect(noticeText(notice('rate_limited', { retryAfter: 20 }))).toContain('in 20 seconds');
		expect(noticeText(notice('rate_limited'))).toBe(m.chat_web_notice_rate_limited());
	});

	it('shows the server words for an unknown code', () => {
		expect(noticeText(notice('server', { message: 'Backend says no' }))).toBe('Backend says no');
		expect(noticeText(notice('server'))).toBe(m.chat_web_notice_failed());
	});
});

describe('relativeRetry', () => {
	it('rounds up to the unit that reads best', () => {
		setLocale('en');
		expect(relativeRetry(0)).toBe('in 1 second');
		expect(relativeRetry(59)).toBe('in 59 seconds');
		expect(relativeRetry(61)).toBe('in 2 minutes');
		expect(relativeRetry(3599)).toBe('in 60 minutes');
		expect(relativeRetry(3601)).toBe('in 2 hours');
		expect(relativeRetry(86399)).toBe('in 24 hours');
		expect(relativeRetry(90000)).toBe('in 2 days');
	});

	it('follows the app language', () => {
		setLocale('de');
		expect(relativeRetry(120)).toBe('in 2 Minuten');
		setLocale('en');
	});
});

describe('providerName', () => {
	it('names the documented providers and is generic otherwise', () => {
		setLocale('en');
		expect(providerName({ provider: 'anthropic' })).toBe('Anthropic (Claude)');
		expect(providerName({ provider: 'openrouter' })).toContain('OpenRouter');
		for (const capability of [undefined, null, {}, { provider: 'mistral' }]) {
			expect(providerName(capability)).toBe(m.chat_web_privacy_provider_unknown());
		}
	});

	it('names both providers of a chat with fallback models, in any order', () => {
		setLocale('en');
		const both = providerName({ providers: ['anthropic', 'openrouter'] });
		expect(both).toContain('Anthropic (Claude)');
		expect(both).toContain('OpenRouter');
		expect(providerName({ providers: ['openrouter', 'anthropic'] })).toBe(both);
		expect(providerName({ providers: ['anthropic', 'mistral'] })).toBe(
			m.chat_web_privacy_provider_unknown()
		);
	});
});

describe('conversationStamp', () => {
	const now = new Date(2026, 11, 19, 15, 30);

	it('shows the time for today', () => {
		setLocale('en');
		expect(conversationStamp(new Date(2026, 11, 19, 7, 5).toISOString(), now)).toBe('07:05');
	});

	it('names yesterday', () => {
		setLocale('en');
		expect(conversationStamp(new Date(2026, 11, 18, 23, 59).toISOString(), now)).toBe(
			m.dashboard_yesterday()
		);
	});

	it('shows the day for older chats', () => {
		setLocale('en');
		expect(conversationStamp(new Date(2026, 10, 30, 12, 0).toISOString(), now)).toBe('Mon 30 Nov');
	});

	it('shows nothing for a date it cannot read', () => {
		expect(conversationStamp('soon', now)).toBe('');
	});
});

describe('conversationDay', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 11, 19, 15, 30));
		setLocale('en');
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('names today and yesterday', () => {
		expect(conversationDay(new Date(2026, 11, 19, 7, 5).toISOString())).toBe(m.dashboard_today());
		expect(conversationDay(new Date(2026, 11, 18, 23, 59).toISOString())).toBe(
			m.dashboard_yesterday()
		);
	});

	it('shows the day for older chats', () => {
		expect(conversationDay(new Date(2026, 10, 30, 12, 0).toISOString())).toBe('Mon 30 Nov');
	});

	it('shows nothing for a date it cannot read', () => {
		expect(conversationDay('soon')).toBe('');
	});
});
