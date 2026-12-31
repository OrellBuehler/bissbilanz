/**
 * What Bun's request.formData() makes of a body, for internal/web.
 *
 *   bun backend/tools/vectors/web.ts
 */
import { randomizer, write } from './lib';

const multipart = 'multipart/form-data; boundary=XX';
const part = (headers: string, data = 'x') => `--XX\r\n${headers}\r\n\r\n${data}\r\n`;
const end = '--XX--\r\n';
const disposition = (rest: string) => `Content-Disposition: ${rest}`;

const headers = [
	'form-data; name="a"',
	'form-data; name="a"; filename="f.png"',
	'form-data; name="a"; filename=""',
	'form-data; name="a"; filename="blob"',
	'form-data; filename="f.gif"; name=a',
	'form-data; name= "a"',
	'form-data; name ="a"',
	'form-data; name="a"; filename= "b.png"',
	'form-data; name="a"; filename ="b.png"',
	'form-data;name="a"',
	'form-data;\tname="a"',
	'form-data\t; name="a"',
	'\tform-data; name="a"',
	'form-data;;; name="a"',
	'form-data name="a"',
	'form-data',
	'Form-Data; NAME="a"; FILENAME="x.PnG"',
	'inline; name="a"',
	'form-data; foo=bar; name="a"',
	'form-data; foo="b;ar"; name="a"',
	'form-data; name="a',
	'form-data; name=a; filename=b',
	'form-data; name=a;',
	'form-data; name="a"; name="b"',
	'form-data; name="a" filename="b.png"',
	'form-data; name="a"x; filename="b.png"',
	'form-data; name=; filename="b.png"',
	'form-data; name="a"; filename=',
	'form-data; name="a"; filename',
	'form-data; name="a\\\\"; filename="b\\"; x.png"',
	'form-data; name="ima%22ge"; filename="ü🥐 a\\"b.png"',
	'form-data; name=""; filename="a.png"',
	"form-data; name='a'",
	'form-data; name="a\0b"',
	'form-data; name="\0a"',
	'form-data; name="a"; filename="x\0.png"',
	'form-data; name="a"; filename="x.png\0"',
	'form-data; name="a"; filename="\0x.png"',
	'form-data; name="a\0bcdefg"; filename="a\0bcdefgh"',
	'form-data; name="a\0bcdeé"; filename="a\0bcdé"'
].map(disposition);
const names = [
	'a.png',
	'a.jpg',
	'a.JPEG',
	'a.webp',
	'a.gif',
	'a.svg',
	'a.heic',
	'a.avif',
	'a.txt',
	'a.bin',
	'a.csv',
	'a.json',
	'a.zip',
	'a',
	'.png',
	'..png',
	'dir/.png',
	'/a.png',
	'a.png/',
	'a.b/c',
	'a\\b.png',
	'a.',
	'x. png',
	'x.png ',
	'x.abcd',
	'x.webmanifest'
];
const types = [
	'image/png',
	'IMAGE/PNG',
	' image/png ; a=b',
	';image/gif;\t',
	'text/plain',
	'nonsense',
	'',
	'   ',
	'image/é'
];

