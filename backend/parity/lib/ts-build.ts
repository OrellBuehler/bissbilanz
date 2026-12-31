import { spawnSync } from 'node:child_process';
import {
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync
} from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT } from './config';
import { sha256 } from './ids';

const SHIMS = ['ts-shim', 'ts-shim-dns', 'ts-shim-http2'];
/** What the build is made of. */
const SOURCES = ['src', 'messages', 'static', 'vite.config.ts', 'csp.config.ts', 'bun.lock'];

const git = (...args: string[]) => {
	const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30 });
	if (result.status !== 0) throw new Error(`git ${args[0]} failed\n${result.stderr}`);
	return result.stdout;
};

/** The main checkout: its folder of builds serves every worktree, and node_modules lies above it. */
const main = dirname(git('rev-parse', '--path-format=absolute', '--git-common-dir').trim());
const builds = join(main, 'backend/.parity/ts');

/** Covers the sources as they lie here, committed or not, and the shims. */
const fingerprint = () => {
	const added = git('ls-files', '-o', '--exclude-standard', '--', ...SOURCES)
		.split('\n')
		.filter(Boolean);
	return sha256(
		[
			git('rev-parse', ...SOURCES.map((path) => `HEAD:${path}`)),
			git('diff', 'HEAD', '--', ...SOURCES),
			...added.map((path) => path + sha256(readFileSync(join(ROOT, path)))),
			...SHIMS.map((name) => readFileSync(join(import.meta.dirname, `${name}.ts`), 'utf8'))
		].join('\n')
	).slice(0, 12);
};

const run = (command: string, args: string[], cwd: string, input?: string) => {
	const result = spawnSync(command, args, { cwd, encoding: 'utf8', input });
	if (result.status !== 0) {
		throw new Error(`${command} ${args[0]} failed\n${result.stdout}\n${result.stderr}`);
	}
};

const running = (pid: number) => spawnSync('kill', ['-0', String(pid)]).status === 0;

/** One build at a time on this machine; a lock whose owner is gone does not count. */
const locked = (work: () => void) => {
	const lock = join(builds, 'lock');
	for (;;) {
		try {
			writeFileSync(lock, String(process.pid), { flag: 'wx' });
			break;
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
			const owner = existsSync(lock) ? Number(readFileSync(lock, 'utf8')) : 0;
			if (owner && !running(owner)) rmSync(lock, { force: true });
			Bun.sleepSync(200);
		}
	}
	try {
		work();
	} finally {
		rmSync(lock, { force: true });
	}
};

/** Builds a copy of the sources, so that nobody's build/ and .svelte-kit/ are touched. */
const build = (target: string) => {
	const source = join(builds, `source-${process.pid}`);
	rmSync(source, { recursive: true, force: true });
	mkdirSync(source, { recursive: true });
	try {
		const paths = ['.', ':!mobile', ':!backend', ':!store'];
		const files = git('ls-files', '-coz', '--exclude-standard', '--', ...paths)
			.split('\0')
			.filter((path) => path && existsSync(join(ROOT, path)));
		const archive = join(source, 'files.tar');
		run('tar', ['-cf', archive, '--null', '-T', '-'], ROOT, files.join('\0'));
		run('tar', ['-xf', archive], source);
		rmSync(archive);
		// A folder of its own with links in it: Bun 1.4.2 does not find the config file Vite writes
		// into node_modules when that is a link itself.
		const modules = join(source, 'node_modules');
		mkdirSync(modules);
		for (const name of readdirSync(join(main, 'node_modules'))) {
			if (!name.startsWith('.vite'))
				symlinkSync(join(main, 'node_modules', name), join(modules, name));
		}
		run('bun', ['run', 'build'], source);

		const output = join(source, 'build');
		run('find', [output, '-name', '*.map', '-delete'], source);
		for (const name of SHIMS) {
			run('cp', [join(import.meta.dirname, `${name}.ts`), output], source);
		}
		const chunks = join(output, 'server/chunks');
		for (const file of readdirSync(chunks)) {
			if (!file.endsWith('.js')) continue;
			const path = join(chunks, file);
			const code = readFileSync(path, 'utf8');
			const shim = (name: string) => `from ${JSON.stringify(join(target, name))}`;
			const patched = code
				.replace(/from ?"(node:)?dns\/promises"/g, shim('ts-shim-dns.ts'))
				.replace(/from ?"node:http2"/g, shim('ts-shim-http2.ts'));
			if (patched !== code) writeFileSync(path, patched);
		}
		renameSync(output, target);
	} finally {
		rmSync(source, { recursive: true, force: true });
	}
};

let folder: string | undefined;

/**
 * The production build of the TypeScript server whose DNS and HTTP/2 imports lead to the shims.
 * It is made once for each state of the sources.
 */
export const tsBuild = () => {
	if (folder) return folder;
	const target = join(builds, fingerprint());
	if (!existsSync(target)) {
		mkdirSync(builds, { recursive: true });
		locked(() => {
			if (existsSync(target)) return;
			console.log('building the TypeScript server …');
			build(target);
		});
	}
	return (folder = target);
};
