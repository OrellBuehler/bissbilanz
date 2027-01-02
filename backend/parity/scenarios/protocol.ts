import { connect } from 'node:net';
import { CLIENT_PLATFORMS } from '../../../src/lib/client-version';
import { PUBLIC_ORIGIN, SIDES } from '../lib/config';
import {
	scenario as anyScenario,
	type Definition,
	type RequestOptions,
	type Scenario,
	type User
} from '../lib/scenario';

/** These scenarios are about requests that go wrong. */
const scenario = (
	name: string,
	run: Definition['run'],
	options: Pick<Definition, 'profile'> = {}
) => anyScenario(name, run, { ...options, refusals: true });

const WEIGHT = { weightKg: 70, entryDate: '2026-04-01' };

const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const each = async (
	t: Scenario,
	user: User | null,
	method: string,
	path: string,
	cases: RequestOptions[]
) => {
	for (const options of cases) await t.req(user, method, path, options);
};

scenario('methods', async (t) => {
	const user = await t.user();
	for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'DELETE', 'POST', 'PROPFIND']) {
		for (const path of ['/api/weight', '/api/health', `/api/weight/${t.id('missing')}`]) {
			const body = ['PUT', 'PATCH', 'POST', 'DELETE'].includes(method) ? {} : undefined;
			await t.req(user, method, path, { body });
			await t.req(user, method, path, { body, as: 'session' });
			await t.req(null, method, path, { body });
		}
	}
});

scenario('paths', async (t) => {
	const user = await t.user();
	for (const path of [
		'/api/weight/',
		'/api/weight/?limit=1&x=%20',
		'/api/weight//',
		'/api//weight',
		'/api/%77eight',
		'/api/weight%2Flatest',
		'/api/weight/latest/',
		'/api/weight/%E4',
		'/api/Weight',
		'/de/api/weight',
		'/de/api/weight/',
		'/en/api/weight',
		'/api/weight?x-sveltekit-invalidated=1',
		'/api/weight?x-sveltekit-trailing-slash=1',
		'/api/weight?limit=1&limit=2',
		'/api/weight?limit=%zz',
		'/api/weight?limit=+1',
		'/api/weight?limit',
		'/api/health/',
		'/api/health?x=1'
	]) {
		await t.req(user, 'GET', path);
		await t.req(user, 'GET', path, { as: 'session' });
		await t.req(null, 'GET', path);
	}
	await t.req(user, 'POST', '/api/weight/', { body: WEIGHT });
	await t.req(user, 'DELETE', '/de/api/weight/latest');
});

scenario('pages', async (t) => {
	const user = await t.user();
	const everyone = async (path: string, options: RequestOptions = {}) => {
		await t.req(user, 'GET', path, { as: 'session', ...options });
		await t.req(null, 'GET', path, options);
		if (path !== '/sitemap.xml') await t.req(null, 'HEAD', path, options);
	};
	for (const path of [
		'/',
		'/de',
		'/de/',
		'/en',
		'/en/login',
		'/privacy',
		'/de/privacy',
		'/de/help',
		'/weight',
		'/de/weight',
		'/foods/1',
		'/login',
		'/de/login',
		'/privacy/',
		'/embed/recap',
		'/de/embed/recap',
		'/app-shell',
		'/de/app-shell',
		'/app',
		'/app/',
		'/app/foods?x=1',
		'/de/app/foods',
		'/sitemap.xml',
		'/login?z=1&a=x;y&b=%zz',
		'/authorize?b=2&a=1;z&c=%zz',
		'/api/nowhere'
	]) {
		await everyone(path);
	}
	// The TypeScript server sends the finished error page, the Go server lets the browser make it.
	for (const path of ['/today', '/nowhere', '/de/nowhere', '/privacy/nowhere']) {
		await everyone(path, { compare: () => [] });
	}
});

