/**
 * The integration tests of the repository, with every route handler and the MCP server replaced
 * by requests to the Go server.
 *
 *   bun --bun vitest run --config backend/parity/existing/vitest.config.ts [file …]
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { buildGoServer } from '../lib/servers';

const root = resolve(import.meta.dirname, '../../..');
const forward = JSON.stringify(join(import.meta.dirname, 'forward.ts'));
buildGoServer(false);

const goServer: Plugin = {
	name: 'go-server',
	enforce: 'pre',
	load(id) {
		const file = id.split('?')[0];
		if (file === join(root, 'src/lib/server/mcp/server.ts')) {
			return `export { createMcpServer } from ${forward};`;
		}
		if (file === join(root, 'src/lib/server/sync/idempotency.ts')) {
			return `export const withIdempotency = (event, resolve) => resolve(event);`;
		}
		const route = /\/src\/routes\/(.*)\/\+server\.ts$/.exec(file)?.[1];
		if (route === undefined) return;
		const methods = readFileSync(file, 'utf8').matchAll(
			/export (?:const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g
		);
		return [
			`import { forward } from ${forward};`,
			...[...methods].map(
				([, method]) =>
					`export const ${method} = (event) => forward(${JSON.stringify(route)}, '${method}', event);`
			)
		].join('\n');
	}
};

/** Tests that replace something inside the server's own process, which the Go server does not see. */
const INSIDE = [
	'answers a throttled client with Retry-After semantics', // a mocked rate limit
	'needs a web session: a bearer token gets 401', // the hook before the handler says 403
	'rolls the whole rename back when a carried write fails', // a database that fails on demand
	'reopening a task through PATCH', // a model played in the process
	'requeues the run when every proposed item went stale',
	'reports the capability next to the preferences', // a mocked key; compared in chat-runs.ts
	'reports unavailable for a user without access'
];

export default defineConfig({
	root,
	plugins: [goServer],
	resolve: { alias: [{ find: '$lib', replacement: resolve(root, 'src/lib') }] },
	test: {
		include: [
			'claude-contract',
			'isolation',
			'isolation-mcp',
			'local-auth',
			'mcp-assistant-tools',
			'offline-sync-replay',
			'shipped-clients',
			'stats-calendar',
			'sync-fixtures',
			'upload-ownership'
		].map((name) => `tests/integration-db/${name}.test.ts`),
		globalSetup: ['tests/integration-db/setup.ts'],
		testNamePattern: new RegExp(`^(?!.*(${INSIDE.join('|')}))`),
		testTimeout: 60000,
		hookTimeout: 120000,
		server: { deps: { inline: ['zod'] } }
	}
});
