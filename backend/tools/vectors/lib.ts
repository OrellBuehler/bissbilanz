import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Deterministic, so that a recording only changes when the TypeScript code does. */
export const randomizer = (seed = 1) => {
	const next = () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const int = (n: number) => Math.floor(next() * n);
	return {
		next,
		int,
		pick: <T>(list: readonly T[]): T => list[int(list.length)],
		chance: (p: number) => next() < p,
		list: <T>(max: number, make: () => T): T[] => Array.from({ length: int(max + 1) }, make)
	};
};

/** Records what fn answers to each list of arguments; an error is recorded as its message. */
export const record = <A extends unknown[]>(fn: (...args: A) => unknown, calls: A[]) =>
	calls.map((args) => {
		const input = JSON.parse(JSON.stringify(args));
		try {
			return { args: input, result: fn(...args) ?? null };
		} catch (err) {
			return { args: input, error: err instanceof Error ? err.message : String(err) };
		}
	});

/** Writes backend/internal/<name>/testdata/vectors.json. */
export const write = (name: string, vectors: Record<string, unknown[]>) => {
	const path = join(import.meta.dir, '../../internal', name, 'testdata/vectors.json');
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, JSON.stringify(vectors));
	const counts = Object.entries(vectors).map(([key, list]) => `${key} ${list.length}`);
	console.log(`${name}: ${counts.join(', ')}`);
};
