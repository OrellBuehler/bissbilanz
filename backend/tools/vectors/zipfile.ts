import { createHash } from 'node:crypto';
import {
	strToU8,
	unzipSync,
	zip,
	Zip,
	ZipDeflate,
	ZipPassThrough,
	zipSync,
	type Zippable
} from 'fflate';
import { writeZipFile, type ZipEntry } from '$lib/server/zip-file';
import { randomizer, write } from './lib';

process.env.TZ = 'UTC';
const at = Date.UTC(2031, 6, 9, 13, 47, 33);
Date.now = () => at;

type Data = { kind: string; length: number; seed: number };
type Op = { add?: string; stored?: boolean; write?: number; data?: Data; close?: number };

// The same bytes are made again in zip_test.go.
const bytes = ({ kind, length, seed }: Data) => {
	const r = randomizer(seed);
	const out = new Uint8Array(length);
	const words = ['apple', 'banana', 'kcal', ' ', '{"id":', '},\n', 'Müesli', '0', '1', ';'];
	if (kind === 'zero') return out;
	if (kind === 'random') return out.map(() => r.int(256));
	if (kind === 'skewed') return out.map(() => Math.floor(Math.pow(r.next(), 12) * 256));
	if (kind === 'few') return out.map(() => 97 + r.int(3));
	const encoder = new TextEncoder();
	for (let i = 0; i < length;) {
		if (kind === 'runs') {
			const value = r.int(256);
			for (let n = r.int(600); n > 0 && i < length; n--) out[i++] = value;
		} else if (kind === 'repeat' && i > 40 && r.chance(0.6)) {
			const back = 1 + r.int(Math.min(i, 40000));
			for (let n = 3 + r.int(300); n > 0 && i < length; n--, i++) out[i] = out[i - back];
		} else {
			for (const byte of encoder.encode(r.pick(words))) if (i < length) out[i++] = byte;
		}
	}
	return out;
};

const hash = (data: Uint8Array) =>
	`${data.length} ${createHash('sha256').update(data).digest('hex')}`;

const kinds = ['zero', 'random', 'skewed', 'few', 'runs', 'repeat', 'text'];
const sizes = [
	0, 1, 2, 3, 5, 20, 100, 424, 700, 7000, 8191, 8192, 24576, 25000, 32768, 40000, 65535, 65536,
	98303, 98304, 98305, 131072, 163840, 200000, 500000
];
const names = ['a.txt', 'data.json', 'images/Müesli 🥣.webp', 'b/c/d.csv', ''];

const r = randomizer(7);
const data = (): Data => ({
	kind: r.pick(kinds),
	length: r.chance(0.5) ? r.pick(sizes) : r.int(r.chance(0.8) ? 3000 : 150000),
	seed: r.int(1e9)
});

const scripts: Op[][] = [[]];
for (const kind of kinds)
	for (const length of sizes)
		for (const stored of [false, true]) {
			if (stored && !['random', 'text'].includes(kind)) continue;
			scripts.push([
				{ add: 'x', stored },
				{ write: 0, data: { kind, length, seed: length + 1 } },
				{ close: 0 }
			]);
		}
for (let n = 0; n < 250; n++) {
	const ops: Op[] = [];
	const open: number[] = [];
	let count = 0;
	for (let step = r.int(16); step > 0; step--) {
		if (!open.length || r.chance(0.2)) {
			ops.push({ add: r.pick(names), stored: r.chance(0.3) });
			open.push(count++);
		} else if (r.chance(0.7)) {
			ops.push({ write: r.pick(open), data: data() });
		} else {
			ops.push({ close: open.splice(r.int(open.length), 1)[0] });
		}
	}
	while (open.length) ops.push({ close: open.splice(r.int(open.length), 1)[0] });
	scripts.push(ops);
}

const build = [];
for (const ops of scripts) {
	const stream = await writeZipFile(async (add) => {
		const entries: ZipEntry[] = [];
		for (const op of ops) {
			if (op.add !== undefined) entries.push(add(op.add, { stored: op.stored }));
			else if (op.write !== undefined) await entries[op.write].write(bytes(op.data!));
			else await entries[op.close!].close();
		}
	});
	build.push({
		args: [ops],
		result: hash(new Uint8Array(await new Response(stream).arrayBuffer()))
	});
}

