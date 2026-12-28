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
			'sync-fixtures',
			'upload-ownership'
		].map((name) => `tests/integration-db/${name}.test.ts`),
		globalSetup: ['tests/integration-db/setup.ts'],
		testTimeout: 60000,
		hookTimeout: 120000,
		server: { deps: { inline: ['zod'] } }
	}
});
