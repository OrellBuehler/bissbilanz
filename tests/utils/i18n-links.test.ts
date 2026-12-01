import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

const runtime = await import('$lib/paraglide/runtime');
const { localizedPath } = await import('$lib/i18n');

const useLocale = (locale: 'en' | 'de') => runtime.overwriteGetLocale(() => locale);

afterEach(() => useLocale('en'));

describe('localizedPath', () => {
	test('adds the German prefix to app paths', () => {
		useLocale('de');
		expect(localizedPath('/foods')).toBe('/de/foods');
		expect(localizedPath('/foods/abc?tab=x#top')).toBe('/de/foods/abc?tab=x#top');
		expect(localizedPath('/')).toBe('/de/');
	});

	test('leaves English paths alone', () => {
		useLocale('en');
		expect(localizedPath('/foods')).toBe('/foods');
	});

	test('never prefixes twice, nor endpoints, files or other origins', () => {
		useLocale('de');
		expect(localizedPath('/de/foods')).toBe('/de/foods');
		expect(localizedPath('/de')).toBe('/de');
		expect(localizedPath('/api/auth/login?provider=x')).toBe('/api/auth/login?provider=x');
		expect(localizedPath('/uploads/a.webp')).toBe('/uploads/a.webp');
		expect(localizedPath('/manifest.webmanifest')).toBe('/manifest.webmanifest');
		expect(localizedPath('https://example.com/foods')).toBe('https://example.com/foods');
		expect(localizedPath('//example.com/foods')).toBe('//example.com/foods');
		expect(localizedPath('#main')).toBe('#main');
		expect(localizedPath('?range=7')).toBe('?range=7');
	});
});
