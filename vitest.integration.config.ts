import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
	resolve: {
		alias: [{ find: '$lib', replacement: path.resolve(__dirname, 'src/lib') }]
	},
	test: {
		include: ['tests/integration-db/**/*.test.ts'],
		// The fixtures are what the Go server answers: backend/parity/existing/vitest.config.ts.
		exclude: ['**/node_modules/**', 'tests/integration-db/sync-fixtures.test.ts'],
		globalSetup: ['tests/integration-db/setup.ts'],
		testTimeout: 60000,
		hookTimeout: 120000,
		server: {
			deps: {
				inline: ['zod']
			}
		}
	}
});
