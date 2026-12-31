import { createHash } from 'node:crypto';
import {
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	unlinkSync,
	utimesSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { SIDES, WORK_DIR } from '../lib/config';
import { scenario, type Env, type Scenario, type Step, type User } from '../lib/scenario';
import { Server } from '../lib/servers';

/** Pixels with structure, so that resampling and colour conversion show in the bytes. */
const pixels = (width: number, height: number, channels: 1 | 2 | 3 | 4) => {
	const data = Buffer.alloc(width * height * channels);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			for (let c = 0; c < channels; c++) {
				data[(y * width + x) * channels + c] =
					c === 3 || (c === 1 && channels === 2)
						? (x * 2 + y) % 256
						: (x * (c + 3) + y * (7 - c) + (x % 13) * (y % 11) * (c + 1)) % 256;
			}
		}
	}
	return data;
};

const raw = (width: number, height: number, channels: 1 | 2 | 3 | 4 = 3) =>
	sharp(pixels(width, height, channels), {
		raw: { width, height, channels },
		limitInputPixels: false
	});

const frames = (count: number, width: number, height: number) => {
	const data = Buffer.concat(
		Array.from({ length: count }, (_, i) => pixels(width, height, 4).map((v) => (v + i * 90) % 256))
	);
	return sharp(data, {
		raw: { width, height: height * count, channels: 4, pageHeight: height }
	});
};

const bytes = (image: Sharp) => image.toBuffer();

let made: Promise<[string, Buffer][]> | undefined;

