import { scenario } from '../lib/scenario';
import { cookies, cookieValue, page, perSide, JSON_TYPE, username } from '../lib/signin';
import { totp } from '../lib/authenticator';
import type { Side } from '../lib/config';

const PAGES = { profile: { name: 'sign-in-pages', pages: true } };
const PASSWORD = 'a long enough password';

scenario(
	'the sign-in page knows the open sign-ins of the apps',
	async (t) => {
		const open = await t.req(null, 'GET', '/api/auth/mobile/login', {
			query: { state: 'the apps state', provider: 'local', code_challenge: 'c'.repeat(43) },
			replace: [[/app=[\w-]{43}/g, 'app=<random>']],
			status: 302
		});
		const hidden: [RegExp, string][] = [[/[\w-]{43}/g, '<43>']];
		const app = (side: Side) =>
			new URL(open[side].headers.get('location')!, 'http://parity.test').searchParams.get('app')!;
		const ticket = t.refOf({ ts: app('ts'), go: app('go') });
		for (const path of ['/login', '/de/login', '/login/__data.json', '/de/login/__data.json']) {
			await page(t, 'GET', `${path}?app=${ticket}`, { replace: hidden });
			await page(t, 'GET', `${path}?app=unknown`);
			await page(t, 'GET', `${path}?app=`);
			await page(t, 'GET', path);
			await page(t, 'GET', `${path}?app=unknown`, {
				headers: { 'x-bissbilanz-app-sign-in': 'true' }
			});
		}
		await page(t, 'GET', '/login?error=signup_closed');
		await page(t, 'GET', `/login/?app=${ticket}`, { replace: hidden });
	},
	PAGES
);

scenario(
	'the code page knows who is waiting',
	async (t) => {
		const name = username(t);
		const body = JSON.stringify({ username: name, password: PASSWORD });
		const made = await page(t, 'POST', '/api/auth/local/register', {
			raw: body,
			headers: JSON_TYPE
		});
		const cookie = cookies(t, made, 'session');
		const setup = await page(t, 'POST', '/api/auth/security/totp', { cookie });
		await page(t, 'POST', '/api/auth/security/totp/enable', {
			cookie,
			raw: perSide((side) => ({ code: totp(setup[side].json.secret, -1) })),
			headers: JSON_TYPE
		});
		const held = await page(t, 'POST', '/api/auth/local/login', {
			raw: body,
			headers: JSON_TYPE
		});
		const waiting = cookies(t, held, 'signin_2fa');
		const ticket = t.refOf({
			ts: cookieValue(held, 'ts', 'signin_2fa'),
			go: cookieValue(held, 'go', 'signin_2fa')
		});
		for (const path of ['/login/verify', '/de/login/verify', '/login/verify/__data.json']) {
			await page(t, 'GET', path, { cookie: waiting });
			await page(t, 'GET', path);
			await page(t, 'GET', path, { cookie: 'signin_2fa=unknown' });
			await page(t, 'GET', path, { headers: { 'x-bissbilanz-second-factor': 'true' } });
			await page(t, 'GET', `${path}?ticket=${ticket}`);
			await page(t, 'GET', `${path}?ticket=unknown`);
		}
	},
	PAGES
);

scenario('the session made for tests', async (t) => {
	const made = await page(t, 'POST', '/api/auth/test-session');
	const me = await page(t, 'GET', '/api/auth/me', { cookie: cookies(t, made, 'session') });
	me.ref('user.id');
	await page(t, 'POST', '/api/auth/test-session');
	await page(t, 'GET', '/api/auth/test-session', { status: 405 });
});

scenario(
	'no session for tests outside test mode',
	async (t) => {
		await page(t, 'POST', '/api/auth/test-session', { status: 404 });
	},
	{ profile: { name: 'not-test-mode', env: { TEST_MODE: 'false' } }, refusals: true }
);
