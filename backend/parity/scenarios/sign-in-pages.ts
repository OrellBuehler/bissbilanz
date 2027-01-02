import { scenario } from '../lib/scenario';
import { cookies, cookieValue, page, perSide, JSON_TYPE, username } from '../lib/signin';
import { totp } from '../lib/authenticator';
import type { Side } from '../lib/config';

const PASSWORD = 'a long enough password';

scenario('the sign-in page knows the open sign-ins of the apps', async (t) => {
	const open = await t.req(null, 'GET', '/api/auth/mobile/login', {
		query: { state: 'the apps state', provider: 'local', code_challenge: 'c'.repeat(43) },
		replace: [[/app=[\w-]{43}/g, 'app=<random>']],
		status: 302
	});
	const hidden: [RegExp, string][] = [[/[\w-]{43}/g, '<43>']];
	const app = (side: Side) =>
		new URL(open[side].headers.get('location')!, 'http://parity.test').searchParams.get('app')!;
	const ticket = t.refOf({ ts: app('ts'), go: app('go') });
	for (const query of [`?app=${ticket}`, '?app=unknown', '?app=', '', '?app=unknown&app=2']) {
		await page(t, 'GET', `/api/auth/sign-in${query}`);
		for (const path of ['/login', '/de/login']) {
			await page(t, 'GET', `${path}${query}`, { replace: hidden });
		}
	}
	await page(t, 'GET', '/login?error=signup_closed');
	await page(t, 'GET', `/login/?app=${ticket}`, { replace: hidden });
});

scenario('the code page knows who is waiting', async (t) => {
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
	for (const cookie of [waiting, undefined, 'signin_2fa=unknown']) {
		await page(t, 'GET', '/api/auth/sign-in', { cookie });
	}
	for (const path of ['/login/verify', '/de/login/verify']) {
		await page(t, 'GET', path);
		await page(t, 'GET', `${path}?ticket=${ticket}`, { status: 302 });
		await page(t, 'HEAD', `${path}?ticket=unknown`, { status: 302 });
		await page(t, 'GET', `${path}?ticket=`);
	}
});

scenario(
	'the sign-in page of a server with passkeys and other ways in',
	async (t) => {
		await page(t, 'GET', '/api/auth/sign-in');
		await page(t, 'GET', '/api/auth/sign-in?app=unknown');
	},
	{
		profile: {
			name: 'every-sign-in',
			env: {
				PUBLIC_APP_URL: 'https://parity.test',
				LOCAL_ACCOUNTS_ENABLED: 'false',
				INFOMANIAK_CLIENT_ID: 'id',
				INFOMANIAK_CLIENT_SECRET: 'secret',
				INFOMANIAK_REDIRECT_URI: 'https://parity.test/cb',
				GOOGLE_CLIENT_ID: 'id',
				GOOGLE_CLIENT_SECRET: 'secret'
			}
		}
	}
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
