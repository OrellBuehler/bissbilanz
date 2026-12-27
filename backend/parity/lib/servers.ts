import {
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { dirname, join } from 'node:path';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { openSync } from 'node:fs';
import { BASE_ENV, PUBLIC_ORIGIN, ROOT, WORK_DIR, type Side } from './config';
import { urlOf } from './database';
import { sha256 } from './ids';
import type { Upstream } from './upstream';

export type Profile = {
	name: string;
	env?: Record<string, string | undefined>;
	now?: string;
	/** Puts a page server behind the Go server, as in production; without one, what is not ported answers 501. */
	pages?: boolean;
};

const SHIMS = ['ts-shim', 'ts-shim-dns', 'ts-shim-http2'];

/**
 * Beside the real build/, where its imports find node_modules; the name covers the shims, so
 * that checkouts with different ones do not take it away from each other.
 */
const tsBuild = () => {
	const shims = SHIMS.map((name) => readFileSync(join(import.meta.dirname, `${name}.ts`), 'utf8'));
	return join(
		dirname(realpathSync(join(ROOT, 'build'))),
		`backend/.parity/ts-build-${sha256(shims.join('\n')).slice(0, 8)}`
	);
};

/** What the build is made of. */
const SOURCES = ['src', 'messages', 'static', 'vite.config.ts', 'csp.config.ts', 'bun.lock'];

const newest = (dir: string): number => {
	if (!statSync(dir).isDirectory()) return statSync(dir).mtimeMs;
	let latest = 0;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === 'paraglide' || entry.name === 'node_modules') continue;
		const path = join(dir, entry.name);
		latest = Math.max(latest, entry.isDirectory() ? newest(path) : statSync(path).mtimeMs);
	}
	return latest;
};

/** The build belongs to this state of src/, or is newer than every file of it. */
const isCurrent = (built: string) => {
	if (!existsSync(built)) return false;
	const git = (...args: string[]) =>
		spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
	const mark = join(realpathSync(join(ROOT, 'build')), '.source-tree');
	const tree = git('status', '--porcelain', ...SOURCES)
		? undefined
		: SOURCES.map((path) => git('rev-parse', `HEAD:${path}`)).join(' ');
	if (tree && existsSync(mark) && readFileSync(mark, 'utf8') === tree) return true;
	if (statSync(built).mtimeMs < Math.max(...SOURCES.map((path) => newest(join(ROOT, path))))) {
		return false;
	}
	if (tree) writeFileSync(mark, tree);
	return true;
};

/**
 * A copy of the production build whose DNS and HTTP/2 imports lead to the shims.
 * Built again only when src/ has changed since; worktrees of one repository share
 * it through a link to the main checkout's build/ (see tools/worktree.sh).
 */
export const prepareTsServer = () => {
	const built = join(ROOT, 'build/server/index.js');
	if (!isCurrent(built)) {
		console.log('building the TypeScript server …');
		const result = spawnSync('bun', ['run', 'build'], { cwd: ROOT, encoding: 'utf8' });
		if (result.status !== 0) throw new Error(`build failed\n${result.stdout}\n${result.stderr}`);
		if (!isCurrent(built)) throw new Error('the build is older than src/');
	}
	const copy = tsBuild();
	const stamp = join(copy, '.stamp');
	const wanted = String(statSync(built).mtimeMs);
	if (existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted) return copy;
	rmSync(copy, { recursive: true, force: true });
	cpSync(join(ROOT, 'build'), copy, {
		recursive: true,
		filter: (path) => !path.endsWith('.map')
	});
	for (const name of SHIMS) {
		cpSync(join(import.meta.dirname, `${name}.ts`), join(copy, `${name}.ts`));
	}
	const chunks = join(copy, 'server/chunks');
	for (const file of readdirSync(chunks)) {
		if (!file.endsWith('.js')) continue;
		const path = join(chunks, file);
		const code = readFileSync(path, 'utf8');
		const patched = code
			.replace(
				/from ?"(node:)?dns\/promises"/g,
				`from ${JSON.stringify(join(copy, 'ts-shim-dns.ts'))}`
			)
			.replace(/from ?"node:http2"/g, `from ${JSON.stringify(join(copy, 'ts-shim-http2.ts'))}`);
		if (patched !== code) writeFileSync(path, patched);
	}
	writeFileSync(stamp, wanted);
	return copy;
};

/** Where the Go server notes the lines it ran. */
export const LINES_DIR = join(WORK_DIR, 'lines');

