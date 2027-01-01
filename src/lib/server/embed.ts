import { isEmbedPath } from '$lib/embed';
import { SITE_URL } from '$lib/seo';

export const embedPolicy = (policy: string): string =>
	policy
		.split(';')
		.map((directive) => directive.trim())
		.map((directive) => {
			const [name, ...sources] = directive.split(/\s+/);
			if (name === 'connect-src') return "connect-src 'self'";
			if (name === 'img-src') return "img-src 'self' data:";
			if (name === 'script-src' || name === 'frame-src') {
				const own = sources.filter((source) => !source.startsWith('https:'));
				return [name, ...(own.length ? own : ["'none'"])].join(' ');
			}
			return directive;
		})
		.filter(Boolean)
		.join('; ');

// Only the public site counts its visits: self-hosted and local servers report nothing.
export const countsVisits = (pathname: string, appUrl: string): boolean =>
	appUrl.replace(/\/+$/, '') === SITE_URL && !isEmbedPath(pathname);

const ANALYTICS_START = '<!-- analytics -->';
const ANALYTICS_END = '<!-- /analytics -->';

export const withoutAnalytics = (html: string): string => {
	const start = html.indexOf(ANALYTICS_START);
	const end = html.indexOf(ANALYTICS_END, start);
	return start < 0 || end < 0
		? html
		: html.slice(0, start) + html.slice(end + ANALYTICS_END.length);
};
