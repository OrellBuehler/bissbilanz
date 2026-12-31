import { generateKeyPairSync, sign, constants, createHmac, type KeyObject } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { extractLocaleFromHeader } from '../../../src/lib/paraglide/runtime';
import { passwordProblem, hashPassword } from '../../../src/lib/server/local-auth/password';
import {
	base32Decode,
	base32Encode,
	matchTotp,
	totpCode,
	totpUri
} from '../../../src/lib/server/local-auth/totp';
import { verifyIdToken } from '../../../src/lib/server/oidc-jwt';
import { randomizer, record, write } from './lib';

const r = randomizer(7);
const chars = [
	...'abcABC019 .-_@!~\'"',
	'ä',
	'é',
	'é',
	'ﬁ',
	'Ⅻ',
	'ß',
	'İ',
	'Σ',
	' ',
	' ',
	'　',
	'😀',
	'\ud800',
	'\t',
	'\u0085',
	'﻿'
];
const text = (max: number) => r.list(max, () => r.pick(chars)).join('');

const passwords: [string, string?][] = [
	['password123'],
	['PassWord123'],
	['ｐａｓｓｗｏｒｄ１２３'],
	['aaaaaaaaaaaa'],
	['abababababab'],
	['abcabcabcabc'],
	['abcdabcdabcd'],
	['x'.repeat(9)],
	['😀😁😂🤣😃😄😅😆😉'],
	['😀😁😂🤣😃😄😅😆😉😊'],
	['abcd'.repeat(64)],
	['abcd'.repeat(64) + 'e'],
	['anna.meier123', 'Anna.Meier'],
	['anna.meier1234', 'anna.meier'],
	['my name is anna.meier', 'anna.meier'],
	['abcdefgh-İİ', 'ii'],
	['abcdefghijk', 'ab'],
	['abcdefghijk', '!'],
	...Array.from({ length: 200 }, (): [string, string?] => [
		text(14),
		r.chance(0.5) ? text(6) : undefined
	])
];

