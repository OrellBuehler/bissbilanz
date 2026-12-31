import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './config';
import type { Pattern } from './pattern';
import { LINES_DIR } from './servers';

const cwd = join(ROOT, 'backend');

export const clearLines = () => {
	rmSync(LINES_DIR, { recursive: true, force: true });
	mkdirSync(LINES_DIR, { recursive: true });
};

const go = (args: string[]) => {
	const result = spawnSync('go', args, { cwd, encoding: 'utf8' });
	if (result.status !== 0)
		throw new Error(`go ${args[0]} failed\n${result.stdout}${result.stderr}`);
	return result.stdout;
};

/** Passing an error on needs no scenario. */
const passesError = (path: string, from: number, to: number) => {
	const code = sources.get(path) ?? readFileSync(join(cwd, path), 'utf8').split('\n');
	sources.set(path, code);
	const lines = code.slice(from - 1, to).map((line) => line.trim());
	return /^(if .*)?return (.*, )?err$/.test(
		lines.filter((line) => line !== '}' && !/^(\} else )?if .*err != nil \{$/.test(line)).join('')
	);
};
const sources = new Map<string, string[]>();

/**
 * The lines of the Go code neither the scenarios nor the unit tests of the packages
 * have run: what nothing has compared with the original yet.
 */
export const untouchedLines = (filter: Pattern) => {
	const packages = go(['list', './internal/...'])
		.split('\n')
		.filter((name) => filter.test(name.replace(/^.*\/backend\//, '')));
	if (packages.length === 0) throw new Error(`no package matches ${filter.source}`);
	const coverpkg = `-coverpkg=${packages.join(',')}`;
	go(['test', '-cover', coverpkg, ...packages, '-args', `-test.gocoverdir=${LINES_DIR}`]);
	const file = join(LINES_DIR, 'lines.txt');
	go(['tool', 'covdata', 'textfmt', `-i=${LINES_DIR}`, `-o=${file}`]);
	const blocks = new Map<
		string,
		{ path: string; from: number; to: number; size: number; hit: boolean }
	>();
	for (const line of readFileSync(file, 'utf8').split('\n').slice(1)) {
		const m = /^(.+)\/([^/]+\.go):(\d+)\.\d+,(\d+)\.\d+ (\d+) (\d+)$/.exec(line);
		if (!m || !packages.includes(m[1])) continue;
		const key = line.slice(0, line.lastIndexOf(' '));
		blocks.set(key, {
			path: `${m[1].replace(/^.*\/backend\//, '')}/${m[2]}`,
			from: Number(m[3]),
			to: Number(m[4]),
			size: Number(m[5]),
			hit: m[6] !== '0' || (blocks.get(key)?.hit ?? false)
		});
	}
	const files = new Map<string, { run: number; all: number; missing: string[] }>();
	for (const block of [...blocks.values()].sort((a, b) => a.from - b.from)) {
		const entry = files.get(block.path) ?? { run: 0, all: 0, missing: [] };
		files.set(block.path, entry);
		entry.all += block.size;
		if (block.hit) entry.run += block.size;
		else if (block.size > 0 && !passesError(block.path, block.from, block.to)) {
			entry.missing.push(block.from === block.to ? `${block.from}` : `${block.from}-${block.to}`);
		}
	}
	return [...files]
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(
			([path, { run, all, missing }]) =>
				`${path}: ${Math.floor((run / all) * 100)} %${missing.length > 0 ? `, not run: ${missing.join(' ')}` : ''}`
		);
};
