import { mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { BASE_ENV, PUBLIC_ORIGIN, ROOT, WORK_DIR, type Side } from './config';
import { urlOf } from './database';
import { tsBuild } from './ts-build';
import type { Upstream } from './upstream';

export type Profile = {
	name: string;
	env?: Record<string, string | undefined>;
	now?: string;
	/** The Go server starts a page server, as in production; without one, what is not ported answers 501. */
	pages?: boolean;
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

/** Servers with a single database connection: code that wants a second one inside a transaction hangs. */
export const oneConnection = new Set<Side>();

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
		private readonly child: ChildProcess
	) {}

	static async start(
		side: Side,
		run: string,
		database: string,
		upstream: Upstream,
		profile: Profile,
		shift: number
	): Promise<Server> {
		const port = freePort();
		const dir = join(WORK_DIR, 'runs', run);
		const uploads = join(dir, `uploads-${side}-${profile.name}`);
		mkdirSync(uploads, { recursive: true });
		const logFile = join(dir, `${side}-${profile.name}.log`);
		const log = openSync(logFile, 'w');
		const ts = [
			join(ROOT, 'backend/tools/bun.sh'),
			'--no-env-file',
			'--preload',
			join(tsBuild(), 'ts-shim.ts'),
			join(tsBuild(), 'index.js')
		];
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
			PAGES_COMMAND: profile.pages && side === 'go' ? ts.join(' ') : undefined,
			GOCOVERDIR: LINES_DIR,
			DATABASE_POOL_MAX: oneConnection.has(side) ? '1' : undefined,
			...profile.env
		};
		const [command, ...args] = side === 'ts' ? ts : [join(WORK_DIR, 'bissbilanz-go')];
		const child = spawn(command, args, {
			cwd: ROOT,
			env: env as NodeJS.ProcessEnv,
			stdio: ['ignore', log, log]
		});
		children.add(child);
		child.once('exit', (code, signal) => {
			if (!children.delete(child)) return;
			console.error(
				`the ${side} server (${profile.name}) ended by itself: ${signal ?? `exit ${code}`}\n` +
					readFileSync(logFile, 'utf8').slice(-20_000)
			);
		});
		const server = new Server(side, `http://127.0.0.1:${port}`, logFile, uploads, child);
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
		if (this.child.exitCode !== null || this.child.signalCode !== null) return;
		children.delete(this.child);
		const gone = new Promise<void>((resolve) => this.child.once('exit', () => resolve()));
		this.child.kill(this.side === 'ts' ? 'SIGKILL' : 'SIGTERM');
		const timer = setTimeout(() => this.child.kill('SIGKILL'), 5000);
		await gone;
		clearTimeout(timer);
	}
}
