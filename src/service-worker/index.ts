import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { asset, resolve } from '$app/paths';
import { self } from '$app/service-worker';
import { installOfflinePages, SHELLS } from './offline';
import './push.js';

const PRECACHED_EXTENSIONS = /\.(js|css|ico|png|svg|webp|woff2?|wasm|webmanifest)$/;

// The OCR worker, wasm core and language data are megabytes each and only
// needed when the label scanner is opened, so they are not precached. The
// landing page images are never shown inside the app, and the help center
// loads its pictures when a guide is opened.
const isPrecached = (path: string) =>
	PRECACHED_EXTENSIONS.test(path) &&
	!path.includes('ocr/') &&
	!path.includes('landing/') &&
	!path.includes('help/');

void self.skipWaiting();
clientsClaim();
installOfflinePages();

precacheAndRoute([
	// Build output is content-hashed, so the URL is its own revision.
	...immutable
		.filter(({ path }) => isPrecached(path))
		.map(({ path }) => ({ url: resolve(path), revision: null })),
	...assets
		.filter(({ path }) => isPrecached(path))
		.map(({ path }) => ({ url: asset(path), revision: version })),
	...Object.values(SHELLS).map((url) => ({ url, revision: version }))
]);
cleanupOutdatedCaches();
