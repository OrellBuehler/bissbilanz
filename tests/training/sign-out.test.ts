import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { trainingItem, trainingSet } from '../helpers/training';

vi.mock('$lib/i18n', () => ({ localizedPath: (path: string) => path }));
vi.mock('@sentry/sveltekit', () => ({
	captureException: vi.fn(),
	captureMessage: vi.fn(),
	addBreadcrumb: vi.fn()
}));

const uploads = vi.fn<(body: string) => Response | Promise<Response>>();
const signedOut = vi.fn();
const data = new Map<string, string>();

beforeEach(() => {
	data.clear();
	uploads.mockReset();
	signedOut.mockReset();
	vi.stubGlobal('localStorage', {
		get length() {
			return data.size;
		},
		key: (i: number) => [...data.keys()][i] ?? null,
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => void data.set(key, value),
		removeItem: (key: string) => void data.delete(key)
	});
	vi.stubGlobal('window', { addEventListener: vi.fn(), location: { href: '' } });
	vi.stubGlobal('navigator', { onLine: true });
	vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = input instanceof Request ? input.url : String(input);
		if (url.includes('/api/auth/logout')) return signedOut();
		const body = input instanceof Request ? await input.text() : String(init?.body ?? '');
		if (url.includes('/api/training/sessions/')) return uploads(body);
		return Response.json({ sessions: [], exercises: [] });
	});
});

afterEach(() => vi.unstubAllGlobals());

const { db } = await import('$lib/db');
const { logout } = await import('$lib/stores/auth.svelte');
const store = await import('$lib/stores/workout.svelte');

const startWithOneSet = async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	store.loadWorkout('u1');
	await store.startWorkout({
		items: [trainingItem('i1', [trainingSet('a', { status: 'open', doneAt: null })])]
	});
	store.dispatchWorkout({ type: 'done', setId: 'a', needsWeight: true, effortPrompt: 'never' });
};

test('a running workout is sent, then nobody is asked', async () => {
	await startWithOneSet();
	uploads.mockImplementation(async () => {
		await new Promise((resolve) => setTimeout(resolve, 100));
		return Response.json({ session: null });
	});
	const confirm = vi.fn(async () => true);
	await logout(confirm);
	expect(uploads).toHaveBeenCalledTimes(1);
	expect(uploads.mock.calls[0][0]).toContain('"status":"done"');
	expect(confirm).not.toHaveBeenCalled();
	expect(signedOut).toHaveBeenCalledOnce();
});

test('a workout the server refused is only dropped when the user says so', async () => {
	await startWithOneSet();
	uploads.mockImplementation(() => Response.json({ error: 'Invalid' }, { status: 400 }));
	const confirm = vi.fn(async () => false);
	await logout(confirm);
	expect(confirm).toHaveBeenCalledOnce();
	expect(signedOut).not.toHaveBeenCalled();
	expect(store.getWorkout()).not.toBeNull();
});
