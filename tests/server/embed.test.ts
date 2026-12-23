import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { isEmbedPath } from '$lib/embed';
import { embedPolicy, withoutAnalytics } from '$lib/server/embed';

describe('embedded pages', () => {
	test('are recognised in both languages', () => {
		expect(isEmbedPath('/embed/recap')).toBe(true);
		expect(isEmbedPath('/de/embed/recap')).toBe(true);
		expect(isEmbedPath('/recap/2026')).toBe(false);
		expect(isEmbedPath('/foods/embed/')).toBe(false);
	});

	test('may only talk to this server', () => {
		const policy = embedPolicy(
			"default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://a.example 'nonce-abc'; connect-src 'self' https://a.example https://*.ingest.example; frame-src https://js.example; img-src 'self' data: https://img.example; frame-ancestors 'none'"
		);
		expect(policy).not.toContain('https:');
		expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval' 'nonce-abc'");
		expect(policy).toContain("connect-src 'self';");
		expect(policy).toContain("frame-src 'none'");
	});

	test('carry no analytics', () => {
		const shell = readFileSync('src/app.html', 'utf8');
		expect(shell).toContain('data-website-id');
		const html = withoutAnalytics(shell);
		expect(html).not.toContain('data-website-id');
		expect(html).toContain('%sveltekit.head%');
		expect(html).toContain('%sveltekit.body%');
		expect(withoutAnalytics(html)).toBe(html);
	});
});
