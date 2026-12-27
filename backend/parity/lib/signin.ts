import type { Side } from './config';
import { PUBLIC_ORIGIN } from './config';
import type { RequestOptions, Scenario, Step } from './scenario';

/** What the cookies and one-off secrets of a sign-in are replaced by before comparing. */
export const SECRETS: [RegExp, string][] = [
	[/\b(session|signin_2fa|oidc_state|oidc_nonce|oidc_verifier)=[\w-]+/g, '$1=<random>'],
	[/\b[A-HJKMNP-TV-Z2-9]{4}(-[A-HJKMNP-TV-Z2-9]{4}){3}\b/g, '<recovery code>'],
	[/\b[A-Z2-7]{32}\b/g, '<secret>'],
	[/\b(app|ticket)=[\w-]{43}/g, '$1=<random>'],
	[/\bcode=[\w-]{43}/g, 'code=<random>']
];

export const cookieValue = (step: Step, side: Side, name: string) => {
	for (const line of step[side].headers.getSetCookie()) {
		if (line.startsWith(`${name}=`)) return line.slice(name.length + 1).split(';')[0];
	}
	return '';
};

/** The cookies a step set, as the request header of each side. */
export const cookies = (t: Scenario, step: Step, ...names: string[]) => {
	const of = (side: Side) =>
		names.map((name) => `${name}=${cookieValue(step, side, name)}`).join('; ');
	return t.refOf({ ts: of('ts'), go: of('go') });
};

/** A request from the server's own pages, with the cookies given. */
export const page = (
	t: Scenario,
	method: string,
	path: string,
	options: RequestOptions & { cookie?: string; origin?: string } = {}
) => {
	const { cookie, origin, headers, ...rest } = options;
	return t.req(null, method, path, {
		replace: SECRETS,
		...rest,
		headers: {
			'sec-fetch-site': 'same-origin',
			origin: origin ?? PUBLIC_ORIGIN,
			...(cookie ? { cookie } : {}),
			...headers
		}
	});
};

/** A body built per side, for answers that depend on what that side sent. */
export const perSide = (make: (side: Side) => unknown) => {
	const bodies = { ts: JSON.stringify(make('ts')), go: JSON.stringify(make('go')) };
	return (side: Side) => bodies[side];
};

export const JSON_TYPE = { 'content-type': 'application/json' };

export const username = (t: Scenario, name = 'u') => `${name}${t.salt.slice(0, 10)}`;
