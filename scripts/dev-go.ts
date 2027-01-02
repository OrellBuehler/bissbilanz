/**
 * The web app as in `bun run dev`, with the Go server answering what it asks for:
 *
 *   bun run dev:go
 *
 * `bun run dev` alone is the TypeScript server, which has no workouts. Needs the Go of
 * backend/go.mod; after a change to the Go code, start it again.
 */
import { join } from 'node:path';
import { createServer } from 'vite';

const root = join(import.meta.dirname, '..');
const binary = join(root, 'backend/.parity/dev-server');
const app = new URL(process.env.PUBLIC_APP_URL ?? 'http://localhost:4000');
const port = Number(app.port || 4000);
const target = `http://localhost:${port + 1}`;

const build = Bun.spawnSync(['go', 'build', '-C', 'backend', '-o', binary, './cmd/server'], {
	cwd: root,
	stdio: ['ignore', 'inherit', 'inherit']
});
if (!build.success) process.exit(1);

const go = Bun.spawn([binary], {
	cwd: root,
	env: { ...process.env, PORT: String(port + 1), ORIGIN: app.origin },
	stdio: ['ignore', 'inherit', 'inherit']
});
const pages = await createServer({
	root,
	server: {
		port,
		strictPort: true,
		proxy: { '^/(api|uploads|authorize|token|\\.well-known)(/|\\?|$)': { target } }
	}
});
const stop = () => go.kill();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, stop);

await pages.listen();
pages.printUrls();
await go.exited;
await pages.close();
