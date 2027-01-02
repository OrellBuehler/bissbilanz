import { stripLocale } from '$lib/utils/sentry-scrub';

/** Public pages, sign-in and endpoints: without a server there is nothing to show for them. */
const OUTSIDE_THE_APP = new Set([
	'_app',
	'.well-known',
	'account-deletion',
	'api',
	'app',
	'app-shell',
	'authorize',
	'embed',
	'help',
	'login',
	'oauth',
	'privacy',
	'support',
	'token',
	'uploads'
]);

/** Whether the app renders this page itself once it knows who is signed in. */
export function isAppPage(pathname: string): boolean {
	const [first] = stripLocale(pathname).split('/').filter(Boolean);
	return first !== undefined && !first.includes('.') && !OUTSIDE_THE_APP.has(first);
}

/** The installed app starts on the landing page, from where the server sends its user on. */
export const isStartPage = (pathname: string): boolean => stripLocale(pathname) === '/';