const pack = [];
for (let n = 0; n < 120; n++) {
	const files = r.list(5, () => ({ name: r.pick(names), data: data(), stored: r.chance(0.3) }));
	const zippable: Zippable = {};
	const unique = files.filter((file) => {
		if (file.name === '' || zippable[file.name]) return false;
		zippable[file.name] = [bytes(file.data), { level: file.stored ? 0 : 6 }];
		return true;
	});
	const result = await new Promise<Uint8Array>((resolve, reject) =>
		zip(zippable, { level: 6 }, (error, out) => (error ? reject(error) : resolve(out)))
	);
	pack.push({ args: [unique], result: hash(result) });
}

// Reading: archives as they come, and damaged ones.
const u = randomizer(11);
const words = ['apple', 'banana', 'kcal', ' ', '{"id":', '},\n', 'Müesli', '0', '1', ';'];
const content = () => {
	const length = u.chance(0.2) ? u.int(8) : u.int(u.chance(0.98) ? 200 : 40000);
	const kind = u.pick(['random', 'text', 'runs', 'few']);
	const out = new Uint8Array(length);
	for (let i = 0; i < length;) {
		if (kind === 'random') out[i++] = u.int(256);
		else if (kind === 'few') out[i++] = 97 + u.int(3);
		else if (kind === 'runs') {
			const value = u.int(256);
			for (let n = u.int(600) + 1; n > 0 && i < length; n--) out[i++] = value;
		} else for (const byte of strToU8(u.pick(words))) if (i < length) out[i++] = byte;
	}
	return out;
};
const memberNames = [
	'bissbilanz.json',
	'folder/bissbilanz-foods.json',
	'images/f1.webp',
	'Müesli 🥣.txt',
	'\ufeffbom.txt',
	'__proto__',
	'2',
	'1',
	'dir/',
	''
];

const built = () => {
	const files: Zippable = {};
	for (let n = u.int(4); n >= 0; n--) {
		files[u.pick(memberNames)] = [content(), { level: u.pick([0, 1, 6, 9]) }];
	}
	return zipSync(files);
};

// Sizes in a descriptor behind the data, and two entries of one name.
const streamed = () => {
	const chunks: Uint8Array[] = [];
	const zip = new Zip((error, chunk) => {
		if (error) throw error;
		chunks.push(chunk);
	});
	for (let n = u.int(4); n >= 0; n--) {
		const entry = u.chance(0.5)
			? new ZipDeflate(u.pick(memberNames), { level: u.pick([0, 6]) })
			: new ZipPassThrough(u.pick(memberNames));
		zip.add(entry);
		entry.push(content(), true);
	}
	zip.end();
	return new Uint8Array(Buffer.concat(chunks));
};

const damaged = (archive: Uint8Array) => {
	const out = new Uint8Array(archive);
	const view = new DataView(out.buffer);
	const directory = [...out.keys()].filter(
		(i) => i + 46 <= out.length && view.getUint32(i, true) === 0x2014b50
	);
	switch (u.int(8)) {
		case 0:
			return out.slice(0, u.int(out.length + 1));
		case 1:
			return out.slice(u.int(out.length + 1));
		case 2:
			// A declared size that is not the real one.
			if (directory.length) {
				const at = u.pick(directory) + 24;
				const size = view.getUint32(at, true);
				view.setUint32(
					at,
					u.pick([0, 1, size >> 1, size + 1, size + 7, size * 2, 0xffffffff]),
					true
				);
			}
			return out;
		case 3:
			if (directory.length) {
				const at = u.pick(directory) + u.pick([8, 10, 20, 28, 30, 32, 42]);
				out[at] = u.pick([0, 1, 8, 9, 46, 255]);
			}
			return out;
		case 4: {
			// Noise in the data of the first entry.
			const start = 30 + out[26] + out[28];
			for (let n = 1 + u.int(4); n > 0; n--) {
				if (start < out.length) out[start + u.int(out.length - start)] ^= 1 << u.int(8);
			}
			return out;
		}
		case 5:
			if (out.length) out.fill(u.int(256), u.int(out.length), u.int(out.length));
			return out;
		default:
			for (let n = 1 + u.int(3); n > 0; n--)
				if (out.length) out[u.int(out.length)] ^= 1 << u.int(8);
			return out;
	}
};