scenario('files of the build', async (t) => {
	for (const path of [
		'/robots.txt',
		'/favicon.svg',
		'/help/today-en.png',
		'/_app/version.json',
		'/_app/env.js'
	]) {
		for (const encoding of ['identity', 'br', 'gzip;q=0.5, br;q=0']) {
			const [ts, go] = await Promise.all(
				SIDES.map(async (side) => {
					const answer = await fetch(t.url(side) + path, {
						headers: { 'accept-encoding': encoding }
					});
					const again = await fetch(t.url(side) + path, {
						headers: {
							'accept-encoding': encoding,
							'if-none-match': answer.headers.get('etag') ?? ''
						}
					});
					const headers = ['content-type', 'content-encoding', 'cache-control'];
					return {
						status: [answer.status, again.status],
						headers: headers.map((name) => answer.headers.get(name)),
						// The names of the variables may be quoted.
						text: (await answer.text()).replace(/"(PUBLIC_\w+)":/g, '$1:')
					};
				})
			);
			t.same(`${path} ${encoding}`, ts, go);
		}
	}
});

scenario('who is asking', async (t) => {
	const user = await t.user();
	await t.addToken(user.id, `narrow-${t.salt}`, ['widgets:read']);
	await t.addToken(user.id, `none-${t.salt}`, []);
	await t.db.both(
		`INSERT INTO oauth_tokens (id, client_id, user_id, access_token_hash, expires_at, scopes, created_at, family_id)
		 VALUES ($1, 'bissbilanz-mobile', $2, encode(sha256($3::bytea), 'hex'), $5, '{mcp:access}', now(), $4)`,
		[t.id('expired'), user.id, `expired-${t.salt}`, t.id('expired family'), minutesFromNow(-60)]
	);
	const bearer = (token: string): RequestOptions => ({
		as: 'none',
		headers: { authorization: token }
	});
	await each(t, user, 'GET', '/api/weight', [
		bearer(`Bearer narrow-${t.salt}`),
		bearer(`Bearer none-${t.salt}`),
		bearer(`Bearer expired-${t.salt}`),
		bearer(`Bearer ${user.token} `),
		bearer(`bearer ${user.token}`),
		bearer(`Bearer  ${user.token}`),
		bearer('Bearer unknown'),
		bearer('Bearer '),
		bearer('Basic eDp5'),
		{ as: 'none', headers: { cookie: 'session=unknown' } },
		{ as: 'none', headers: { cookie: `a=1; session=${user.session}; b="2"` } },
		{ as: 'none', headers: { cookie: `session="${user.session}"` } },
		{ as: 'none', headers: { cookie: `session=${user.session}x; session=${user.session}` } },
		{
			as: 'none',
			headers: { cookie: 'session=unknown', authorization: `Bearer ${user.token}` },
			note: 'a stale cookie beside a good token'
		}
	]);
	await t.req(user, 'POST', '/api/weight', { ...bearer(`Bearer narrow-${t.salt}`), body: WEIGHT });
});

scenario('sessions near their end', async (t) => {
	const user = await t.user();
	for (const [name, minutes] of [
		['gone', -1],
		['soon', 60],
		['half', 60 * 24 * 3]
	] as const) {
		await t.db.both(
			`INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
			 VALUES ($1, $2, encode(sha256($3::bytea), 'hex'), $4, $5)`,
			[
				t.id(name),
				user.id,
				`${name}-${t.salt}`,
				minutesFromNow(minutes),
				minutesFromNow(-60 * 24 * 20)
			]
		);
		await t.req(user, 'GET', '/api/weight', {
			as: 'none',
			headers: { cookie: `session=${name}-${t.salt}` },
			note: name
		});
	}
});

