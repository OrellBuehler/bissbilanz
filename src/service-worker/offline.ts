import { matchPrecache } from 'workbox-precaching';
import { version } from '$app/env';
import { resolve } from '$app/paths';
import { self } from '$app/service-worker';
import {
	carriesData,
	isAppPage,
	isPageData,
	isStartPage,
	pageDataKey
} from '$lib/pwa/offline-pages';

/**
 * Opens the app without the server. The server renders its pages while it can be reached;
 * otherwise the browser gets the shell, in which the client renders the page from what the
 * device has. Data the server calculates for a page is kept from the last visit.
 */
export const SHELLS = { en: resolve('/app-shell'), de: '/de/app-shell' };

const DATA_CACHE_PREFIX = 'page-data-';
/** The data has the shape this build's pages expect, so it goes when the build does. */
const DATA_CACHE = `${DATA_CACHE_PREFIX}${version}`;
const PATIENCE_MS = 4_000;
/** A server that was silent a moment ago does not get that long again. */
const SHORT_PATIENCE_MS = 500;
const SILENCE_MS = 30_000;
const SERVER_DOWN = [502, 503, 504];

let silentUntil = 0;

const isGerman = (pathname: string) => pathname === '/de' || pathname.startsWith('/de/');

/** The server's answer, or null without one: no connection, nobody there, or not in time. */
async function fromServer(request: Request, impatient: boolean): Promise<Response | null> {
	const answer = fetch(request).then(
		(response) => {
			silentUntil = 0;
			return SERVER_DOWN.includes(response.status) ? null : response;
		},
		() => null
	);
	if (!impatient) return answer;
	const patience = Date.now() < silentUntil ? SHORT_PATIENCE_MS : PATIENCE_MS;
	const soon = await Promise.race([
		answer,
		new Promise<'silence'>((resolve) => setTimeout(() => resolve('silence'), patience))
	]);
	if (soon !== 'silence') return soon;
	silentUntil = Date.now() + SILENCE_MS;
	return null;
}

async function openPage(request: Request, url: URL): Promise<Response> {
	const german = isGerman(url.pathname);
	const shell = await matchPrecache(german ? SHELLS.de : SHELLS.en);
	const answer = await fromServer(request, shell !== undefined);
	if (answer) return answer;
	if (!shell) return Response.error();
	if (!isStartPage(url.pathname)) return shell;
	return Response.redirect(`${german ? '/de' : ''}/home${url.search}`, 302);
}

async function keepData(key: string, answer: Response): Promise<void> {
	const body = await answer.text();
	if (!carriesData(body)) return;
	const copy = new Response(body, {
		headers: { 'content-type': answer.headers.get('content-type') ?? 'application/json' }
	});
	await (await caches.open(DATA_CACHE)).put(key, copy);
}

async function readData(event: FetchEvent, url: URL): Promise<Response> {
	const key = pageDataKey(url.pathname);
	const copy = key && (await caches.match(key, { cacheName: DATA_CACHE }));
	const answer = await fromServer(event.request, Boolean(copy));
	if (answer) {
		if (key && answer.ok) event.waitUntil(keepData(key, answer.clone()));
		return answer;
	}
	return (
		copy ||
		Response.json(
			{ message: 'The server cannot be reached' },
			{ status: 503, headers: { 'Retry-After': '10' } }
		)
	);
}

export function installOfflinePages(): void {
	self.addEventListener('activate', (event) => {
		const dropOld = async () => {
			const names = await caches.keys();
			const old = names.filter((name) => name.startsWith(DATA_CACHE_PREFIX) && name !== DATA_CACHE);
			await Promise.all(old.map((name) => caches.delete(name)));
		};
		event.waitUntil(dropOld());
	});

	self.addEventListener('fetch', (event) => {
		const { request } = event;
		const url = new URL(request.url);
		if (request.method !== 'GET' || url.origin !== self.location.origin) return;
		if (request.mode === 'navigate') {
			if (isStartPage(url.pathname) || isAppPage(url.pathname)) {
				event.respondWith(openPage(request, url));
			}
		} else if (isPageData(url.pathname)) {
			event.respondWith(readData(event, url));
		}
	});
}