const bodies: [string, string][] = [];
const add = (body: string, type = multipart) => bodies.push([type, body]);
for (const h of headers) add(part(h) + end);
for (const name of names) add(part(disposition(`form-data; name="a"; filename="${name}"`)) + end);
for (const type of types) {
	for (const name of ['a', 'a.gif', 'a.bin']) {
		const line = disposition(`form-data; name="a"; filename="${name}"`);
		add(part(`Content-Type: ${type}\r\n${line}`) + end);
		add(part(`${line}\r\nContent-Type: ${type}`) + end);
	}
}
for (const head of [
	'\x89PNG\r\n\x1a\n',
	'\x89PNG',
	'\xff\xd8\xff',
	'\xff\xd8',
	'GIF89a',
	'GIF87a',
	'BM',
	'II*\x00',
	'MM\x00*',
	'RIFF1234WEBPVP8 ',
	'%PDF-1.4',
	'<svg/>'
]) {
	for (const name of ['a', 'a.abcd', 'a.txt', '']) {
		add(part(disposition(`form-data; name="a"; filename="${name}"`), head) + end);
	}
}
const a = disposition('form-data; name="a"');
const file = disposition('form-data; name="a"; filename="f"');
for (const body of [
	part(`content-type:image/webp\r\nContent-Type: image/gif\r\n${file}`) + end,
	part(`${file}\r\ngarbage`) + end,
	part(`${a}\r\ngarbage`) + end,
	part(`garbage\r\n${a}`) + end,
	part(`${a}\r\n${disposition('form-data; name="b"; filename="c.png"')}`) + end,
	part(`Content-Disposition : form-data; name="a"`) + end,
	part(` ${a}`) + end,
	part('Content-Type: image/png') + end,
	part(a, '\uFEFFabc') + end,
	part(a, 'abc\r\n') + end,
	part(a, 'a --XX b') + end,
	part(a, 'q--XX--r') + end,
	part(a, 'q--XX\r\nr') + end,
	part(a, 'q') + end + part(disposition('form-data; name="b"')) + end,
	part(a) + part(file) + end,
	'',
	'hello',
	end,
	'--XX--',
	part(a),
	part(a) + end + 'junk',
	'junk\r\n' + part(a) + end,
	`${a}\r\n\r\nz\r\n` + part(a) + end,
	part(a).replaceAll('\r\n', '\n') + end,
	`--XX\r\n${a}\r\nx\r\n` + end,
	`--XX\r\n\r\nx\r\n` + end,
	`--XX\r\n${a}\r\n\r\nabc` + end,
	`--XX\r\n${a}\r\n\r\nabc\n--XX--`,
	`--XX\r\n${a}\r\n\r\n` + end,
	`--XX\r\n` + part(a) + end,
	part(a) + `--XX\r\n` + end,
	part(a) + `--XX\r\nfoo\r\n` + end
]) {
	add(body);
}
const plain = part(a) + end;
for (const type of [
	'multipart/form-data',
	'multipart/form-data; boundary=',
	'multipart/form-data; BOUNDARY=XX',
	'Multipart/Form-Data; boundary="XX"',
	'multipart/form-data; boundary="XX',
	'multipart/form-data; boundary= XX',
	'multipart/form-data;boundary=XX; charset=utf-8',
	'multipart/form-data; charset=utf-8; boundary=XX',
	'x-multipart/form-data-x; boundary=XX',
	'multipart/mixed; boundary=XX',
	'application/json',
	''
]) {
	add(plain, type);
}
for (const n of [70, 71]) {
	const b = 'z'.repeat(n);
	add(`--${b}\r\n${a}\r\n\r\nx\r\n--${b}--`, `multipart/form-data; boundary=${b}`);
}
for (const type of [
	'application/x-www-form-urlencoded',
	'Application/X-WWW-Form-Urlencoded; charset=UTF-8',
	'xapplication/x-www-form-urlencodedy',
	'application/x-www-form-urlencoded; multipart/form-data; boundary=XX'
]) {
	for (const body of ['', 'a=1&b=x+y%20z&a=%F0%9F%A5%90&c', '\uFEFFa=1', '?a=1&?b=2', plain])
		add(body, type);
}

const r = randomizer(7);
const pieces = [
	'--XX',
	'--XX\r\n',
	'--XX--',
	'\r\n',
	'\r\n\r\n',
	'Content-Disposition: ',
	'Content-Type: ',
	'form-data;',
	' name=',
	' filename=',
	'"',
	';',
	'\\',
	':',
	'a',
	'.png',
	' '
];
for (let i = 0; i < 1500; i++) {
	const soup = Array.from({ length: r.int(12) }, () => r.pick(pieces)).join('');
	add(i % 2 ? soup + end : `--XX\r\nContent-Disposition: form-data;${soup}\r\n\r\nx\r\n` + end);
}

const parse = async ([type, body]: [string, string]) => {
	const bytes = Buffer.from(
		body,
		/[\x89\xff]/.test(body) && body.includes('--XX') && !body.includes('é') ? 'latin1' : 'utf8'
	);
	const args = [type, bytes.toString('base64')];
	try {
		const form = await new Response(bytes, { headers: { 'content-type': type } }).formData();
		const result = [];
		for (const [name, value] of form) {
			result.push(
				typeof value === 'string'
					? { name, text: value }
					: { name, file: value.name ?? '', type: value.type, content: await value.text() }
			);
		}
		return { args, result };
	} catch {
		return { args, error: 'the body is not form data' };
	}
};

write('web', { form: await Promise.all(bodies.map(parse)) });
