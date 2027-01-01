import { afterEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({ values: new Map<string, unknown>() }));
vi.mock('$lib/db/snapshots', () => ({
	snapshots: {
		read: async (key: string) => h.values.get(key) ?? null,
		write: async (key: string, value: unknown) => void h.values.set(key, value)
	}
}));

import {
	carriesData,
	dataPaths,
	isAppPage,
	isPageData,
	isStartPage,
	pageDataKey
} from '$lib/pwa/offline-pages';
import { refreshPageCopies } from '$lib/pwa/page-copies';

describe('which pages open without the server', () => {
	test.each(['/home', '/de/home', '/chat/0b1c', '/foods', '/settings/security', '/de/weight/'])(
		'%s is a page of the app',
		(path) => expect(isAppPage(path)).toBe(true)
	);

	test.each([
		'/',
		'/de',
		'/de/',
		'/login',
		'/de/login/verify',
		'/privacy',
		'/help/offline',
		'/api/health',
		'/uploads/a.webp',
		'/embed/recap',
		'/app/foods',
		'/app-shell',
		'/sitemap.xml',
		'/manifest.webmanifest',
		'/.well-known/assetlinks.json'
	])('%s is not', (path) => expect(isAppPage(path)).toBe(false));

	test('the landing page in either language is where the installed app starts', () => {
		expect(['/', '/de', '/de/'].map(isStartPage)).toEqual([true, true, true]);
		expect(isStartPage('/home')).toBe(false);
	});
});

describe('the data of a page', () => {
	test('is kept once for both languages and for pages that share it', () => {
		expect(isPageData('/de/weight/__data.json')).toBe(true);
		expect(isPageData('/__data.json')).toBe(false);
		expect(isPageData('/login/__data.json')).toBe(false);
		expect(pageDataKey('/weight/__data.json')).toBe('/weight');
		expect(pageDataKey('/de/weight/__data.json')).toBe('/weight');
		expect(pageDataKey('/settings/security/__data.json')).toBe('/settings');
	});

	test('with a secret or for administrators stays on the server', () => {
		expect(pageDataKey('/settings/mcp/__data.json')).toBeNull();
		expect(pageDataKey('/admin/users/__data.json')).toBeNull();
	});

	test('is told from redirects, errors and answers with nothing in them', () => {
		const answer = (nodes: unknown[]) => JSON.stringify({ type: 'data', nodes });
		const data = { type: 'data', data: [] };
		expect(carriesData(answer([null, { type: 'skip' }, data]))).toBe(true);
		expect(carriesData(`${answer([data])}\n{"type":"chunk","id":1}`)).toBe(true);
		expect(carriesData(answer([null, { type: 'skip' }]))).toBe(false);
		expect(carriesData(answer([data, { type: 'error', error: {} }]))).toBe(false);
		expect(carriesData('{"type":"redirect","status":302,"location":"/login"}')).toBe(false);
	});
});

describe('refreshPageCopies', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		h.values.clear();
	});

	test('asks for every page once a day, and again after a failure', async () => {
		vi.stubGlobal('navigator', { onLine: true, serviceWorker: { controller: {} } });
		const asked = vi.fn(async (_path: string) => new Response('', { status: 502 }));
		vi.stubGlobal('fetch', asked);
		await refreshPageCopies();
		expect(asked).toHaveBeenCalledOnce();
		asked.mockClear();
		asked.mockImplementation(async () => new Response('{}'));
		await refreshPageCopies();
		await refreshPageCopies();
		expect(asked.mock.calls.map(([path]) => path)).toEqual(dataPaths());
	});

	test('does nothing where no service worker would keep them', async () => {
		vi.stubGlobal('navigator', { onLine: true, serviceWorker: { controller: null } });
		vi.stubGlobal('fetch', vi.fn());
		await refreshPageCopies();
		expect(fetch).not.toHaveBeenCalled();
	});
});
