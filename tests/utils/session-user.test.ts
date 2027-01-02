import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({ checkServer: vi.fn() }));
vi.mock('@sentry/sveltekit', () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn() }));
vi.mock('$lib/stores/server-health', () => ({ checkServer: h.checkServer }));

import { db } from '$lib/db';
import { rememberUser, sessionUser } from '$lib/stores/session-user';

const USER = { id: 'u1', email: null, name: 'Ada', avatarUrl: null };
const answers = (response: Response) => (async () => response) as unknown as typeof fetch;
const noServer = (() =>
	Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch;
const location = { href: '' };

beforeEach(async () => {
	vi.clearAllMocks();
	location.href = '';
	vi.stubGlobal('location', location);
	await db.snapshots.clear();
});

afterEach(() => vi.unstubAllGlobals());

describe('sessionUser', () => {
	test('is who the server says, and nobody after a 401', async () => {
		await rememberUser(USER);
		const other = { ...USER, id: 'u2' };
		expect(await sessionUser(answers(Response.json({ user: other })))).toEqual(other);
		expect(await sessionUser(answers(new Response('', { status: 401 })))).toBeNull();
		expect(h.checkServer).not.toHaveBeenCalled();
	});

	test.each([
		['no connection', noServer],
		['a proxy without a server', answers(new Response('', { status: 502 }))]
	])('is whoever was last with %s', async (_name, fetchMe) => {
		await rememberUser(USER);
		expect(await sessionUser(fetchMe)).toEqual(USER);
		expect(h.checkServer).toHaveBeenCalled();
	});

	test('is an error when this device knows nobody', async () => {
		await expect(sessionUser(noServer)).rejects.toMatchObject({ status: 503 });
		await expect(sessionUser(answers(new Response('', { status: 500 })))).rejects.toMatchObject({
			status: 500
		});
	});

	test('does not wait for a silent server, whose late answer still counts', async () => {
		await rememberUser(USER);
		let answer: (response: Response) => void = () => {};
		const late = (() =>
			new Promise<Response>((resolve) => (answer = resolve))) as unknown as typeof fetch;
		expect(await sessionUser(late)).toEqual(USER);
		answer(Response.json({ user: USER }));
		await new Promise((resolve) => setTimeout(resolve));
		expect(location.href).toBe('');

		expect(await sessionUser(late)).toEqual(USER);
		answer(new Response('', { status: 401 }));
		await vi.waitFor(() => expect(location.href).toBe('/login'));
	});
});