const build = async (): Promise<[string, Buffer][]> => {
	const jpeg = async (width: number, height: number) =>
		bytes(raw(width, height).jpeg({ quality: 90 }));
	const photo = await jpeg(1600, 1200);
	const png = await bytes(raw(900, 700).png());
	const list: [string, Buffer | Promise<Buffer>][] = [
		['photo.jpg', photo],
		['small.jpg', jpeg(300, 200)],
		['exact.jpg', jpeg(512, 512)],
		['wide.jpg', jpeg(1030, 512)],
		['tall.jpg', jpeg(513, 2051)],
		['double.jpg', jpeg(1024, 1025)],
		['times3.jpg', jpeg(1537, 1600)],
		['times4.jpg', jpeg(2300, 2100)],
		['times8.jpg', bytes(raw(4300, 4111).jpeg({ quality: 40 }))],
		['progressive.jpg', bytes(raw(1400, 1100).jpeg({ progressive: true }))],
		['full-chroma.jpg', bytes(raw(801, 603).jpeg({ chromaSubsampling: '4:4:4' }))],
		['grey.jpg', bytes(raw(700, 900, 1).toColourspace('b-w').jpeg())],
		['cmyk.jpg', bytes(raw(900, 600).toColourspace('cmyk').jpeg())],
		['cmyk-untagged.jpg', bytes(raw(900, 600).toColourspace('cmyk').keepMetadata().jpeg())],
		['p3.jpg', bytes(raw(1200, 800).withIccProfile('p3').jpeg())],
		['p3-small.jpg', bytes(raw(100, 80).withIccProfile('p3').jpeg())],
		['rotated.jpg', bytes(raw(900, 600).withMetadata({ orientation: 6 }).jpeg())],
		[
			'exif.jpg',
			bytes(
				raw(640, 480)
					.withExif({ IFD0: { Copyright: 'private', Make: 'x' } })
					.jpeg()
			)
		],
		['alpha.png', bytes(raw(800, 620, 4).png())],
		['alpha-small.png', bytes(raw(50, 40, 4).png())],
		['png.png', png],
		['palette.png', bytes(raw(800, 600).png({ palette: true, colours: 64 }))],
		['palette-alpha.png', bytes(raw(800, 600, 4).png({ palette: true }))],
		['interlaced.png', bytes(raw(700, 600).png({ progressive: true }))],
		['grey.png', bytes(raw(600, 700, 1).toColourspace('b-w').png())],
		['grey-alpha.png', bytes(raw(600, 700, 2).toColourspace('b-w').png())],
		['rgb16.png', bytes(raw(900, 600).toColourspace('rgb16').png())],
		['rgb16-alpha.png', bytes(raw(900, 600, 4).toColourspace('rgb16').png())],
		['rgb16-small.png', bytes(raw(90, 60).toColourspace('rgb16').png())],
		['rgb16-p3.png', bytes(raw(900, 600).toColourspace('rgb16').withIccProfile('p3').png())],
		['grey16.png', bytes(raw(600, 700, 1).toColourspace('grey16').png())],
		['p3.png', bytes(raw(900, 600, 4).withIccProfile('p3').png())],
		['rotated.png', bytes(raw(900, 600).withMetadata({ orientation: 8 }).png())],
		['still.gif', bytes(raw(700, 500).gif())],
		['animated.gif', bytes(frames(3, 600, 560).gif())],
		['animated-small.gif', bytes(frames(2, 60, 40).gif({ loop: 3, delay: [50, 80] }))],
		['photo.webp', bytes(raw(1600, 1100).webp())],
		['small.webp', bytes(raw(300, 200).webp({ lossless: true }))],
		['alpha.webp', bytes(raw(1300, 900, 4).webp())],
		['animated.webp', bytes(frames(3, 700, 600).webp())],
		['photo.tiff', bytes(raw(900, 700).tiff())],
		['photo.avif', bytes(raw(700, 600).avif({ effort: 1 }))],
		[
			'refused.svg',
			Buffer.from(
				'<svg xmlns="http://www.w3.org/2000/svg" width="900" height="700"><rect width="900" height="700" fill="#c33"/><circle cx="450" cy="350" r="200" fill="#36c" opacity="0.5"/></svg>'
			)
		],
		[
			'refused-namespace.svg',
			Buffer.from(
				'<?xml version="1.0"?>\n<!-- x -->\n<svg:svg xmlns:svg="http://www.w3.org/2000/svg" width="30" height="20"/>'
			)
		],
		['refused.ppm', Buffer.concat([Buffer.from('P6\n4 3\n255\n'), Buffer.alloc(36, 120)])],
		['refused-ascii.pgm', Buffer.from('P2\n2 2\n255\n0 50 100 150\n')],
		['refused.pfm', Buffer.concat([Buffer.from('Pf\n2 2\n-1.0\n'), Buffer.alloc(16)])],
		[
			'refused.hdr',
			Buffer.concat([
				Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 2\n'),
				Buffer.alloc(16, 128)
			])
		],
		[
			'refused.svgz',
			Buffer.from(Bun.gzipSync('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'))
		],
		['one.png', bytes(raw(1, 1).png())],
		['line.png', bytes(raw(1, 3000).png())],
		['flat.jpg', jpeg(3000, 1)],
		['limit.png', bytes(raw(5000, 5000, 1).toColourspace('b-w').png())],
		['too-many-pixels.png', bytes(raw(5001, 5000, 1).toColourspace('b-w').png())],
		['truncated.jpg', photo.subarray(0, photo.length >> 1)],
		['truncated-end.jpg', photo.subarray(0, photo.length - 2)],
		['truncated.png', png.subarray(0, png.length >> 1)],
		['header-only.png', png.subarray(0, 40)],
		['garbage.png', Buffer.concat([png.subarray(0, 8), Buffer.alloc(200, 7)])],
		['text.png', Buffer.from('this is not an image')],
		['empty.png', Buffer.alloc(0)],
		['png-named.jpg', png],
		['jpeg-named.webp', photo],
		['trailing.jpg', Buffer.concat([photo, Buffer.from('trailing bytes')])],
		['document.gif', Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF')]
	];
	return Promise.all(list.map(async ([name, data]) => [name, await data] as [string, Buffer]));
};

const form = (fields: Record<string, string | File | undefined>) => () => {
	const data = new FormData();
	for (const [name, value] of Object.entries(fields)) {
		if (value !== undefined) data.append(name, value);
	}
	return data;
};

const digest = (t: Scenario, side: 'ts' | 'go', url: unknown) => {
	if (typeof url !== 'string') return null;
	const path = join(t.uploads[side], url.slice('/uploads/'.length));
	if (!existsSync(path)) return 'missing';
	const data = readFileSync(path);
	return `${data.length} ${createHash('sha256').update(data).digest('hex')}`;
};

const upload = async (
	t: Scenario,
	user: User,
	name: string,
	data: Buffer | string,
	purpose?: string,
	status?: number
): Promise<Step> => {
	const step = await t.req(user, 'POST', '/api/images/upload', {
		raw: form({ image: new File([data], name), purpose }),
		status,
		note: `${name} ${purpose ?? ''}`
	});
	t.same(
		`stored bytes of ${name} ${purpose ?? ''}`,
		digest(t, 'ts', step.ts.json?.imageUrl),
		digest(t, 'go', step.go.json?.imageUrl)
	);
	return step;
};

for (const part of [0, 1, 2]) {
	scenario(`stored bytes of every kind of image, ${part + 1}`, async (t) => {
		const user = await t.user({ empty: true });
		for (const [i, [name, data]] of (await (made ??= build())).entries()) {
			if (i % 3 !== part) continue;
			const bad = /^(truncated\.|too-many|header|garbage|text|empty|document|refused)/.test(name);
			await upload(t, user, name, data, undefined, bad ? 400 : undefined);
		}
	});

	scenario(`stored bytes of recipe step photos, ${part + 1}`, async (t) => {
		const user = await t.user({ empty: true });
		const step = /^(photo|tall|wide|times4|rotated|p3|alpha|rgb16-alpha|animated|cmyk|line)/;
		const list = (await (made ??= build())).filter(([name]) => step.test(name));
		for (const [i, [name, data]] of list.entries()) {
			if (i % 3 === part) await upload(t, user, name, data, 'recipe_step');
		}
	});
}

scenario(
	'what the upload refuses',
	async (t) => {
		const user = await t.user({ empty: true });
		const image = await bytes(raw(20, 20).png());
		const file = new File([image], 'a.png');
		const send = (fields: Record<string, string | File | undefined>, status?: number) =>
			t.req(user, 'POST', '/api/images/upload', { raw: form(fields), status });
		await send({});
		await send({ image: 'text' });
		await send({ image: '' });
		await send({ other: file });
		for (const name of ['a', 'a.txt', 'a.bin', 'blob', 'a.pdf'])
			await send({ image: new File([image], name) });
		await send({ image: file, purpose: 'avatar' });
		await send({ image: file, purpose: '' });
		await send({ image: file, purpose: new File([image], 'thumbnail') });
		await send({ image: file, purpose: 'thumbnail' }, 201);
		await send({ image: new File([Buffer.alloc(10 * 1024 * 1024 + 1)], 'a.png') });
		await send({ image: new File([Buffer.alloc(10 * 1024 * 1024)], 'a.png') });
		await send({ image: new File([Buffer.alloc(10 * 1024 * 1024 + 70 * 1024)], 'a.png') });
		const post = (raw: string, type?: string) =>
			t.req(user, 'POST', '/api/images/upload', {
				raw,
				headers: type === undefined ? {} : { 'content-type': type }
			});
		await post('', 'multipart/form-data; boundary=x');
		await post('nothing', 'multipart/form-data; boundary=x');
		await post('{}', 'application/json');
		await post('image=abc', 'application/x-www-form-urlencoded');
		await post(
			'--x\r\nContent-Type: image/png\r\nContent-Disposition: form-data; name="image"; filename="a"\r\n\r\nnot an image\r\n--x--\r\n',
			'multipart/form-data; boundary=x'
		);
		await post(
			'--x\r\nContent-Disposition: form-data; name="image"; filename="a"\r\nContent-Type: image/png\r\n\r\nnot an image\r\n--x--\r\n',
			'multipart/form-data; boundary=x'
		);
		await t.req(user, 'POST', '/api/images/upload');
		await t.req(user, 'POST', '/api/images/upload', { raw: form({ image: file }), as: 'session' });
		await t.req(null, 'POST', '/api/images/upload', { raw: form({ image: file }), status: 401 });
		await t.req(user, 'GET', '/api/images/upload', { status: 405 });
	},
	{ refusals: true }
);

scenario(
	'serving uploads',
	async (t) => {
		const user = await t.user({ empty: true });
		const other = await t.user({ empty: true });
		const step = await upload(t, user, 'a.png', await bytes(raw(40, 30).png()));
		const path = step.ref('imageUrl');
		await t.req(user, 'GET', path);
		await t.req(user, 'GET', path, { as: 'session' });
		await t.req(user, 'HEAD', path);
		await t.req(user, 'GET', path, { headers: { range: 'bytes=0-9' } });
		await t.req(user, 'GET', path, { headers: { range: 'bytes=999999-' } });
		await t.req(user, 'GET', path, { headers: { 'if-none-match': '*' } });
		await t.req(user, 'GET', `${path}?x=1`);
		await t.req(other, 'GET', path, { status: 403 });
		for (const accept of ['application/json', 'text/html', '*/*']) {
			await t.req(null, 'GET', path, { status: 401, headers: { accept } });
			await t.req(other, 'GET', path, { status: 403, headers: { accept } });
		}
		for (const name of [
			'A.webp',
			'a.png',
			'abc',
			'..%2f..%2fetc%2fpasswd',
			'%2e%2e%2fa.webp',
			'a.webp%00',
			'a.webp%0a',
			'g.webp',
			'.webp'
		]) {
			await t.req(user, 'GET', `/uploads/${name}`, { status: 400 });
			await t.req(null, 'GET', `/uploads/${name}`, { status: 400 });
		}
		await t.req(user, 'GET', '/uploads/abc-0.webp', { status: 403 });
		await t.req(user, 'POST', path, { status: 405 });
		await t.req(user, 'DELETE', path, { status: 405 });
		await t.sql(`INSERT INTO uploads (filename, user_id) VALUES ($1, $2)`, [
			'feed-' + t.salt.slice(0, 6) + '.webp',
			user.id
		]);
		await t.req(user, 'GET', `/uploads/feed-${t.salt.slice(0, 6)}.webp`, { status: 404 });
		for (const side of ['ts', 'go'] as const) {
			const url = String(step[side].json.imageUrl);
			unlinkSync(join(t.uploads[side], url.slice('/uploads/'.length)));
		}
		await t.req(user, 'GET', path, { status: 404 });
		writeFileSync(join(t.uploads.ts, `feed-${t.salt.slice(0, 6)}.webp`), 'RIFF');
		writeFileSync(join(t.uploads.go, `feed-${t.salt.slice(0, 6)}.webp`), 'RIFF');
		await t.req(user, 'GET', `/uploads/feed-${t.salt.slice(0, 6)}.webp`);
	},
	{ refusals: true }
);

/** The sweep runs when a server starts, so this one starts its own pair over a prepared directory. */
const sweep = async (t: Scenario, run: string, files: Record<string, number | 'directory'>) => {
	const env = (t as unknown as { env: Env }).env;
	const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);
	const listings = await Promise.all(
		SIDES.map(async (side) => {
			const uploads = join(WORK_DIR, 'runs', run, `uploads-${side}-sweep-${side}`);
			mkdirSync(uploads, { recursive: true });
			for (const [name, age] of Object.entries(files)) {
				const path = join(uploads, name);
				if (age === 'directory') mkdirSync(path, { recursive: true });
				else writeFileSync(path, name);
				utimesSync(
					path,
					hoursAgo(age === 'directory' ? 48 : age),
					hoursAgo(age === 'directory' ? 48 : age)
				);
			}
			const server = await Server.start(
				side,
				run,
				env.db.names[side],
				env.upstream,
				{ ...env.profile, name: `sweep-${side}` },
				env.shift,
				side
			);
			await Bun.sleep(700);
			await server.stop();
			const log = readFileSync(server.logFile, 'utf8')
				.split('\n')
				.filter((line) => line.includes('[image-cleanup]'))
				.map((line) =>
					line.slice(line.indexOf('[image-cleanup]')).replace(/(Could not remove \S+).*/, '$1')
				);
			return { left: readdirSync(server.uploads).sort(), log };
		})
	);
	t.same('files left', listings[0].left, listings[1].left);
	t.same('what the sweep says', listings[0].log, listings[1].log);
	return listings[0];
};

