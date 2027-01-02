import type { RequestEvent } from '@sveltejs/kit';
import { localizeHref } from '$lib/paraglide/runtime';
import { setSecondFactorCookie } from './local-auth/sign-in';

/**
 * Where an address leads that is not shown itself. Pages load in the browser, so what only
 * the server can decide happens before one is sent. `path` comes without the language.
 */
export function pageRedirect(
	event: Pick<RequestEvent, 'url' | 'locals' | 'cookies' | 'request'>,
	path: string
): { status: 301 | 302; location: string } | null {
	if (event.request.method !== 'GET' && event.request.method !== 'HEAD') return null;
	if (path === '/' && event.locals.user) return { status: 302, location: localizeHref('/home') };
	// The app's pages were below /app; old bookmarks and installed web apps still go there.
	const moved = /^\/app(?:\/+(.*))?$/.exec(path);
	if (moved) return { status: 301, location: `/${moved[1] ?? ''}` };
	// The iOS app comes here from native Sign in with Apple, with the ticket in the link.
	const ticket = path === '/login/verify' && event.url.searchParams.get('ticket');
	if (ticket) {
		setSecondFactorCookie(event.cookies, ticket);
		return { status: 302, location: localizeHref('/login/verify') };
	}
	return null;
}
