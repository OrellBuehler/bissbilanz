// Run with `bun test`, for its module mocks:
// bun test --preload ./backend/tools/vectors/preload.ts ./backend/tools/vectors/images.ts
import { mock, test } from 'bun:test';
import { write } from './lib';

mock.module('node:dns/promises', () => ({
	lookup: async (host: string) => {
		if (host.startsWith('nxdomain.')) throw new Error(`getaddrinfo ENOTFOUND ${host}`);
		return [{ address: host.startsWith('private.') ? '10.0.0.7' : '93.184.216.34', family: 4 }];
	}
}));

type Answer = { status: number; headers: Record<string, string>; body: string };
const base64 = (bytes: number[]) => Buffer.from(bytes).toString('base64');
const png = base64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const image = (body = png, type = 'image/png'): Answer => ({
	status: 200,
	headers: { 'content-type': type },
	body
});
const redirect = (location?: string, status = 302): Answer => ({
	status,
	headers: location === undefined ? {} : { location },
	body: ''
});

const urls = [
	'',
	'nonsense',
	'/relative.png',
	'http://example.com/a.png',
	'ftp://example.com/a.png',
	'data:image/png;base64,AAAA',
	'https://user:pw@example.com/a.png',
	'https://user@example.com/a.png',
	'https://example.com:8443/a.png',
	'https://example.com:443/a.png',
	'https://93.184.216.34/a.png',
	'https://2130706433/a.png',
	'https://0x7f.1/a.png',
	'https://[::1]/a.png',
	'https://LOCALHOST/a.png',
	'https://a.localhost/a.png',
	'https://private.example.com/a.png',
	'https://nxdomain.example.com/a.png',
	'  HTTPS://Exa\tmple.com/ä b.png?q=1#frag  ',
	'https://bücher.example/a.png'
];

const cases: [string, number, Record<string, Answer>][] = urls.map((url) => [
	url,
	0,
	{ '*': image() }
]);
const at = 'https://example.com/start';
const one = (answer: Answer, limit = 0) => cases.push([at, limit, { '/start': answer }]);

for (const type of [
	'image/jpeg',
	'image/jpg',
	'IMAGE/WEBP; charset=x',
	' image/gif ',
	'image/svg+xml',
	'text/html',
	''
])
	one(image(png, type));
one({ status: 200, headers: {}, body: png });
for (const bytes of [
	[0xff, 0xd8, 0xff],
	[0xff, 0xd8],
	[...Buffer.from('GIF89a')],
	[...Buffer.from('GIF87a')],
	[...Buffer.from('GIF80a')],
	[...Buffer.from('RIFF0000WEBPVP8 ')],
	[...Buffer.from('RIFF0000WAVE')],
	[0x89, 0x50, 0x4e, 0x47],
	[]
])
	one(image(base64(bytes)));
one(image(), 11);
one(image(), 10);
one(image(), 3 * 1024 * 1024);
one({ ...image(), headers: { 'content-type': 'image/png', 'content-length': '999999999' } });
for (const status of [204, 304, 400, 404, 500]) one({ status, headers: {}, body: '' });
one(redirect());
one(redirect('', 301));
one(redirect('http://example.com/a.png'));
one(redirect('https://private.example.com/a.png', 307));
one(redirect('https://[bad', 308));
cases.push([at, 0, { '/start': redirect('/next'), '/next': image() }]);
cases.push([at, 0, { '/start': redirect('//other.example.com/next?x=1'), '/next': image() }]);
cases.push([
	at,
	0,
	{ '/start': redirect('a'), '/a': redirect('b'), '/b': redirect('c'), '/c': image() }
]);
cases.push([
	at,
	0,
	{
		'/start': redirect('a'),
		'/a': redirect('b'),
		'/b': redirect('c'),
		'/c': redirect('d'),
		'/d': image()
	}
]);

let routes: Record<string, Answer> = {};
let sent: string[] = [];
globalThis.fetch = (async (url: URL, init: RequestInit) => {
	const headers = init.headers as Record<string, string>;
	sent.push(`${headers.Host}${url.pathname}${url.search} ${headers.Accept}`);
	const answer = routes[url.pathname] ?? routes['*'];
	const body = [204, 304].includes(answer.status) ? null : Buffer.from(answer.body, 'base64');
	return new Response(body, { status: answer.status, headers: answer.headers });
}) as unknown as typeof fetch;

test('record', async () => {
	const { downloadImage } = await import('$lib/server/image-download');
	const download = [];
	for (const [url, limit, answers] of cases) {
		routes = answers;
		sent = [];
		const args = [url, limit, answers];
		try {
			const bytes = await downloadImage(url, limit || undefined);
			download.push({ args, result: { sent, image: Buffer.from(bytes).toString('base64') } });
		} catch (error) {
			download.push({ args, result: { sent, error: (error as Error).message } });
		}
	}
	write('images', { download });
});