// An archive of one deflated entry around arbitrary bytes.
const wrapped = (data: Uint8Array, size: number) => {
	const zipped = zipSync({ x: [data, { level: 0 }] });
	const view = new DataView(zipped.buffer);
	view.setUint16(8, 8, true);
	for (let i = 0; i + 46 <= zipped.length; i++) {
		if (view.getUint32(i, true) !== 0x2014b50) continue;
		view.setUint16(i + 10, 8, true);
		view.setUint32(i + 24, Math.min(size, data.length * 1032), true);
	}
	return zipped;
};

// Zip64 records, which fflate writes only from four gigabytes on.
const zip64 = () => {
	const name = strToU8(u.pick(['bissbilanz.json', 'a']));
	const data = content().subarray(0, 100);
	const bytes: number[] = [];
	const le = (value: number, n: number) => {
		for (let i = 0; i < n; i++) bytes.push(Math.floor(value / 256 ** i) % 256);
	};
	const wide = [u.chance(0.5), u.chance(0.5), u.chance(0.5)];
	le(0x04034b50, 4);
	le(0, 22);
	le(name.length, 2);
	le(0, 2);
	bytes.push(...name, ...data);
	const directory = bytes.length;
	const fields = [wide[0] ? data.length : null, wide[1] ? data.length : null, wide[2] ? 0 : null];
	const extra = fields.filter((field) => field !== null).length * 8;
	const other = u.chance(0.3) ? 6 : 0;
	const tag = u.chance(0.9) ? 1 : 2;
	le(0x02014b50, 4);
	le(0, 16);
	le(wide[1] ? 0xffffffff : data.length, 4);
	le(wide[0] ? 0xffffffff : data.length, 4);
	le(name.length, 2);
	le(other + (extra ? extra + 4 : 0), 2);
	le(0, 10);
	le(wide[2] ? 0xffffffff : 0, 4);
	bytes.push(...name);
	if (other) {
		le(7, 2);
		le(2, 2);
		le(0, 2);
	}
	if (extra) {
		le(tag, 2);
		le(extra, 2);
		for (const field of fields) if (field !== null) le(u.chance(0.95) ? field : 2 ** 50, 8);
	}
	const size = bytes.length - directory;
	const record = bytes.length;
	if (u.chance(0.6)) {
		le(u.chance(0.9) ? 0x06064b50 : 0, 4);
		le(44, 8);
		le(0, 12);
		le(1, 8);
		le(1, 8);
		le(size, 8);
		le(u.chance(0.9) ? directory : 2 ** 52, 8);
		le(0x07064b50, 4);
		le(0, 4);
		le(u.chance(0.9) ? record : 2 ** 40, 8);
		le(1, 4);
	}
	le(0x06054b50, 4);
	le(0, 4);
	le(1, 2);
	le(1, 2);
	le(size, 4);
	le(directory, 4);
	le(0, 2);
	return new Uint8Array(bytes);
};

const cases: Uint8Array[] = [new Uint8Array(0), strToU8('PK'), zipSync({}), new Uint8Array(22)];
for (let n = 0; n < 80; n++) cases.push(built(), streamed());
for (let n = 0; n < 700; n++) cases.push(damaged(u.chance(0.7) ? built() : streamed()));
for (let n = 0; n < 700; n++) {
	const data = new Uint8Array(1 + u.int(n % 3 ? 12 : 300)).map(() => u.int(256));
	// The first byte picks the block type.
	if (u.chance(0.8)) data[0] = (data[0] & ~7) | u.pick([2, 3, 4, 5, 0, 1]);
	cases.push(wrapped(data, u.int(400)));
}

for (let n = 0; n < 80; n++) cases.push(zip64());

const unzip = cases.map((archive) => {
	const args = [Buffer.from(archive).toString('base64')];
	const seen: [string, number, number][] = [];
	try {
		const files = unzipSync(archive, {
			filter: (file) => {
				seen.push([file.name, file.size, file.originalSize]);
				if (seen.length > 50) throw new Error('too many');
				return file.originalSize <= 1 << 20;
			}
		});
		const out = Object.entries(files).map(([name, data]) => [
			name,
			data.length,
			createHash('sha256').update(data).digest('hex')
		]);
		return { args, result: { seen, files: out } };
	} catch (error) {
		return { args, error: (error as Error).message };
	}
});

write('zipfile', { build, pack, unzip });
