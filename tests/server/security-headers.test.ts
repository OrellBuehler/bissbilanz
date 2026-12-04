import { describe, expect, test } from 'vitest';
import { securityHeaders } from '../../src/lib/server/security';
import { cspDirectives as directives } from '../../csp.config';

describe('securityHeaders', () => {
	test('includes HSTS', () => {
		const headers = securityHeaders();
		expect(headers['strict-transport-security']).toBeTruthy();
	});

	test('does not set content-security-policy directly (owned by the csp option in vite.config.ts)', () => {
		const headers: Record<string, string> = securityHeaders();
		expect(headers['content-security-policy']).toBeUndefined();
	});

	test('X-Frame-Options is DENY', () => {
		expect(securityHeaders()['x-frame-options']).toBe('DENY');
	});

	test('X-Content-Type-Options is nosniff', () => {
		expect(securityHeaders()['x-content-type-options']).toBe('nosniff');
	});

	test('Referrer-Policy is strict-origin-when-cross-origin', () => {
		expect(securityHeaders()['referrer-policy']).toBe('strict-origin-when-cross-origin');
	});

	test('Permissions-Policy allows camera on self only', () => {
		const policy = securityHeaders()['permissions-policy'];
		expect(policy).toContain('camera=(self)');
		expect(policy).toContain('microphone=()');
		expect(policy).toContain('geolocation=()');
	});
});

describe('csp directives (csp.config.ts)', () => {
	test('script-src has no unsafe-inline', () => {
		expect(directives['script-src']).not.toContain('unsafe-inline');
	});

	test('img-src allows openfoodfacts domains', () => {
		expect(directives['img-src']).toContain('https://images.openfoodfacts.net');
		expect(directives['img-src']).toContain('https://images.openfoodfacts.org');
	});

	test('img-src allows the sign-in providers avatar hosts', () => {
		expect(directives['img-src']).toContain('https://avatar.storage.infomaniak.com');
		expect(directives['img-src']).toContain('https://welcome.infomaniak.com');
		expect(directives['img-src']).toContain('https://lh3.googleusercontent.com');
	});

	test('connect-src allows Sentry ingest', () => {
		expect(directives['connect-src']).toContain('https://*.ingest.de.sentry.io');
	});

	test('font-src serves the self-hosted fonts only', () => {
		expect(directives['font-src']).toEqual(['self']);
	});
});
