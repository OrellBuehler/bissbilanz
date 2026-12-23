import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/i18n', () => ({ getLocale: () => 'de' }));

import { chatContext } from '$lib/chat/context';

afterEach(() => {
	vi.restoreAllMocks();
});

describe('chatContext', () => {
	it('carries the open day, the device time zone and the app language', () => {
		vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(
			() => ({ resolvedOptions: () => ({ timeZone: 'Europe/Zurich' }) }) as Intl.DateTimeFormat
		);
		expect(chatContext('2026-12-18')).toEqual({
			date: '2026-12-18',
			timezone: 'Europe/Zurich',
			locale: 'de'
		});
	});

	it('leaves out a date that is not a day and a time zone that is too long or missing', () => {
		vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(
			() => ({ resolvedOptions: () => ({ timeZone: 'x'.repeat(65) }) }) as Intl.DateTimeFormat
		);
		expect(chatContext('yesterday')).toEqual({ locale: 'de' });
		expect(chatContext(null)).toEqual({ locale: 'de' });
		expect(chatContext(undefined)).toEqual({ locale: 'de' });
		vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(
			() => ({ resolvedOptions: () => ({ timeZone: '' }) }) as Intl.DateTimeFormat
		);
		expect(chatContext('2026-12-18')).toEqual({ date: '2026-12-18', locale: 'de' });
	});
});