const secrets = ['GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 'JBSWY3DPEHPK3PXP', 'MZXW6YTBOI', 'AA', ''];
const times = [159_000, 1_111_111_109_000, 2_000_000_000_000, 90_000];
const codes: [string, number][] = [];
for (const secret of secrets)
	for (const now of times) codes.push([secret, Math.floor(now / 30000)]);
const matches: [string, string, number, number | null][] = [];
for (const secret of secrets.slice(0, 3)) {
	for (const now of times) {
		const current = Math.floor(now / 30000);
		for (let offset = -2; offset <= 2; offset++) {
			const code = totpCode(secret, current + offset);
			for (const last of [null, current - 2, current - 1, current, current + 1]) {
				matches.push([secret, code, now, last]);
			}
		}
		for (const code of ['', '12345', '1234567', 'abcdef', '１２３４５６', ' 123456', '123456\n']) {
			matches.push([secret, code, now, null]);
		}
	}
}

const headers = [
	'',
	'de',
	'DE-ch',
	'de-CH,de;q=0.9,en;q=0.8',
	'fr,de;q=0.5,en;q=0.5',
	'en;q=0,de',
	'en;q=0.000,de;q=0.001',
	'en;q=1.5,de;q=0.2',
	'en;q=abc,de',
	'en;Q=0.1,de;q=0.2',
	'en ; q = 0.1 , de;q=0.05',
	'en;level=1;q=0.1,de',
	'en;q="0.9",de',
	'en;x="a,de;b",fr',
	'en;x="a;q=0",de;q=0.5',
	'"de",en',
	'de;x="unclosed,en',
	'*,de;q=0.1',
	'de_CH,en;q=0.1',
	'-de,en',
	',,;,de',
	'en;q=1.000,de;q=1',
	'en;q=.5,de;q=0.4',
	'en;q=0.1234,de;q=0.01'
];
const bits = ['de', 'en', 'fr', '-CH', ';', 'q=', '0', '.', '5', '1', ',', ' ', '"', '\\', 'x='];
for (let i = 0; i < 1500; i++) headers.push(r.list(12, () => r.pick(bits)).join(''));

/* ID tokens */
// The second key is too small on purpose: both servers have to refuse it.
const [rsa, small] = [2048, 1024].map((modulusLength) =>
	generateKeyPairSync('rsa', { modulusLength })
);
const p256 = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' });
const p521 = generateKeyPairSync('ec', { namedCurve: 'P-521' });
const ed = generateKeyPairSync('ed25519');
type Pair = { publicKey: KeyObject; privateKey: KeyObject };
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const jwk = (pair: Pair, extra: Record<string, unknown> = {}) => ({
	...pair.publicKey.export({ format: 'jwk' }),
	...extra
});

const signature = (alg: string, pair: Pair, input: string) => {
	const data = Buffer.from(input);
	const bits = Number(alg.slice(2)) || 256;
	if (alg.startsWith('HS')) return createHmac('sha256', 'secret').update(data).digest();
	if (alg === 'EdDSA' || alg === 'Ed25519') return sign(null, data, pair.privateKey);
	const key = pair.privateKey;
	if (alg.startsWith('PS')) {
		return sign(`sha${bits}`, data, {
			key,
			padding: constants.RSA_PKCS1_PSS_PADDING,
			saltLength: bits / 8
		});
	}
	if (alg.startsWith('ES')) return sign(`sha${bits}`, data, { key, dsaEncoding: 'ieee-p1363' });
	return sign(`sha${bits}`, data, key);
};

const NOW = Math.floor(Date.now() / 1000);
const tokens: unknown[] = [];
let issuers = 0;

type Token = {
	alg?: string;
	pair?: Pair;
	header?: Record<string, unknown>;
	claims?: Record<string, unknown>;
	keys?: unknown;
	status?: number;
	body?: string;
	discovery?: string;
	token?: (made: string) => string;
};
const token = async (name: string, t: Token = {}) => {
	const issuer = `https://issuer-${++issuers}.vectors.example`;
	const alg = t.alg ?? 'RS256';
	const pair = t.pair ?? rsa;
	const header = { alg, ...t.header };
	const claims = { iss: issuer, aud: 'app', nonce: 'n', exp: NOW + 10 ** 9, ...t.claims };
	const input = `${b64(header)}.${b64(claims)}`;
	const made = `${input}.${signature(alg, pair, input).toString('base64url')}`;
	const compact = t.token ? t.token(made) : made;
	const discovery =
		t.discovery ?? JSON.stringify({ jwks_uri: `${issuer.replace('issuer', 'keys')}/keys` });
	const body = t.body ?? JSON.stringify({ keys: t.keys ?? [jwk(pair)] });
	const status = t.status ?? 200;
	globalThis.fetch = (async (url: unknown) =>
		String(url).includes('openid-configuration')
			? new Response(discovery)
			: new Response(body, { status })) as typeof fetch;
	let result: unknown;
	try {
		await verifyIdToken(compact, { issuer, audience: 'app', nonce: 'n' });
		result = 'ok';
	} catch (err) {
		result = String((err as { code?: unknown }).code).startsWith('ERR_J') ? 'jose' : 'error';
		if (process.env.VERBOSE) console.log(name, (err as Error).message);
	}
	if (process.env.VERBOSE) console.log(name, '=>', result);
	const packed = gzipSync(compact).toString('base64');
	tokens.push({ args: [packed, issuer, discovery, body, status, name], result });
};

const algorithms: [string, Pair][] = [
	['RS256', rsa],
	['RS384', rsa],
	['RS512', rsa],
	['PS256', rsa],
	['PS384', rsa],
	['PS512', rsa],
	['ES256', p256],
	['ES384', p384],
	['ES512', p521],
	['EdDSA', ed],
	['Ed25519', ed]
];
for (const [alg, pair] of algorithms) {
	await token(alg, { alg, pair });
	await token(`${alg} with its alg on the key`, { alg, pair, keys: [jwk(pair, { alg })] });
	await token(`${alg} bad signature`, {
		alg,
		pair,
		token: (made) => made.slice(0, made.lastIndexOf('.') + 1) + 'AAAA'
	});
	await token(`${alg} no signature`, {
		alg,
		pair,
		token: (made) => made.slice(0, made.lastIndexOf('.') + 1)
	});
}
await token('small rsa', { pair: small });
await token('hmac', { alg: 'HS256' });
await token('alg none', { header: { alg: 'none' } });
await token('alg number', { header: { alg: 5 } });
await token('rs with ec key', { alg: 'ES256', pair: p256, header: { alg: 'RS256' } });
await token('es384 with p256', { alg: 'ES384', pair: p256 });
const named = (kid: string) => jwk(rsa, { kid });
await token('kid', { header: { kid: 'b' }, keys: [named('a'), named('b')] });
await token('kid missing in set', { header: { kid: 'c' }, keys: [named('a')] });
await token('kid on key only', { keys: [named('a')] });
await token('kid on header only', { header: { kid: 'a' } });
await token('kid number', { header: { kid: 1 }, keys: [jwk(rsa, { kid: 1 })] });
await token('two matching keys', { keys: [jwk(rsa), jwk(rsa)] });
await token('no keys', { keys: [] });
for (const [name, extra] of Object.entries({
	'use sig': { use: 'sig' },
	'use enc': { use: 'enc' },
	'ops verify': { key_ops: ['verify'] },
	'ops sign': { key_ops: ['sign'] },
	'ops text': { key_ops: 'verify' },
	'ops twice': { key_ops: ['verify', 'verify'] },
	'ext text': { ext: 'yes' },
	'other alg': { alg: 'RS512' },
	'private part': { d: 'AQAB' },
	'bad n': { n: '!!' },
	'no e': { e: undefined },
	'padded n': { n: `${jwk(rsa).n}==` }
})) {
	await token(`key ${name}`, { keys: [jwk(rsa, extra)] });
}
for (const [alg, pair] of [
	['RS256', rsa],
	['ES256', p256],
	['EdDSA', ed]
] as const) {
	const whole = pair.privateKey.export({ format: 'jwk' });
	await token(`whole private key ${alg}`, { alg, pair, keys: [whole] });
	await token(`stray d ${alg}`, { alg, pair, keys: [jwk(pair, { d: 'AQAB' })] });
	await token(`empty d ${alg}`, { alg, pair, keys: [jwk(pair, { d: '' })] });
	await token(`number d ${alg}`, { alg, pair, keys: [jwk(pair, { d: 5 })] });
}
await token('ec point off the curve', {
	alg: 'ES256',
	pair: p256,
	keys: [jwk(p256, { x: jwk(p256).y })]
});
await token('crit b64', { header: { crit: ['b64'], b64: true } });
await token('crit b64 false', { header: { crit: ['b64'], b64: false } });
await token('crit other', { header: { crit: ['x'], x: 1 } });
await token('crit empty', { header: { crit: [] } });
await token('header not an object', { token: (made) => `W10${made.slice(made.indexOf('.'))}` });
await token('four parts', { token: (made) => `${made}.x` });
await token('spaces inside', { token: (made) => `${made.slice(0, 5)} ${made.slice(5)}` });
for (const [name, claims] of Object.entries({
	'audience list': { aud: ['x', 'app'] },
	'audience other': { aud: ['x'] },
	'audience number': { aud: 1 },
	'no issuer': { iss: undefined },
	'other issuer': { iss: 'https://evil.example' },
	'no expiry': { exp: undefined },
	expired: { exp: NOW - 10 },
	'expiry text': { exp: 'x' },
	'issued text': { iat: 'x' },
	'not yet': { nbf: NOW + 10 ** 6 },
	'was valid from': { nbf: NOW - 10 },
	'no nonce': { nonce: undefined },
	'other nonce': { nonce: 'm' }
})) {
	await token(`claim ${name}`, { claims });
}
await token('keys status 500', { status: 500 });
await token('keys redirect', { status: 302 });
await token('keys not json', { body: 'x' });
await token('keys a list', { body: '[]' });
await token('keys entry number', { body: '{"keys":[1]}' });
await token('discovery null', { discovery: 'null' });
await token('discovery text', { discovery: 'x' });
await token('discovery without keys', { discovery: '{}' });
await token('discovery bad address', { discovery: '{"jwks_uri":"nothing"}' });

write('signin', {
	problem: record(
		passwordProblem,
		passwords.map(([p, u]) => (u === undefined ? [p] : [p, u]) as [string, string?])
	),
	hashes: await Promise.all(
		['correct horse battery staple', 'ｆｕｌｌ ﬁgure é', '😀'.repeat(10), 'x'.repeat(300)].map(
			async (password) => ({
				args: [password, gzipSync(await hashPassword(password)).toString('base64')],
				result: true
			})
		)
	),
	base32: record(
		(t: string) => base32Encode(base32Decode(t)),
		[
			...secrets,
			'abc def\t234==',
			'a',
			'18',
			'ABC!',
			'mfr a﻿gg',
			'ab\u0085cd',
			...Array.from({ length: 100 }, () =>
				r.list(20, () => r.pick([...'ABCdef234567 =189', 'ı', 'ſ', ' ', '﻿', '\u0085'])).join('')
			)
		].map((t) => [t] as [string])
	),
	code: record(totpCode, codes),
	match: record(matchTotp, matches),
	uri: record(
		(secret: string, issuer: string, account: string) => totpUri({ secret, issuer, account }),
		[
			['ABC', 'bissbilanz.example', 'anna'],
			['ABC', 'localhost:4000', 'a b+c@d.e?f#g&h=i'],
			['ABC', "Ü 'quoted' (1)*~!", '😀%']
		]
	),
	locale: record(
		(header: string) =>
			extractLocaleFromHeader(
				new Request('http://x', { headers: { 'accept-language': header } })
			) ?? '',
		headers.map((h) => [h] as [string])
	),
	token: tokens
});
