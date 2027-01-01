import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { isEmbedPath } from '$lib/embed';
import { countsVisits, embedPolicy, withoutAnalytics } from '$lib/server/embed';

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

describe('visits', () => {
	const site = 'https://bissbilanz.orellbuehler.ch';

	test('are counted on the public site', () => {
		expect(countsVisits('/home', site)).toBe(true);
		expect(countsVisits('/home', `${site}/`)).toBe(true);
	});

	test('are not counted on embedded pages', () => {
		expect(countsVisits('/embed/recap', site)).toBe(false);
	});

	test('are not counted on self-hosted or local servers', () => {
		expect(countsVisits('/home', 'https://food.example.com')).toBe(false);
		expect(countsVisits('/home', `${site}.example.com`)).toBe(false);
		expect(countsVisits('/home', 'http://localhost:4000')).toBe(false);
	});
});
