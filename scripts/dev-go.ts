/**
 * The Go server on the address of the app, as in production, with Vite behind it for the pages:
 *
 *   bun run dev:go
 *
 * `bun run dev` is the TypeScript server, which has no workouts. Needs the Go of backend/go.mod;
 * after a change to the Go code, start it again.
 */
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const binary = join(root, 'backend/.parity/dev-server');
const app = new URL(process.env.PUBLIC_APP_URL ?? 'http://localhost:4000');
const port = Number(app.port || 4000);
const pages = `http://localhost:${port + 1}`;

const build = Bun.spawnSync(['go', 'build', '-C', 'backend', '-o', binary, './cmd/server'], {
	cwd: root,
	stdio: ['ignore', 'inherit', 'inherit']
});
if (!build.success) process.exit(1);

const start = (command: string[], env: Record<string, string>) =>
	Bun.spawn(command, {
		cwd: root,
		env: { ...process.env, ...env },
		stdio: ['inherit', 'inherit', 'inherit']
	});

const servers = [
	start(['bun', '--bun', 'vite', 'dev', '--port', String(port + 1), '--strictPort'], {
		PAGES_ONLY: 'true'
	})
];
const stop = () => servers.forEach((server) => server.kill());
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, stop);

const answers = () => fetch(pages).then(Boolean, () => false);
while (servers[0].exitCode === null && !(await answers())) await Bun.sleep(200);
if (servers[0].exitCode === null) {
	servers.push(start([binary], { PORT: String(port), ORIGIN: app.origin, PAGES_URL: pages }));
}
await Promise.race(servers.map((server) => server.exited));
stop();