scenario('cross-site requests', async (t) => {
	const user = await t.user();
	for (const method of ['POST', 'DELETE', 'GET']) {
		const path = method === 'DELETE' ? `/api/weight/${t.id('missing')}` : '/api/weight';
		const body = method === 'POST' ? WEIGHT : undefined;
		for (const headers of [
			{ 'sec-fetch-site': 'cross-site' },
			{ 'sec-fetch-site': 'same-site' },
			{ 'sec-fetch-site': 'none' },
			{ 'sec-fetch-site': '', origin: 'https://evil.example' },
			{ 'sec-fetch-site': '', origin: 'http://parity.test' },
			{ 'sec-fetch-site': '', origin: 'null' },
			{ 'sec-fetch-site': 'cross-site', origin: 'http://parity.test' },
			{ 'sec-fetch-site': 'same-origin', origin: 'https://evil.example' },
			{ 'sec-fetch-site': '', referer: 'https://evil.example/x' }
		] as Record<string, string>[]) {
			await t.req(user, method, path, { as: 'session', headers, body });
			await t.req(user, method, path, { headers, body });
		}
	}
	await t.req(user, 'POST', '/api/weight', {
		as: 'session',
		raw: 'weightKg=70&entryDate=2026-04-01',
		headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': '' }
	});
	await t.req(user, 'POST', '/api/weight', {
		raw: 'weightKg=70',
		headers: { 'content-type': 'text/plain' }
	});
});

scenario('bodies', async (t) => {
	const user = await t.user({ empty: true });
	const text = JSON.stringify(WEIGHT);
	for (const raw of [
		'',
		' ',
		'{',
		'{"weightKg":70,}',
		`\uFEFF${text}`,
		`${text} x`,
		`${text}\n`,
		'{"weightKg":70,"weightKg":71,"entryDate":"2026-04-01"}',
		'{"__proto__":{"weightKg":70},"entryDate":"2026-04-01"}',
		'{"weightKg":70,"entryDate":"2026-04-01","notes":"\\ud800"}',
		'{"weightKg":7e1,"entryDate":"2026-04-01"}',
		'{"weightKg":70,"entryDate":"2026-04-01","notes":"\t"}',
		'NaN',
		'"x"'
	]) {
		await t.req(user, 'POST', '/api/weight', { raw });
		await t.req(user, 'POST', '/api/weight', {
			raw,
			headers: { 'content-type': 'application/json' }
		});
	}
	await t.req(user, 'POST', '/api/weight', {
		raw: '{"weightKg":70,"entryDate":"2026-04-01","notes":"a\\u0000b"}',
		status: 500,
		note: 'PostgreSQL has no NUL in texts'
	});
	await t.req(user, 'POST', '/api/weight', { note: 'no body' });
	await t.req(user, 'POST', '/api/weight', {
		raw: new Uint8Array([0x7b, 0xff, 0x7d]),
		note: 'not UTF-8'
	});
	await t.req(user, 'POST', '/api/weight', {
		raw: `{"weightKg":70,"entryDate":"2026-04-01","notes":"${'x'.repeat(600_000)}"}`,
		note: 'long, but allowed'
	});
});

scenario(
	'too large bodies',
	async (t) => {
		const user = await t.user({ empty: true });
		const of = (length: number) => {
			const start = '{"weightKg":70,"entryDate":"2026-04-01","notes":"';
			return `${start}${'x'.repeat(length - start.length - 2)}"}`;
		};
		const chunked = (length: number) => () =>
			new ReadableStream({
				start(controller) {
					const bytes = new TextEncoder().encode(of(length));
					for (let i = 0; i < bytes.length; i += 500) controller.enqueue(bytes.slice(i, i + 500));
					controller.close();
				}
			});
		for (const length of [1023, 1024, 1025, 5000]) {
			await t.req(user, 'POST', '/api/weight', { raw: of(length), note: `${length} bytes` });
			await t.req(user, 'POST', '/api/weight', {
				raw: chunked(length),
				note: `${length} bytes, chunked`
			});
			await t.req(user, 'PUT', '/api/weight', { raw: of(length), note: `${length} bytes, PUT` });
			await t.req(null, 'POST', '/api/weight', { raw: of(length), note: `${length} bytes` });
		}
	},
	{ profile: { name: 'small bodies', env: { BODY_SIZE_LIMIT: '1K' } } }
);

