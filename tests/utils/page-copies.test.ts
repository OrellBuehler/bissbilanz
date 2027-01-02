import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
	values: new Map<string, unknown>(),
	pages: [{ renew: vi.fn() }, { renew: vi.fn() }]
}));
vi.mock('$lib/db/snapshots', () => ({
	snapshots: {
		read: async (key: string) => h.values.get(key) ?? null,
		write: async (key: string, value: unknown) => void h.values.set(key, value)
	}
}));
vi.mock('$lib/pwa/page-data', () => ({ pagesWithData: h.pages }));

import { refreshPageCopies } from '$lib/pwa/page-copies';

const asked = () => h.pages.map((page) => page.renew.mock.calls.length);

beforeEach(() => {
	h.pages.forEach((page) => page.renew.mockReset().mockResolvedValue(1));
});

afterEach(() => {
	vi.unstubAllGlobals();
	h.values.clear();
});

describe('refreshPageCopies', () => {
	test('asks for every page once a day, and again after a failure', async () => {
		vi.stubGlobal('navigator', { onLine: true, serviceWorker: { controller: {} } });
		h.pages[0].renew.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		await refreshPageCopies();
		expect(asked()).toEqual([1, 0]);
		await refreshPageCopies();
		await refreshPageCopies();
		expect(asked()).toEqual([2, 1]);
	});

	test('does nothing where no service worker would open the pages', async () => {
		vi.stubGlobal('navigator', { onLine: true, serviceWorker: { controller: null } });
		await refreshPageCopies();
		expect(asked()).toEqual([0, 0]);
	});
});
