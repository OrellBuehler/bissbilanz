import {
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { openSync } from 'node:fs';
import { BASE_ENV, PUBLIC_ORIGIN, ROOT, WORK_DIR, type Side } from './config';
import { urlOf } from './database';
import type { Upstream } from './upstream';

export type Profile = {
	name: string;
	env?: Record<string, string | undefined>;
	now?: string;
	/** Puts a page server behind the Go server, as in production; without one, what is not ported answers 501. */
	pages?: boolean;
};

const newest = (dir: string): number => {
	let latest = 0;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === 'paraglide' || entry.name === 'node_modules') continue;
		const path = join(dir, entry.name);
		latest = Math.max(latest, entry.isDirectory() ? newest(path) : statSync(path).mtimeMs);
	}
	return latest;
};

/**
 * A copy of the production build whose DNS and HTTP/2 imports lead to the shims.
 * Built again only when src/ is newer than the last build.
 */
export const prepareTsServer = () => {
	const built = join(ROOT, 'build/server/index.js');
	if (!existsSync(built) || statSync(built).mtimeMs < newest(join(ROOT, 'src'))) {
		console.log('building the TypeScript server …');
		const result = spawnSync('bun', ['run', 'build'], { cwd: ROOT, encoding: 'utf8' });
		if (result.status !== 0) throw new Error(`build failed\n${result.stdout}\n${result.stderr}`);
	}
	const copy = join(WORK_DIR, 'ts-build');
	const stamp = join(copy, '.stamp');
	const shims = ['dns', 'http2'].map((name) => join(import.meta.dirname, `ts-shim-${name}.ts`));
	const wanted = [built, ...shims].map((path) => String(statSync(path).mtimeMs)).join(' ');
	if (existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted) return copy;
	rmSync(copy, { recursive: true, force: true });
	cpSync(join(ROOT, 'build'), copy, {
		recursive: true,
		filter: (path) => !/\.(map|br|gz)$/.test(path)
	});
	const chunks = join(copy, 'server/chunks');
	for (const file of readdirSync(chunks)) {
		if (!file.endsWith('.js')) continue;
		const path = join(chunks, file);
		const code = readFileSync(path, 'utf8');
		const patched = code
			.replace(/from ?"(node:)?dns\/promises"/g, `from ${JSON.stringify(shims[0])}`)
			.replace(/from ?"node:http2"/g, `from ${JSON.stringify(shims[1])}`);
		if (patched !== code) writeFileSync(path, patched);
	}
	writeFileSync(stamp, wanted);
	return copy;
};

export const buildGoServer = () => {
	const binary = join(WORK_DIR, 'bissbilanz-go');
	const result = spawnSync('go', ['build', '-o', binary, './cmd/server'], {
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
			PARITY_NOW: profile.now,
			PAGES_URL: pages?.url,
			...profile.env
		};
		const [command, args] =
			side === 'ts'
				? [
						'bun',
						[
							'--no-env-file',
							'--preload',
							join(import.meta.dirname, 'ts-shim.ts'),
							join(WORK_DIR, 'ts-build/index.js')
						]
					]
				: [join(WORK_DIR, 'bissbilanz-go'), []];
		const child = spawn(command as string, args as string[], {
			cwd: ROOT,
			env: env as NodeJS.ProcessEnv,
			stdio: ['ignore', log, log]
		});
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
		this.stop();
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

	stop() {
		this.child.kill('SIGTERM');
		this.pages?.stop();
	}
}