scenario(
	'the orphan sweep at startup',
	async (t) => {
		const user = await t.user();
		const run = `sweep-${t.salt}`;
		await sweep(t, `${run}-none`, {});
		await sweep(t, `${run}-unreferenced`, { 'aaaa.webp': 48, 'keep.txt': 48 });
		const names = ['f00d', 'beef', 'cafe', 'dead', 'face', 'babe'].map(
			(n) => `${n}-${t.salt.slice(0, 6)}.webp`
		);
		const [food, recipe, step, task, queued, message] = names.map((name) => `/uploads/${name}`);
		const conversation = t.id('conversation');
		await t.sql(`UPDATE foods SET image_url = $1 WHERE id = $2`, [food, user.ids.foodFull]);
		await t.sql(`UPDATE recipes SET image_url = $1 WHERE id = $2`, [recipe, user.ids.recipeFull]);
		await t.sql(
			`INSERT INTO recipe_steps (id, recipe_id, sort_order, text, image_url, created_at, updated_at) VALUES ($1, $2, 9, 'x', $3, now(), now())`,
			[t.id('step'), user.ids.recipeFull, step]
		);
		await t.sql(
			`INSERT INTO ai_tasks (id, user_id, photo_urls, date, created_at, updated_at) VALUES ($1, $2, $3, '2026-04-01', now(), now())`,
			[t.id('task'), user.id, [task]]
		);
		await t.sql(`INSERT INTO chat_conversations (id, user_id) VALUES ($1, $2)`, [
			conversation,
			user.id
		]);
		await t.sql(
			`INSERT INTO chat_queued_messages (id, conversation_id, user_id, text, image_urls, context, hold_reason) VALUES ($1, $2, $3, 'x', $4, '{}', 'held')`,
			[t.id('queued'), conversation, user.id, [queued, 'https://example.com/a.webp']]
		);
		await t.sql(
			`INSERT INTO chat_messages (id, conversation_id, user_id, role, image_urls) VALUES ($1, $2, $3, 'user', $4)`,
			[t.id('message'), conversation, user.id, [message]]
		);
		const tag = t.salt.slice(0, 6);
		const orphan = `0bad-${tag}.webp`;
		const young = `1ee7-${tag}.webp`;
		const files: Record<string, number | 'directory'> = {
			[orphan]: 48,
			'0b0b.webp': 25,
			[young]: 23,
			'd1d1.webp': 'directory',
			'NOT-OURS.webp': 48,
			'notes.webp.bak': 48
		};
		for (const name of names) files[name] = 48;
		for (const name of [orphan, young, `f00d-gone-${tag}.webp`]) {
			await t.sql(
				`INSERT INTO uploads (filename, user_id, created_at) VALUES ($1, $2, '2026-02-01')`,
				[name, user.id]
			);
		}
		const result = await sweep(t, `${run}-full`, files);
		for (const name of ['none', 'unreferenced', 'full']) {
			rmSync(join(WORK_DIR, 'runs', `${run}-${name}`), { recursive: true, force: true });
		}
		if (result.left.includes(orphan) || !result.left.includes(young)) {
			t.same('the sweep ran', 'removed the old orphan only', result.left);
		}
	},
	{ serial: true }
);
