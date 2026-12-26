import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const captureException = vi.fn();
vi.mock('@sentry/sveltekit', () => ({
	captureException: (...args: unknown[]) => captureException(...args)
}));

const data = new Map<string, string>();
const storage = { getItem: vi.fn(), setItem: vi.fn() };

const load = async () => {
	vi.resetModules();
	return import('$lib/stores/training-tab.svelte');
};

beforeEach(() => {
	data.clear();
	captureException.mockClear();
	storage.getItem.mockImplementation((key: string) => data.get(key) ?? null);
	storage.setItem.mockImplementation((key: string, value: string) => void data.set(key, value));
	vi.stubGlobal('localStorage', storage);
});

afterEach(() => vi.unstubAllGlobals());

describe('the tab that training takes', () => {
	test('is under More until one is chosen, and stays chosen after a reload', async () => {
		const first = await load();
		expect(first.getTrainingTab()).toBe('more');
		first.setTrainingTab('foods');
		expect(first.getTrainingTab()).toBe('foods');
		expect((await load()).getTrainingTab()).toBe('foods');
	});

	test('ignores a stored value that is no tab', async () => {
		(await load()).setTrainingTab('foods');
		const [key] = data.keys();
		data.set(key, 'settings');
		expect((await load()).getTrainingTab()).toBe('more');
	});

	test('works for this visit when the browser stores nothing', async () => {
		const refuse = () => {
			throw new DOMException('denied', 'SecurityError');
		};
		storage.getItem.mockImplementation(refuse);
		storage.setItem.mockImplementation(refuse);
		const tab = await load();
		tab.setTrainingTab('insights');
		expect(tab.getTrainingTab()).toBe('insights');
		expect(captureException).toHaveBeenCalledTimes(2);
	});
});
