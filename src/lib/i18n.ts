import { goto as kitGoto } from '$app/navigation';
import {
	baseLocale,
	getLocale,
	locales,
	localizeHref,
	deLocalizeUrl
} from '$lib/paraglide/runtime';

export { baseLocale, locales, getLocale, localizeHref, deLocalizeUrl };
export { setLocale } from '$lib/paraglide/runtime';

// Endpoints and files that live outside the localized pages.
const UNLOCALIZED = /^\/(api|uploads|\.well-known|_app|authorize|token)(\/|$|\?|#)/;
const FILE = /\.[a-z0-9]+$/i;

const hasLocalePrefix = (path: string) =>
	locales.some(
		(locale) => locale !== baseLocale && (path === `/${locale}` || path.startsWith(`/${locale}/`))
	);

/**
 * An app path in the active language: `/foods` becomes `/de/foods` while the
 * app is German. Paths that already carry a language, endpoints, files and
 * other origins are returned unchanged.
 */
export function localizedPath(href: string): string {
	if (!href.startsWith('/') || href.startsWith('//')) return href;
	if (getLocale() === baseLocale) return href;
	const path = href.split(/[?#]/)[0];
	if (hasLocalePrefix(path) || UNLOCALIZED.test(href) || FILE.test(path)) return href;
	return localizeHref(href);
}

/** `goto` that keeps the active language; every programmatic navigation uses it. */
export function goto(url: string | URL, opts?: Parameters<typeof kitGoto>[1]) {
	return kitGoto(typeof url === 'string' ? localizedPath(url) : url, opts);
}

/**
 * Keeps every internal link in the active language. Links are written as plain
 * paths (`/foods`) all over the app; on the way to being followed, preloaded,
 * opened in a new tab or copied, a link gets its language prefix. Runs before
 * SvelteKit's own handlers (capture phase on the document), so the router,
 * the preloader and the browser all see the localized href.
 */
export function installLocalizedLinks(): () => void {
	const events = [
		'click',
		'auxclick',
		'mousedown',
		'mouseover',
		'touchstart',
		'focusin',
		'contextmenu'
	] as const;
	const localize = (event: Event) => {
		// SVG <a> elements match too; `closest` keeps the nearest one.
		const anchor = (event.target as Element | null)?.closest?.('a[href]');
		if (!anchor) return;
		// `hreflang` marks a deliberate link to another language (the switcher).
		if (anchor.hasAttribute('hreflang') || anchor.hasAttribute('download')) return;
		const href = anchor.getAttribute('href');
		if (!href) return;
		const localized = localizedPath(href);
		if (localized !== href) anchor.setAttribute('href', localized);
	};
	for (const type of events) {
		document.addEventListener(type, localize, { capture: true, passive: true });
	}
	return () => {
		for (const type of events) document.removeEventListener(type, localize, { capture: true });
	};
}
