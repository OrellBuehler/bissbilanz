import { afterEach, describe, expect, test, vi } from 'vitest';

const kitGoto = vi.fn();
vi.mock('$app/navigation', () => ({ goto: (...args: unknown[]) => kitGoto(...args) }));

const runtime = await import('$lib/paraglide/runtime');
const { goto, installLocalizedLinks, localizedPath } = await import('$lib/i18n');

const useLocale = (locale: 'en' | 'de') => runtime.overwriteGetLocale(() => locale);

afterEach(() => {
	useLocale('en');
	kitGoto.mockReset();
	vi.unstubAllGlobals();
});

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

describe('goto', () => {
	test('keeps the language and passes the options on', async () => {
		useLocale('de');
		await goto('/weight', { replaceState: true });
		expect(kitGoto).toHaveBeenCalledWith('/de/weight', { replaceState: true });
		const url = new URL('https://example.com/x');
		await goto(url);
		expect(kitGoto).toHaveBeenLastCalledWith(url, undefined);
	});
});

describe('installLocalizedLinks', () => {
	type Listener = (event: Event) => void;

	const setup = () => {
		const listeners = new Map<string, Listener>();
		vi.stubGlobal('document', {
			addEventListener: (type: string, fn: Listener) => listeners.set(type, fn),
			removeEventListener: (type: string) => listeners.delete(type)
		});
		const uninstall = installLocalizedLinks();
		return { listeners, uninstall };
	};

	const anchor = (attributes: Record<string, string>) => {
		const attrs = new Map(Object.entries(attributes));
		const el = {
			getAttribute: (name: string) => attrs.get(name) ?? null,
			setAttribute: (name: string, value: string) => attrs.set(name, value),
			hasAttribute: (name: string) => attrs.has(name),
			closest: () => el
		};
		return el;
	};

	test('rewrites a link before it is followed, preloaded or copied', () => {
		useLocale('de');
		const { listeners, uninstall } = setup();
		expect([...listeners.keys()]).toEqual(
			expect.arrayContaining(['click', 'mouseover', 'touchstart', 'contextmenu', 'focusin'])
		);
		const link = anchor({ href: '/foods' });
		listeners.get('click')!({ target: link } as unknown as Event);
		expect(link.getAttribute('href')).toBe('/de/foods');
		uninstall();
		expect(listeners.size).toBe(0);
	});

	test('leaves language switches, downloads and plain targets alone', () => {
		useLocale('de');
		const { listeners } = setup();
		const switcher = anchor({ href: '/', hreflang: 'en' });
		const download = anchor({ href: '/export.csv', download: '' });
		listeners.get('click')!({ target: switcher } as unknown as Event);
		listeners.get('click')!({ target: download } as unknown as Event);
		listeners.get('click')!({ target: { closest: () => null } } as unknown as Event);
		listeners.get('click')!({ target: anchor({}) } as unknown as Event);
		expect(switcher.getAttribute('href')).toBe('/');
		expect(download.getAttribute('href')).toBe('/export.csv');
	});
});
