import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Handle } from '@sveltejs/kit/hooks';
import type { RequestEvent } from '@sveltejs/kit';
import { createMockEvent } from '../helpers/mock-request-event';

type ResolveOptions = NonNullable<Parameters<Parameters<Handle>[0]['resolve']>[1]>;

vi.mock('$app/env/public', () => ({ PUBLIC_SENTRY_DSN: '', PUBLIC_SENTRY_ENVIRONMENT: '' }));
vi.mock('@sveltejs/kit/hooks', () => {
	type Resolve = (event: RequestEvent, options?: ResolveOptions) => Promise<Response>;
	type Handler = (input: { event: RequestEvent; resolve: Resolve }) => Promise<Response>;
	return {
		sequence:
			(...handlers: Handler[]): Handler =>
			({ event, resolve }) => {
				const run = (
					index: number,
					current: RequestEvent,
					options?: ResolveOptions
				): Promise<Response> =>
					index === handlers.length
						? resolve(current, options)
						: handlers[index]({
								event: current,
								resolve: (next, own) => run(index + 1, next, own ?? options)
							});
				return run(0, event);
			}
	};
});
vi.mock('@sentry/sveltekit', async (importOriginal) => ({
	...(await importOriginal<typeof import('@sentry/sveltekit')>()),
	sentryHandle:
		() =>
		({
			event,
			resolve
		}: {
			event: RequestEvent;
			resolve: (e: RequestEvent) => Promise<Response>;
		}) =>
			resolve(event)
}));
vi.mock('$lib/server/db', () => ({
	getDB: () => ({}),
	runMigrations: async () => {},
	withDbRetry: <T>(fn: () => Promise<T>) => fn()
}));
vi.mock('$lib/server/session', () => ({
	getSessionWithUser: async () => null,
	getUserById: async () => null,
	cleanExpiredSessions: async () => {}
}));

const { handle } = await import('../../src/hooks.server');
const { config } = await import('$lib/server/env');

async function received(pathname: string) {
	const event = createMockEvent({
		method: 'POST',
		url: `http://localhost:5173${pathname}`,
		body: { calories: 1 }
	});
	Object.assign(event, { route: { id: pathname } });
	const sent = event.request;
	let request: Request | undefined;
	await handle({
		event,
		resolve: async (resolved) => {
			request = resolved.request;
			return new Response('{}');
		}
	});
	if (!request) throw new Error('the request reached no route');
	return { sent, request };
}

describe('the request a route gets', () => {
	const cloned: Request[] = [];

	beforeEach(() => {
		cloned.length = 0;
		const clone = Request.prototype.clone;
		vi.spyOn(Request.prototype, 'clone').mockImplementation(function (this: Request) {
			if (this.body) cloned.push(this);
			return clone.call(this) as Request;
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	test('is the one the server received, and its body was never cloned', async () => {
		const { sent, request } = await received('/api/entries');
		expect(request).toBe(sent);
		expect(cloned).toEqual([]);
		expect(await request.json()).toEqual({ calories: 1 });
	});

	test('has the path without the language prefix, and still its method and body', async () => {
		const { request } = await received('/de/login');
		expect(new URL(request.url).pathname).toBe('/login');
		expect(request.method).toBe('POST');
		expect(cloned).toEqual([]);
		expect(await request.json()).toEqual({ calories: 1 });
	});
});

describe('the page a visitor gets', () => {
	const own = config.app.url;

	afterEach(() => {
		config.app.url = own;
	});

	async function page(appUrl: string) {
		config.app.url = appUrl;
		const event = createMockEvent({ url: `${appUrl}/privacy` });
		Object.assign(event, { route: { id: '/privacy' } });
		let html: string | undefined;
		await handle({
			event,
			resolve: async (_event, options) => {
				html = await options?.transformPageChunk?.({
					html: '<html lang="%lang%"><!-- analytics --><script></script><!-- /analytics --></html>',
					done: true
				});
				return new Response(html);
			}
		});
		return html;
	}

	test('counts visits on the public site', async () => {
		expect(await page('https://bissbilanz.orellbuehler.ch')).toContain('<script>');
	});

	test('contains no tracker on a self-hosted server', async () => {
		expect(await page('https://food.example.com')).toBe('<html lang="en"></html>');
	});
});
