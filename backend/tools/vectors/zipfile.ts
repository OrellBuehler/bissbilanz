import { createHash } from 'node:crypto';
import { zip, type Zippable } from 'fflate';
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

write('zipfile', { build, pack });
