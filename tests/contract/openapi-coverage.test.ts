import { describe, expect, test } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join, relative, sep } from 'path';
import { generateSpec } from '../../src/lib/server/openapi';

// Every /api handler must be in the OpenAPI spec so the breaking-change check
// (scripts/api/check-breaking.sh) protects it. Routes outside the spec are
// listed here with the reason they are exempt; shrink this list, don't grow it.
const UNDOCUMENTED: Record<string, string> = {
	// Governed by external specs (MCP, OAuth 2.1) rather than our OpenAPI document.
	'GET /api/mcp': 'MCP transport — tool surface is covered by docs/mcp-tools.json',
	'POST /api/mcp': 'MCP transport — tool surface is covered by docs/mcp-tools.json',
	'DELETE /api/mcp': 'MCP transport — tool surface is covered by docs/mcp-tools.json',
	'GET /api/oauth/authorize': 'OAuth 2.1 authorization endpoint (browser redirect)',
	'POST /api/oauth/token': 'OAuth 2.1 token endpoint',

	// Web sign-in flow: browser redirects, deployed together with the server.
	'GET /api/auth/login': 'web OIDC redirect',
	'GET /api/auth/callback': 'web OIDC redirect',
	'GET /api/auth/callback/{}': 'web OIDC redirect',
	'POST /api/auth/callback/{}': 'web OIDC form_post (Apple)',
	'POST /api/auth/logout': 'web session',
	'GET /api/auth/me': 'web session',
	'GET /api/auth/identities': 'web account settings',
	'DELETE /api/auth/identities/{}': 'web account settings',
	'POST /api/auth/local/login': 'web sign-in page',
	'POST /api/auth/local/register': 'web sign-in page',
	'POST /api/auth/passkey/options': 'web sign-in page (WebAuthn)',
	'POST /api/auth/passkey/login': 'web sign-in page (WebAuthn)',
	'POST /api/auth/second-factor': 'web sign-in page',
	'GET /api/auth/sign-in': 'web sign-in page',
	'GET /api/auth/consent': 'web consent page',
	'POST /api/auth/consent': 'web consent page',
	'GET /api/auth/mcp-client': 'web MCP settings',
	'POST /api/auth/mcp-client/secret': 'web MCP settings',
	'POST /api/auth/mcp-client/redirect-uris': 'web MCP settings',
	'DELETE /api/auth/mcp-client/redirect-uris': 'web MCP settings',
	'DELETE /api/auth/mcp-client/apps': 'web MCP settings',
	'GET /api/auth/security': 'web account settings',
	'POST /api/auth/security/confirm': 'web account settings',
	'POST /api/auth/security/confirm/options': 'web account settings (WebAuthn)',
	'PUT /api/auth/security/password': 'web account settings',
	'POST /api/auth/security/totp': 'web account settings',
	'DELETE /api/auth/security/totp': 'web account settings',
	'POST /api/auth/security/totp/enable': 'web account settings',
	'POST /api/auth/security/recovery-codes': 'web account settings',
	'POST /api/auth/security/passkeys': 'web account settings (WebAuthn)',
	'POST /api/auth/security/passkeys/options': 'web account settings (WebAuthn)',
	'PATCH /api/auth/security/passkeys/{}': 'web account settings',
	'DELETE /api/auth/security/passkeys/{}': 'web account settings',
	'POST /api/auth/test-session': 'e2e test helper, disabled in production',

	// Web push, only used by the PWA.
	'GET /api/push/vapid-public-key': 'web push',
	'POST /api/push/subscriptions': 'web push',
	'DELETE /api/push/subscriptions': 'web push',
	'POST /api/push/test': 'web push',

	'GET /api/health': 'liveness probe',
	'GET /api/day-properties/{}': 'not used by any client yet',
	'PUT /api/day-properties/{}': 'not used by any client yet',
	'DELETE /api/day-properties/{}': 'not used by any client yet',

	// Mobile sign-in redirects. Browser-based, not called by JS clients.
	'GET /api/auth/mobile/login': 'mobile sign-in redirect',
	'GET /api/auth/mobile/callback': 'mobile sign-in redirect',
	'GET /api/auth/mobile/callback/{}': 'mobile sign-in redirect',
	'POST /api/auth/mobile/callback/{}': 'mobile sign-in form_post (Apple)'
};

const ROUTES_DIR = 'src/routes/api';

function findRouteFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return findRouteFiles(path);
		return entry.name === '+server.ts' ? [path] : [];
	});
}

function implementedOperations(): string[] {
	return findRouteFiles(ROUTES_DIR).flatMap((file) => {
		const dir = relative(ROUTES_DIR, file).split(sep).slice(0, -1);
		const path = ['/api', ...dir].join('/').replace(/\[[^\]]+\]/g, '{}');
		const source = readFileSync(file, 'utf8');
		const methods = [...source.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\b/g)];
		return methods.map(([, method]) => `${method} ${path}`);
	});
}

function documentedOperations(): Set<string> {
	const spec = generateSpec();
	return new Set(
		Object.entries(spec.paths ?? {}).flatMap(([path, item]) =>
			Object.keys(item ?? {})
				.filter((key) => ['get', 'post', 'put', 'patch', 'delete'].includes(key))
				.map((method) => `${method.toUpperCase()} ${path.replace(/\{[^}]+\}/g, '{}')}`)
		)
	);
}

describe('OpenAPI coverage', () => {
	const implemented = implementedOperations();
	const documented = documentedOperations();

	test('finds the route handlers', () => {
		expect(implemented.length).toBeGreaterThan(50);
	});

	test('every /api handler is documented or explicitly exempt', () => {
		const missing = implemented.filter((op) => !documented.has(op) && !(op in UNDOCUMENTED));
		expect(missing, 'add these to src/lib/server/openapi.ts').toEqual([]);
	});

	test('every documented operation has a handler', () => {
		const implementedSet = new Set(implemented);
		const missing = [...documented].filter((op) => !implementedSet.has(op));
		// Workouts are in the Go server only; backend/internal/routes_test.go checks its routes.
		expect(missing.filter((op) => !/^\w+ \/api\/training\//.test(op))).toEqual([]);
	});

	test('the exemption list has no stale entries', () => {
		const implementedSet = new Set(implemented);
		const stale = Object.keys(UNDOCUMENTED).filter(
			(op) => !implementedSet.has(op) || documented.has(op)
		);
		expect(stale, 'remove these from UNDOCUMENTED').toEqual([]);
	});
});
