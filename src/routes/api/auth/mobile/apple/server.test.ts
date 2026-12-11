import { describe, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';

const apple = vi.hoisted(() => ({ bundleId: 'com.bissbilanz.ios' as string | undefined }));
vi.mock('$lib/server/env', () => ({ config: { apple } }));
// A self-hosted server verifies native tokens without the web flow's Services ID and key.
vi.mock('$lib/server/apple-secret', () => ({ appleConfig: () => null }));
vi.mock('$lib/server/rate-limit', () => ({ rateLimit: vi.fn() }));
vi.mock('$lib/server/client-ip', () => ({ getRequestIp: () => '127.0.0.1' }));
const findOrCreateUserByIdentity = vi.hoisted(() => vi.fn(async () => ({ id: 'u1' })));
vi.mock('$lib/server/auth-account', async () => {
	class SignupClosedError extends Error {}
	return { findOrCreateUserByIdentity, SignupClosedError };
});
vi.mock('$lib/server/oauth', () => ({
	createAccessToken: vi.fn(async () => ({ accessToken: 'at', refreshToken: 'rt' })),
	FIRST_PARTY_SCOPES: ['mcp:access', 'account:manage'],
	ACCESS_TOKEN_LIFETIME_MS: 3_600_000
}));

const verifyIdToken = vi.fn();
vi.mock('$lib/server/oidc-jwt', () => ({
	verifyIdToken: (...args: unknown[]) => verifyIdToken(...args)
}));

import { POST } from './+server';
import { SignupClosedError } from '$lib/server/auth-account';

const call = (body: unknown) =>
	POST({
		request: new Request('http://localhost/api/auth/mobile/apple', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	} as unknown as Parameters<typeof POST>[0]);

describe('POST /api/auth/mobile/apple', () => {
	// Apple signs the SHA-256 the app put in the request into the token's nonce
	// claim; the app sends the raw nonce. Comparing them verbatim rejected every
	// native sign-in with 401 (reported on v1.45.1, 2026-09-20).
	it('verifies the token against the SHA-256 of the raw nonce', async () => {
		verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub', email: 'a@b.c' });
		const raw = 'raw-nonce-value';

		const res = await call({ identity_token: 'jwt', nonce: raw });

		expect(res.status).toBe(200);
		expect(verifyIdToken).toHaveBeenCalledWith('jwt', {
			issuer: 'https://appleid.apple.com',
			audience: 'com.bissbilanz.ios',
			nonce: createHash('sha256').update(raw).digest('hex')
		});
		expect(await res.json()).toMatchObject({ access_token: 'at', refresh_token: 'rt' });
	});

	it('needs only APPLE_BUNDLE_ID, not the web Services ID and key', async () => {
		verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub' });
		const res = await call({ identity_token: 'jwt', nonce: 'n' });
		expect(res.status).toBe(200);
	});

	it('is not found without APPLE_BUNDLE_ID', async () => {
		apple.bundleId = undefined;
		try {
			await expect(call({ identity_token: 'jwt', nonce: 'n' })).rejects.toMatchObject({
				status: 404
			});
		} finally {
			apple.bundleId = 'com.bissbilanz.ios';
		}
	});

	it('answers 403 signup_closed when the allowlist refuses a new account', async () => {
		verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub', email: 'x@y.z' });
		findOrCreateUserByIdentity.mockRejectedValueOnce(new SignupClosedError());
		const res = await call({ identity_token: 'jwt', nonce: 'n' });
		expect(res.status).toBe(403);
		expect(await res.json()).toMatchObject({ code: 'signup_closed' });
	});

	it('lets other failures through', async () => {
		verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub' });
		const boom = new Error('db down');
		findOrCreateUserByIdentity.mockRejectedValueOnce(boom);
		await expect(call({ identity_token: 'jwt', nonce: 'n' })).rejects.toBe(boom);
	});
});
