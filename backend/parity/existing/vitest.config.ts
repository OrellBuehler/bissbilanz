/**
 * The integration tests of the repository, with every route handler and the MCP server replaced
 * by requests to the Go server, and the tests of what only that server has (tests/integration-go).
 *
 *   bun --bun vitest run --config backend/parity/existing/vitest.config.ts [file …]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { BASE_ENV } from '../lib/config';
import { GO_ONLY_PATH } from '../lib/go-only';
import { buildGoServer } from '../lib/servers';

const root = resolve(import.meta.dirname, '../../..');
const forward = JSON.stringify(join(import.meta.dirname, 'forward.ts'));
buildGoServer(false);

const spec: { paths: Record<string, object> } = JSON.parse(
	readFileSync(join(root, 'docs/openapi.json'), 'utf8')
);

const routeOf = (file: string) => /\/src\/routes(\/.*)\/\+server\.ts$/.exec(file)?.[1];

/** The methods of a route: as its file has them, or as documented where there is none. */
const methodsOf = (file: string, route: string) =>
	existsSync(file)
		? [
				...readFileSync(file, 'utf8').matchAll(
					/export (?:const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g
				)
			].map(([, method]) => method)
		: Object.keys(spec.paths[route.replace(/\[(\w+)\]/g, '{$1}')]).map((method) =>
				method.toUpperCase()
			);

const goServer: Plugin = {
	name: 'go-server',
	enforce: 'pre',
	resolveId(id) {
		if (GO_ONLY_PATH.test(routeOf(id) ?? '')) return id;
	},
	load(id) {
		const file = id.split('?')[0];
		if (file === join(root, 'src/lib/server/mcp/server.ts')) {
			return `export { createMcpServer } from ${forward};`;
		}
		if (file === join(root, 'src/lib/server/sync/idempotency.ts')) {
			return `export const withIdempotency = (event, resolve) => resolve(event);`;
		}
		const route = routeOf(file);
		if (!route) return;
		return [
			`import { forward } from ${forward};`,
			...methodsOf(file, route).map(
				(method) =>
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
		]
			.map((name) => `tests/integration-db/${name}.test.ts`)
			.concat('tests/integration-go/*.test.ts'),
		// The .env of a checkout may hold a secret the Go server finds too short.
		env: { SESSION_SECRET: BASE_ENV.SESSION_SECRET },
		globalSetup: ['tests/integration-db/setup.ts'],
		testNamePattern: new RegExp(`^(?!.*(${INSIDE.join('|')}))`),
		testTimeout: 60000,
		hookTimeout: 120000,
		server: { deps: { inline: ['zod'] } }
	}
});
