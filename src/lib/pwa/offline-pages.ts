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

const DATA_SUFFIX = '/__data.json';

/** Pages whose first figures the server calculates, by the page whose data they share. */
const PAGES_WITH_DATA: Record<string, string> = {
	'/history': '/history',
	'/insights': '/insights',
	'/maintenance': '/maintenance',
	'/weight': '/weight',
	'/settings': '/settings',
	'/settings/reminders': '/settings',
	'/settings/security': '/settings'
};

/** Whether the app renders this page itself once it knows who is signed in. */
export function isAppPage(pathname: string): boolean {
	const [first] = stripLocale(pathname).split('/').filter(Boolean);
	return first !== undefined && !first.includes('.') && !OUTSIDE_THE_APP.has(first);
}

/** The installed app starts on the landing page, from where the server sends its user on. */
export const isStartPage = (pathname: string): boolean => stripLocale(pathname) === '/';

export const isPageData = (pathname: string): boolean =>
	pathname.endsWith(DATA_SUFFIX) && isAppPage(pathname);

/** What a copy of this page's data is kept under, or null for data that stays on the server. */
export const pageDataKey = (pathname: string): string | null =>
	PAGES_WITH_DATA[stripLocale(pathname).slice(0, -DATA_SUFFIX.length)] ?? null;

export const dataPaths = (): string[] =>
	[...new Set(Object.values(PAGES_WITH_DATA))].map((path) => `${path}${DATA_SUFFIX}`);

/** Whether an answer carries the data, and is not a redirect, an error or nothing new. */
export function carriesData(body: string): boolean {
	const [head] = body.split('\n', 1);
	const answer = JSON.parse(head) as { type?: string; nodes?: ({ type?: string } | null)[] };
	const types = (answer.nodes ?? []).map((node) => node?.type);
	return answer.type === 'data' && types.includes('data') && !types.includes('error');
}