scenario('error pages', async (t) => {
	const user = await t.user();
	for (const accept of [
		'text/html',
		'application/json',
		'*/*',
		'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
		'application/json, text/html;q=0.9',
		'text/*',
		'image/png',
		''
	]) {
		await t.req(user, 'POST', '/api/weight', { raw: '{', headers: { accept } });
		await t.req(user, 'PUT', '/api/weight', { body: {}, headers: { accept } });
	}
});

/** Signs out until the limit per address refuses it, naming the client in many ways. */
const signOuts = async (t: Scenario) => {
	const [proxy, near, far] = ['192.0.2.1', `${t.ip}:1`, `${t.ip}:2`];
	for (const forwarded of [
		near,
		`${far}, ${near}`,
		`${near}, ${proxy}`,
		`${far},${near} , ${proxy}`,
		` ,${near},, `,
		`${near},`,
		`\u00a0${near}\u00a0`,
		far,
		`${proxy}, ${far}`,
		`${far}, ${far}, ${near}`,
		', ,',
		''
	]) {
		for (let i = 0; i < 2; i++) {
			await t.req(null, 'POST', '/api/auth/logout', {
				headers: { origin: PUBLIC_ORIGIN, 'x-forwarded-for': forwarded },
				note: `${i} ${JSON.stringify(forwarded)}`
			});
		}
	}
};

scenario('client addresses', signOuts);
scenario('client addresses behind two proxies', signOuts, {
	profile: { name: 'two-proxies', env: { TRUSTED_PROXY_COUNT: '2' } }
});

scenario('app versions', async (t) => {
	const user = await t.user();
	for (const headers of [
		// Older than any minimum: differs when only one server knows a raised one.
		...CLIENT_PLATFORMS.map((platform) => ({
			'x-client-platform': platform,
			'x-client-version': '0.0.1'
		})),
		{ 'x-client-platform': 'ios', 'x-client-version': '1.0' },
		{ 'x-client-platform': 'ios', 'x-client-version': '99.0.0' },
		{ 'x-client-platform': 'ios', 'x-client-version': 'abc' },
		{ 'x-client-platform': 'windows', 'x-client-version': '1.0.0' },
		{ 'x-client-platform': 'web' },
		{ 'x-client-version': '1.0.0' },
		{ 'x-client-platform': 'android', 'x-client-version': '1.2.3-beta', 'x-client-build': '12' }
	] as Record<string, string>[]) {
		await t.req(user, 'GET', '/api/weight/latest', { headers });
		await t.req(user, 'POST', '/api/weight', { headers, body: WEIGHT });
	}
});

scenario('repeated writes', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const key = (name: string) => ({ 'idempotency-key': t.id(name) });
	const first = await t.req(user, 'POST', '/api/weight', { headers: key('a'), body: WEIGHT });
	await t.req(user, 'POST', '/api/weight', { headers: key('a'), body: WEIGHT, note: 'again' });
	await t.req(user, 'POST', '/api/weight', {
		headers: key('a'),
		body: { ...WEIGHT, weightKg: 71 },
		note: 'same key, other body'
	});
	await t.req(user, 'PATCH', `/api/weight/${first.ref('entry.id')}`, {
		headers: key('a'),
		body: { weightKg: 72 },
		note: 'same key, other route'
	});
	await t.req(other, 'POST', '/api/weight', { headers: key('a'), body: WEIGHT });
	await t.req(user, 'POST', '/api/weight', { headers: key('bad'), body: { weightKg: -1 } });
	await t.req(user, 'POST', '/api/weight', { headers: key('bad'), body: WEIGHT, note: 'retry' });
	await t.req(user, 'DELETE', `/api/weight/${first.ref('entry.id')}`, { headers: key('d') });
	await t.req(user, 'DELETE', `/api/weight/${first.ref('entry.id')}`, { headers: key('d') });
	for (const value of ['', 'short', 'x'.repeat(300), 'a b c d e f g h', 'ümlaut-12345678']) {
		await t.req(user, 'POST', '/api/weight', {
			headers: { 'idempotency-key': encodeURI(value) },
			body: WEIGHT
		});
	}
	await t.req(null, 'POST', '/api/weight', { headers: key('n'), body: WEIGHT });
	await t.req(user, 'GET', '/api/weight', { headers: key('g') });
	for (const at of ['2026-05-01T00:00:00Z', 'yesterday', '2999-01-01T00:00:00Z', '1770000000000']) {
		await t.req(user, 'POST', '/api/weight', {
			headers: { ...key(at), 'x-client-edited-at': at },
			body: WEIGHT
		});
	}
});

