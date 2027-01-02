import { describe, expect, test } from 'vitest';
import { isAppPage, isStartPage } from '$lib/pwa/offline-pages';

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