/** With `lines` the server notes which of its lines ran, and writes that down when it stops. */
export const buildGoServer = (lines: boolean) => {
	const binary = join(WORK_DIR, 'bissbilanz-go');
	const flags = lines ? ['-cover', '-coverpkg=./...'] : [];
	const result = spawnSync('go', ['build', ...flags, '-o', binary, './cmd/server'], {
		cwd: join(ROOT, 'backend'),
		encoding: 'utf8'
	});
	if (result.status !== 0) throw new Error(`go build failed\n${result.stderr}`);
	return binary;
};

const freePort = () => {
	const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() });
	const { port } = server;
	server.stop(true);
	return port!;
};

const children = new Set<ChildProcess>();
process.on('exit', () => {
	for (const child of children) child.kill('SIGKILL');
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(1));

export class Server {
	private constructor(
		readonly side: Side,
		readonly url: string,
		readonly logFile: string,
		readonly uploads: string,
		private readonly child: ChildProcess,
		private readonly pages?: Server
	) {}

	static async start(
		side: Side,
		run: string,
		database: string,
		upstream: Upstream,
		profile: Profile,
		shift: number,
		role = side as string
	): Promise<Server> {
		const pages =
			profile.pages && side === 'go'
				? await Server.start(
						'ts',
						run,
						database,
						upstream,
						{ ...profile, env: { ...profile.env, PAGES_ONLY: 'true' } },
						shift,
						'pages'
					)
				: undefined;
		const port = freePort();
		const dir = join(WORK_DIR, 'runs', run);
		const uploads = join(dir, `uploads-${role}-${profile.name}`);
		mkdirSync(uploads, { recursive: true });
		const logFile = join(dir, `${role}-${profile.name}.log`);
		const log = openSync(logFile, 'w');
		const env: Record<string, string | undefined> = {
			PATH: process.env.PATH,
			HOME: process.env.HOME,
			...BASE_ENV,
			PORT: String(port),
			DATABASE_URL: urlOf(database),
			PUBLIC_APP_URL: PUBLIC_ORIGIN,
			ORIGIN: PUBLIC_ORIGIN,
			UPLOAD_DIR: uploads,
			PARITY_UPSTREAM: upstream.url[side],
			PARITY_UPSTREAM_H2: upstream.h2[side],
			PARITY_SHIFT_MS: String(shift),
			PAGES_URL: pages?.url,
			GOCOVERDIR: LINES_DIR,
			...profile.env
		};
		const [command, args] =
			side === 'ts'
				? [
						join(ROOT, 'backend/tools/bun.sh'),
						[
							'--no-env-file',
							'--preload',
							join(tsBuild(), 'ts-shim.ts'),
							join(tsBuild(), 'index.js')
						]
					]
				: [join(WORK_DIR, 'bissbilanz-go'), []];
		const child = spawn(command as string, args as string[], {
			cwd: ROOT,
			env: env as NodeJS.ProcessEnv,
			stdio: ['ignore', log, log]
		});
		children.add(child);
		const server = new Server(side, `http://127.0.0.1:${port}`, logFile, uploads, child, pages);
		await server.ready();
		return server;
	}

	private async ready() {
		const deadline = Date.now() + 30_000;
		let refused: unknown;
		while (Date.now() < deadline) {
			if (this.child.exitCode !== null) break;
			try {
				const response = await fetch(`${this.url}/api/health`);
				if (response.ok) return;
			} catch (err) {
				refused = err;
			}
			await Bun.sleep(50);
		}
		await this.stop();
		throw new Error(
			`${this.side} server did not start\n${readFileSync(this.logFile, 'utf8').slice(-4000)}`,
			{ cause: refused }
		);
	}

	/** Resident memory in MB. */
	memory() {
		const status = readFileSync(`/proc/${this.child.pid}/status`, 'utf8');
		return Math.round(Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0) / 1024);
	}

	/**
	 * A Go server gets time to write its line counts. The TypeScript one would wait for the
	 * connections the harness keeps open, and outlive it.
	 */
	async stop() {
		await this.pages?.stop();
		if (this.child.exitCode !== null || this.child.signalCode !== null) return;
		const gone = new Promise<void>((resolve) => this.child.once('exit', () => resolve()));
		this.child.kill(this.side === 'ts' ? 'SIGKILL' : 'SIGTERM');
		const timer = setTimeout(() => this.child.kill('SIGKILL'), 5000);
		await gone;
		children.delete(this.child);
		clearTimeout(timer);
	}
}