scenario('at the same time', async (t) => {
	const user = await t.user();
	const headers = { 'idempotency-key': t.id('race') };
	const answers = await Promise.all(
		SIDES.map(async (side) => {
			const url = `${t.url(side)}/api/weight`;
			const all = await Promise.all(
				Array.from({ length: 6 }, () =>
					fetch(url, {
						method: 'POST',
						headers: {
							...headers,
							authorization: `Bearer ${user.token}`,
							'content-type': 'application/json'
						},
						body: JSON.stringify(WEIGHT)
					})
				)
			);
			const rows = await t.db.sql[side].unsafe(
				`SELECT count(*)::int AS n FROM weight_entries WHERE user_id = $1 AND entry_date = $2`,
				[user.id, WEIGHT.entryDate]
			);
			return {
				rows: rows[0].n,
				statuses: [...new Set(all.map((r) => r.status))].filter((s) => s !== 503)
			};
		})
	);
	t.same('one row for one key', answers[0], answers[1]);
});

scenario('too many writes', async (t) => {
	const user = await t.user({ empty: true });
	const missing = `/api/weight/${t.id('missing')}`;
	const statuses = await Promise.all(
		SIDES.map(async (side) => {
			const seen: number[] = [];
			for (let i = 0; i < 400; i += 25) {
				const batch = await Promise.all(
					Array.from({ length: 25 }, () =>
						fetch(t.url(side) + missing, {
							method: 'DELETE',
							headers: { authorization: `Bearer ${user.token}` }
						})
					)
				);
				seen.push(...batch.map((r) => r.status));
			}
			return seen.filter((s) => s === 429).length;
		})
	);
	t.same('refused of 400', statuses[0], statuses[1]);
	await t.req(user, 'DELETE', missing, {
		replace: [[/^\d+$/, '<seconds>']],
		note: 'over the limit'
	});
	await t.req(user, 'GET', '/api/weight', { note: 'reads are not limited' });
});

const rawRequest = (url: string, text: string, timeoutMs = 3000) =>
	new Promise<string>((resolve, reject) => {
		const { hostname, port } = new URL(url);
		const socket = connect(Number(port), hostname, () => socket.write(text));
		let out = '';
		socket.setTimeout(timeoutMs, () => socket.end());
		socket.on('data', (chunk) => (out += chunk.toString('latin1')));
		socket.on('close', () => resolve(out));
		socket.on('error', reject);
	});

