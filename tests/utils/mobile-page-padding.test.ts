import { describe, expect, test } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const APP_ROUTES_DIR = join(process.cwd(), 'src/routes/(app)');
const APP_LAYOUT_FILE = join(APP_ROUTES_DIR, '+layout.svelte');
const APP_SHELL_FILE = join(process.cwd(), 'src/lib/components/navigation/AppShell.svelte');

function collectPageFiles(dir: string): string[] {
	const entries = readdirSync(dir);
	const results: string[] = [];

	for (const entry of entries) {
		const fullPath = join(dir, entry);
		const stats = statSync(fullPath);
		if (stats.isDirectory()) {
			results.push(...collectPageFiles(fullPath));
			continue;
		}

		if (entry === '+page.svelte') {
			results.push(fullPath);
		}
	}

	return results;
}

describe('mobile page padding', () => {
	test('app layout pads content with the Ledger 24px screen gutter', () => {
		const layout = readFileSync(APP_SHELL_FILE, 'utf8');
		expect(layout).toMatch(/<main[\s\S]*?class="[^"]*\bmax-w-\[1120px\][^"]*\bpx-6\b/);
	});

	test('mobile main padding accounts for safe-area-inset-bottom', () => {
		const layout = readFileSync(APP_SHELL_FILE, 'utf8');
		expect(layout).toContain('safe-area-inset-bottom');
	});

	test('pages do not add duplicate mobile horizontal gutters on top-level wrappers', () => {
		const pageFiles = collectPageFiles(APP_ROUTES_DIR);
		const duplicateGutterPattern =
			/class="[^"]*mx-auto[^"]*max-w-[^"]*\bpx-4\b[^"]*\bsm:px-0\b[^"]*"/;

		const offenders = pageFiles
			.map((file) => ({ file, source: readFileSync(file, 'utf8') }))
			.filter(({ source }) => duplicateGutterPattern.test(source))
			.map(({ file }) => file.replace(`${process.cwd()}/`, ''));

		expect(offenders).toEqual([]);
	});
});

describe('app layout structure', () => {
	test('renders its children exactly once', () => {
		// Two breakpoint branches each rendering `children` mounts every page
		// component twice, so all of its effects and onMount work run twice.
		for (const file of [APP_LAYOUT_FILE, APP_SHELL_FILE]) {
			const source = readFileSync(file, 'utf8');
			const renders = source.match(/\{@render children\(\)\}/g) ?? [];
			expect(renders).toHaveLength(1);
		}
	});
});
