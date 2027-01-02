import { matchPrecache } from 'workbox-precaching';
import { resolve } from '$app/paths';
import { self } from '$app/service-worker';
import { isAppPage, isStartPage } from '$lib/pwa/offline-pages';

/**
 * Opens the app without the server. Every page of the app is the same empty document, in
 * which the client renders what the device has; the shell is the copy of it kept here.
 */
export const SHELLS = { en: resolve('/app-shell'), de: '/de/app-shell' };

/** The PUBLIC_ variables of the server. They change without a build, so its answer goes first. */
const ENV = '/_app/env.js';
const ENV_CACHE = 'app-env';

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

async function readEnv(event: FetchEvent): Promise<Response> {
	const cache = await caches.open(ENV_CACHE);
	const copy = await cache.match(ENV);
	const answer = await fromServer(event.request, copy !== undefined);
	if (!answer) return copy ?? Response.error();
	if (answer.ok) event.waitUntil(cache.put(ENV, answer.clone()));
	return answer;
}

export function installOfflinePages(): void {
	self.addEventListener('install', (event) => {
		event.waitUntil(caches.open(ENV_CACHE).then((cache) => cache.add(ENV)));
	});

	self.addEventListener('fetch', (event) => {
		const { request } = event;
		const url = new URL(request.url);
		if (request.method !== 'GET' || url.origin !== self.location.origin) return;
		if (url.pathname === ENV) event.respondWith(readEnv(event));
		else if (
			request.mode === 'navigate' &&
			(isStartPage(url.pathname) || isAppPage(url.pathname))
		) {
			event.respondWith(openPage(request, url));
		}
	});
}