scenario('raw requests', async (t) => {
	const user = await t.user();
	const auth = `Authorization: Bearer ${user.token}\r\nConnection: close\r\n`;
	const body = JSON.stringify(WEIGHT);
	for (const text of [
		`GET /api/weight/latest HTTP/1.1\r\nHost: other.example\r\n${auth}\r\n`,
		`GET http://other.example/api/weight/latest HTTP/1.1\r\nHost: x\r\n${auth}\r\n`,
		`GET /api/../api/weight/latest HTTP/1.1\r\nHost: x\r\n${auth}\r\n`,
		`GET /api/weight/latest#x HTTP/1.1\r\nHost: x\r\n${auth}\r\n`,
		`GET /api/weight/./latest HTTP/1.1\r\nHost: x\r\n${auth}\r\n`,
		`POST /api/weight HTTP/1.1\r\nHost: x\r\n${auth}Transfer-Encoding: chunked\r\n\r\n${body.length.toString(16)}\r\n${body}\r\n0\r\n\r\n`,
		`GET /api/weight/latest HTTP/1.1\r\nHost: x\r\nX-Client-Platform: ios\r\nX-Client-Platform: ios\r\nX-Client-Version: 1.0.0\r\n${auth}\r\n`,
		`GET /api/weight/latest HTTP/1.1\r\nHost: x\r\nCookie: session=${user.session}\r\nCookie: a=b\r\nConnection: close\r\n\r\n`
	]) {
		const [ts, go] = await Promise.all(
			SIDES.map(async (side) => {
				const answer = await rawRequest(t.url(side), text);
				const [head, ...rest] = answer.split('\r\n\r\n');
				const [status, ...headers] = head.split('\r\n');
				return {
					status,
					headers: headers
						.map((h) => h.replace(/^[^:]+/, (name) => name.toLowerCase()))
						.filter(
							(h) => !/^(date|connection|keep-alive|transfer-encoding|content-length):/.test(h)
						)
						.sort(),
					body: rest.join('\r\n\r\n').replace(/^[0-9a-f]+\r\n|\r\n0\r\n(\r\n)?$/g, '')
				};
			})
		);
		t.same(text.slice(0, 70), ts, go);
	}
});

scenario(
	'stalled clients',
	async (t) => {
		const user = await t.user();
		const head = `POST /api/weight HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n`;
		const answers = await Promise.all(
			SIDES.map((side) =>
				Promise.all(
					[`${head}\r\n`, `${head}Authorization: Bearer ${user.token}\r\n\r\n{`].map(
						async (text) => {
							const started = performance.now();
							const answer = await rawRequest(t.url(side), text, 6000);
							return {
								status: answer.split('\r\n')[0],
								dropped: performance.now() - started < 5500
							};
						}
					)
				)
			)
		);
		t.same('without a token, and with one', answers[0], answers[1]);
	},
	{ profile: { name: 'short idle', env: { CONNECTION_IDLE_TIMEOUT: '2' } } }
);

scenario('a request head above the limit', async (t) => {
	const user = await t.user({ empty: true });
	for (const n of [15_000, 17_000, 100_000]) {
		const status = n > 15_000 ? 431 : 400;
		await t.req(user, 'DELETE', `/api/sleep/${'a'.repeat(n)}`, { status });
	}
	await t.req(user, 'GET', '/api/weight', {
		headers: { 'x-long': 'a'.repeat(17_000) },
		status: 431
	});
	const many = (n: number) =>
		Object.fromEntries(Array.from({ length: n }, (_, i) => [`x-${i}`, '1']));
	await t.req(user, 'GET', '/api/weight', { headers: many(150) });
	await t.req(user, 'GET', '/api/weight', { headers: many(250), status: 431 });
});

scenario('the next request after a body nobody read', async (t) => {
	const user = await t.user({ empty: true });
	const next = `GET /api/weight HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${user.token}\r\nConnection: close\r\n\r\n`;
	for (const size of [100_000, 300_000, 3_000_000]) {
		const chunk = 'x'.repeat(50_000);
		for (const [name, text] of [
			['length', `Content-Length: ${size}\r\n\r\n${'x'.repeat(size)}`],
			[
				'chunked',
				`Transfer-Encoding: chunked\r\n\r\n${`${chunk.length.toString(16)}\r\n${chunk}\r\n`.repeat(size / chunk.length)}0\r\n\r\n`
			]
		]) {
			const [ts, go] = await Promise.all(
				SIDES.map(async (side) =>
					(
						await rawRequest(
							t.url(side),
							`POST /api/weight HTTP/1.1\r\nHost: x\r\n${text}${next}`
						).catch((e) => String(e))
					).match(/HTTP\/1\.1 .*/g)
				)
			);
			t.same(`${name} ${size}`, ts, go);
		}
	}
});

