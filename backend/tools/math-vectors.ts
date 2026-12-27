// Records Math.sin and the others as checksums over blocks of generated inputs;
// internal/js/math_test.go generates the same ones. Run from the repository root:
//   backend/tools/bun.sh backend/tools/math-vectors.ts
// With MATH_DUMP=pow:3 it prints that block instead, to find what differs.
const BLOCK = 1000;
const BLOCKS = 30;

let state = 0;
function next() {
	state = (state + 0x6d2b79f5) | 0;
	let t = Math.imul(state ^ (state >>> 15), state | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return (t ^ (t >>> 14)) >>> 0;
}
const float = new Float64Array(1);
const words = new Uint32Array(float.buffer);
const anyBits = () => {
	words[1] = next();
	words[0] = next();
	return float[0];
};
const unit = () => (next() * 2 ** 21 + (next() >>> 11)) / 2 ** 53;
const uniform = (low: number, high: number) => low + unit() * (high - low);
const below = (n: number) => next() % n;
const specials = [
	0,
	-0,
	1,
	-1,
	0.5,
	-0.5,
	2,
	-2,
	Infinity,
	-Infinity,
	NaN,
	5e-324,
	-5e-324,
	2.2250738585072014e-308,
	1e308,
	-1e308,
	709.782712893384,
	-708.3964185322641,
	-745.1332191019411,
	1024,
	-1075,
	1e-20,
	1e22,
	3,
	1000,
	1001,
	Math.PI,
	Math.PI / 4,
	6381956970095103 * 2 ** 797
];
const special = () => specials[below(specials.length)];
/** A few ulps beside a multiple of a quarter turn. */
const quarter = () => {
	float[0] = ((below(64) - 32) * Math.PI) / 2;
	words[0] += below(9) - 4;
	return float[0];
};
const minute = (m: number) => (2 * Math.PI * m) / 1440;
/** The sums a circular mean takes the angle of. */
const sums = (): [number, number] => {
	const centre = below(1440);
	const spread = [1, 20, 200, 720, 1440][below(5)];
	let sin = 0;
	let cos = 0;
	for (let n = 1 + below(30); n > 0; n--) {
		const angle = minute((centre + below(spread)) % 1440);
		sin += Math.sin(angle);
		cos += Math.cos(angle);
	}
	return [sin, cos];
};

const angle = (i: number) => {
	if (i < 1440) return minute(i);
	switch (i % 6) {
		case 0:
			return uniform(-4 * Math.PI, 4 * Math.PI);
		case 1:
			return uniform(-1e6, 1e6);
		case 2:
			return anyBits();
		case 3:
			return quarter();
		case 4:
			return uniform(-1, 1);
		default:
			return special();
	}
};

const functions: Record<string, (i: number) => number[]> = {
	sin: (i) => {
		const x = angle(i);
		return [x, Math.sin(x)];
	},
	cos: (i) => {
		const x = angle(i);
		return [x, Math.cos(x)];
	},
	atan2: (i) => {
		const [y, x] = [
			sums,
			sums,
			() => [anyBits(), anyBits()],
			() => [uniform(-100, 100), uniform(-100, 100)],
			() => [uniform(-10, 10), 1],
			() => [special(), special()]
		][i % 6]();
		return [y, x, Math.atan2(y, x)];
	},
	exp: (i) => {
		const x = [
			() => uniform(-40, 10),
			() => uniform(-750, 712),
			() => anyBits(),
			() => uniform(-1, 1),
			() => uniform(-746, -707),
			special
		][i % 6]();
		return [x, Math.exp(x)];
	},
	log: (i) => {
		const x = [
			() => uniform(0, 2),
			() => uniform(0.93, 1.07),
			() => anyBits(),
			() => uniform(0, 1e6),
			() => below(1000) * 5e-324,
			special
		][i % 6]();
		return [x, Math.log(x)];
	},
	pow: (i) => {
		const [x, y] = [
			() => [uniform(0, 100), uniform(-20, 20)],
			() => [uniform(-100, 100), below(1100) - 50],
			() => [anyBits(), anyBits()],
			() => [uniform(0, 1e6), [0.5, -0.5, 1.5, 2, 1 / 3, -1, -2][below(7)]],
			() => [uniform(0.999, 1.001), uniform(-1e6, 1e6)],
			() => [special(), special()],
			() => [10, below(40) - 20],
			() => [uniform(-10, 10), uniform(-10, 10)]
		][i % 8]();
		return [x, y, Math.pow(x, y)];
	}
};

const mix = (hash: number, word: number) => Math.imul(hash ^ word, 16777619) >>> 0;
const hex = (value: number) => {
	float[0] = value;
	return words[1].toString(16).padStart(8, '0') + words[0].toString(16).padStart(8, '0');
};

const [dumpName, dumpBlock] = (process.env.MATH_DUMP ?? '').split(':');
const out: Record<string, string[]> = {};
Object.entries(functions).forEach(([name, call], seed) => {
	state = seed + 1;
	out[name] = [];
	for (let block = 0; block < BLOCKS; block++) {
		let hash = 0x811c9dc5;
		for (let n = 0; n < BLOCK; n++) {
			const row = call(block * BLOCK + n);
			const result = row[row.length - 1];
			// Every NaN is one value.
			float[0] = result;
			if (Number.isNaN(result)) words.set([0, 0x7ff80000]);
			hash = mix(mix(hash, words[0]), words[1]);
			if (name === dumpName && block === Number(dumpBlock)) console.log(row.map(hex).join(' '));
		}
		out[name].push(hash.toString(16).padStart(8, '0'));
	}
});
if (!dumpName)
	await Bun.write('backend/internal/js/testdata/math.json', JSON.stringify(out) + '\n');