scenario('the last request head that is taken, and the first that is not', async (t) => {
	const lines = 'GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n';
	const sized = (bytes: number, extra = '') => {
		const head = `${lines}${extra}X-Long: \r\n\r\n`;
		return head.replace('X-Long: ', `X-Long: ${'a'.repeat(bytes - head.length)}`);
	};
	const counted = (headers: number) =>
		`${lines}${Array.from({ length: headers - 2 }, (_, i) => `X-${i}: 1\r\n`).join('')}\r\n`;
	for (const [name, text] of [
		['16 KiB', sized(16_384)],
		['one byte more', sized(16_385)],
		['16 KiB with a pragma', sized(16_384, 'Pragma: no-cache\r\n')],
		['198 headers', counted(198)],
		['199 headers', counted(199)]
	]) {
		const [ts, go] = await Promise.all(
			SIDES.map(async (side) => {
				const answer = await rawRequest(t.url(side), text);
				const status = answer.split('\r\n')[0];
				return status.includes(' 431 ') ? answer : status;
			})
		);
		t.same(name, ts, go);
	}
});

scenario(
	'error reports with an unreadable setting',
	async (t) => {
		await t.req(null, 'GET', '/api/health');
	},
	{
		profile: {
			name: 'bad sentry dsn',
			env: { PUBLIC_SENTRY_DSN: 'nonsense', PUBLIC_SENTRY_ENVIRONMENT: 'parity' }
		}
	}
);

const headerLines = (answer: string) =>
	answer
		.split('\r\n\r\n')[0]
		.split('\r\n')
		.filter((h) => !/^(date|connection|keep-alive|transfer-encoding):/i.test(h))
		.map((h) => h.replace(/^[^:]+:/, (name) => name.toLowerCase()))
		.sort();

const OF_THE_FILE =
	/^(etag|last-modified|link|content-security-policy|content-length|cache-control|vary|x-sveltekit-page|x-robots-tag):/;

scenario('odd requests for pages', async (t) => {
	const user = await t.user();
	const cookie = `Cookie: session=${user.session}\r\n`;
	for (const [line, extra, body] of [
		['POST /privacy', '', 'a=1'],
		['PUT /weight', cookie, ''],
		['OPTIONS /login', '', ''],
		['PROPFIND /login', '', ''],
		['HEAD /privacy', '', ''],
		['HEAD /nowhere', '', ''],
		['GET /favicon.svg', 'Range: bytes=0-9\r\n', ''],
		['GET /privacy', 'Accept-Encoding: br\r\n', ''],
		['GET /app/weight?x=1', '', ''],
		['GET /weight', 'X-Forwarded-For: 1.2.3.4\r\n', '']
	]) {
		const length = body
			? `Content-Type: application/x-www-form-urlencoded\r\nContent-Length: ${body.length}\r\n`
			: '';
		const text = `${line} HTTP/1.1\r\nHost: parity.test\r\nConnection: close\r\n${extra}${length}\r\n${body}`;
		const [ts, go] = await Promise.all(
			SIDES.map(async (side) => {
				const answer = await rawRequest(t.url(side), text);
				// How a wrong method is refused is each server's own matter.
				if (answer.startsWith('HTTP/1.1 405 ')) return 'refused';
				return headerLines(answer)
					.filter((h) => !OF_THE_FILE.test(h))
					.map((h) => h.replace(/^(content-type: text\/html);.*/, '$1'));
			})
		);
		t.same(`${line} ${extra}`, ts, go);
	}
});
