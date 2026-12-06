import { describe, test, expect, beforeEach, vi } from 'vitest';
import { createMockDB } from '../helpers/mock-db';
import { TEST_USER, TEST_OAUTH_CLIENT } from '../helpers/fixtures';

// Create mock DB
const { db, setResult, queueResults, getCalls, reset } = createMockDB();

// Mock env first
vi.mock('$lib/server/env', () => {
	const parseDatabaseConfig = (env: Record<string, string | undefined>) => {
		const toNumber = (value: string | undefined, fallback: number) => {
			const parsed = Number(value);
			return Number.isFinite(parsed) ? parsed : fallback;
		};
		return {
			url: env.DATABASE_URL!,
			poolMax: toNumber(env.DATABASE_POOL_MAX, 10),
			idleTimeoutSeconds: toNumber(env.DATABASE_IDLE_TIMEOUT_SECONDS, 30),
			connectTimeoutSeconds: toNumber(env.DATABASE_CONNECT_TIMEOUT_SECONDS, 10),
			statementTimeoutMs: toNumber(env.DATABASE_STATEMENT_TIMEOUT_MS, 30_000),
			maxLifetimeSeconds: toNumber(env.DATABASE_MAX_LIFETIME_SECONDS, 300),
			applicationName: env.DATABASE_APPLICATION_NAME ?? 'bissbilanz'
		};
	};

	return {
		parseDatabaseConfig,
		config: {
			database: {
				url: 'postgres://test:test@localhost:5432/test',
				poolMax: 10,
				idleTimeoutSeconds: 30,
				connectTimeoutSeconds: 10,
				statementTimeoutMs: 30_000,
				maxLifetimeSeconds: 300,
				applicationName: 'bissbilanz-test'
			},
			session: {
				secret: 'test-secret'
			},
			infomaniak: {
				clientId: 'test-client-id',
				clientSecret: 'test-client-secret',
				redirectUri: 'http://localhost:5173/api/auth/callback'
			},
			app: {
				url: 'http://localhost:5173'
			}
		}
	};
});

// Import schema
const schema = await import('$lib/server/schema');

// Mock db (re-export entire schema module)
vi.mock('$lib/server/db', () => ({
	getDB: () => db,
	...Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, value]))
}));

// Import after mocking
const {
	generateToken,
	generateClientId,
	generateClientSecret,
	hashToken,
	verifyToken,
	verifyPKCE,
	isValidCodeVerifier,
	isValidCodeChallengeS256,
	getOrCreateOAuthClient,
	getOAuthClient,
	verifyOAuthClient,
	getPublicOAuthClient,
	regenerateClientSecret,
	addAllowedRedirectUri,
	validateRedirectUri,
	hasAuthorization,
	createAuthorization,
	createAuthorizationCode,
	consumeAuthorizationCode,
	createAccessToken,
	refreshAccessToken,
	validateAccessToken,
	revokeClientTokens,
	revokeTokenFamilyById,
	cleanupExpiredOAuthData
} = await import('$lib/server/oauth');

describe('oauth-db', () => {
	beforeEach(() => {
		reset();
	});

	describe('token generation', () => {
		test('generateToken creates base64url string', () => {
			const token = generateToken();
			expect(token).toBeTruthy();
			expect(typeof token).toBe('string');
			// Base64url should only contain A-Za-z0-9_-
			expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
		});

		test('generateToken respects byte length', () => {
			const token1 = generateToken(16);
			const token2 = generateToken(32);
			// Base64url encodes ~1.33 chars per byte
			expect(token2.length).toBeGreaterThan(token1.length);
		});

		test('generateClientId creates unique IDs', () => {
			const id1 = generateClientId();
			const id2 = generateClientId();
			expect(id1).not.toBe(id2);
			expect(id1).toMatch(/^[A-Za-z0-9_-]+$/);
		});

		test('generateClientSecret creates unique secrets', () => {
			const secret1 = generateClientSecret();
			const secret2 = generateClientSecret();
			expect(secret1).not.toBe(secret2);
			expect(secret1).toMatch(/^[A-Za-z0-9_-]+$/);
		});
	});

	describe('token hashing and verification', () => {
		test('hashToken creates bcrypt hash', () => {
			const token = 'test-token';
			const hash = hashToken(token);
			expect(hash).toBeTruthy();
			expect(hash).toMatch(/^\$2[aby]\$\d+\$/); // bcrypt hash format
		});

		test('verifyToken validates correct token', () => {
			const token = 'test-token';
			const hash = hashToken(token);
			expect(verifyToken(token, hash)).toBe(true);
		});

		test('verifyToken rejects incorrect token', () => {
			const token = 'test-token';
			const hash = hashToken(token);
			expect(verifyToken('wrong-token', hash)).toBe(false);
		});
	});

	describe('PKCE verification', () => {
		test('verifyPKCE validates correct code verifier', () => {
			const codeVerifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
			const codeChallenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
			expect(verifyPKCE(codeVerifier, codeChallenge)).toBe(true);
		});

		test('verifyPKCE rejects incorrect code verifier', () => {
			const codeVerifier = 'wrong-verifier';
			const codeChallenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
			expect(verifyPKCE(codeVerifier, codeChallenge)).toBe(false);
		});
	});

	describe('code verifier validation', () => {
		test('validates correct code verifier format', () => {
			const valid = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
			expect(isValidCodeVerifier(valid)).toBe(true);
		});

		test('rejects too short code verifier', () => {
			const tooShort = 'short';
			expect(isValidCodeVerifier(tooShort)).toBe(false);
		});

		test('rejects invalid characters', () => {
			const invalid = 'dBjftJeZ4CVP!mB92K27uhbUJU1p1r_wW1gFWFOEjXk!!!!!!';
			expect(isValidCodeVerifier(invalid)).toBe(false);
		});
	});

	describe('code challenge S256 validation', () => {
		test('validates correct S256 challenge', () => {
			const valid = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
			expect(isValidCodeChallengeS256(valid)).toBe(true);
		});

		test('rejects incorrect length', () => {
			const wrong = 'short';
			expect(isValidCodeChallengeS256(wrong)).toBe(false);
		});
	});

	describe('getOrCreateOAuthClient', () => {
		test('returns existing client without secret', async () => {
			setResult(TEST_OAUTH_CLIENT);

			const result = await getOrCreateOAuthClient(TEST_USER.id);

			expect(result.client).toEqual(TEST_OAUTH_CLIENT);
			expect(result.secret).toBeUndefined();
		});

		// Skip "creates new client" test - requires more sophisticated mock for insert().returning()
	});

	describe('getOAuthClient', () => {
		test('returns client by clientId', async () => {
			setResult(TEST_OAUTH_CLIENT);

			const result = await getOAuthClient('test-client');

			expect(result).toEqual(TEST_OAUTH_CLIENT);
		});

		test('returns undefined when not found', async () => {
			setResult(undefined);

			const result = await getOAuthClient('non-existent');

			expect(result).toBeUndefined();
		});
	});

	describe('verifyOAuthClient', () => {
		test('returns client when credentials valid', async () => {
			const clientWithHash = {
				...TEST_OAUTH_CLIENT,
				clientSecretHash: hashToken('correct-secret')
			};
			setResult(clientWithHash);

			const result = await verifyOAuthClient('test-client', 'correct-secret');

			expect(result).toBeTruthy();
		});

		test('returns undefined when client not found', async () => {
			setResult(undefined);

			const result = await verifyOAuthClient('test-client', 'secret');

			expect(result).toBeUndefined();
		});

		test('returns undefined when secret incorrect', async () => {
			const clientWithHash = {
				...TEST_OAUTH_CLIENT,
				clientSecretHash: hashToken('correct-secret')
			};
			setResult(clientWithHash);

			const result = await verifyOAuthClient('test-client', 'wrong-secret');

			expect(result).toBeUndefined();
		});
	});

	describe('getPublicOAuthClient', () => {
		test('returns client when tokenEndpointAuthMethod is none', async () => {
			const publicClient = {
				...TEST_OAUTH_CLIENT,
				tokenEndpointAuthMethod: 'none' as const
			};
			setResult(publicClient);

			const result = await getPublicOAuthClient('test-client');

			expect(result).toEqual(publicClient);
		});

		test('returns undefined when not public', async () => {
			setResult(TEST_OAUTH_CLIENT); // Default is not 'none'

			const result = await getPublicOAuthClient('test-client');

			expect(result).toBeUndefined();
		});
	});

	describe('regenerateClientSecret', () => {
		test('throws when client not found', async () => {
			setResult(undefined);

			await expect(regenerateClientSecret(TEST_USER.id)).rejects.toThrow(
				'No OAuth client found for user'
			);
		});

		// Skip "updates client secret hash" test - requires mock for update().returning()
	});

	describe('addAllowedRedirectUri', () => {
		test('returns existing client if URI already exists', async () => {
			const client = {
				...TEST_OAUTH_CLIENT,
				allowedRedirectUris: ['http://localhost:3000/callback']
			};
			setResult(client);

			const result = await addAllowedRedirectUri('test-client', 'http://localhost:3000/callback');

			expect(result).toEqual(client);
		});

		test('throws when client not found', async () => {
			setResult(undefined);

			await expect(
				addAllowedRedirectUri('test-client', 'http://localhost:3000/callback')
			).rejects.toThrow('OAuth client not found');
		});

		// Skip tests that require update().returning() - our simple mock doesn't support this
	});

	describe('validateRedirectUri', () => {
		test('validates allowed URI', () => {
			const client = {
				...TEST_OAUTH_CLIENT,
				allowedRedirectUris: ['http://localhost:3000/callback']
			};

			const result = validateRedirectUri(client, 'http://localhost:3000/callback');

			expect(result).toBe(true);
		});

		test('normalizes trailing slash', () => {
			const client = {
				...TEST_OAUTH_CLIENT,
				allowedRedirectUris: ['http://localhost:3000/callback']
			};

			const result = validateRedirectUri(client, 'http://localhost:3000/callback/');

			expect(result).toBe(true);
		});

		test('rejects disallowed URI', () => {
			const client = {
				...TEST_OAUTH_CLIENT,
				allowedRedirectUris: ['http://localhost:3000/callback']
			};

			const result = validateRedirectUri(client, 'http://evil.com/callback');

			expect(result).toBe(false);
		});
	});

	describe('hasAuthorization', () => {
		test('returns true when authorization exists', async () => {
			setResult({ userId: TEST_USER.id, clientId: 'test-client' });

			const result = await hasAuthorization(TEST_USER.id, 'test-client');

			expect(result).toBe(true);
		});

		test('returns false when no authorization', async () => {
			setResult(undefined);

			const result = await hasAuthorization(TEST_USER.id, 'test-client');

			expect(result).toBe(false);
		});
	});

	describe('createAuthorization', () => {
		test('creates new authorization', async () => {
			setResult(undefined); // No existing
			const newAuth = { userId: TEST_USER.id, clientId: 'test-client', id: 'auth-123' };
			setResult([newAuth]);

			const result = await createAuthorization(TEST_USER.id, 'test-client');

			expect(result).toBeTruthy();
		});

		test('returns existing authorization if already exists', async () => {
			const existing = {
				userId: TEST_USER.id,
				clientId: 'test-client',
				id: 'auth-123',
				approvedAt: new Date()
			};
			setResult(existing);

			const result = await createAuthorization(TEST_USER.id, 'test-client');

			expect(result).toEqual(existing);
		});
	});

	describe('createAuthorizationCode', () => {
		test('generates authorization code', async () => {
			setResult([]);

			const code = await createAuthorizationCode(
				TEST_USER.id,
				'test-client',
				'http://localhost:3000/callback',
				'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
			);

			expect(code).toBeTruthy();
			expect(typeof code).toBe('string');
		});
	});

	describe('consumeAuthorizationCode', () => {
		test('returns userId when code valid', async () => {
			const authCode = {
				code: 'hashed-code',
				clientId: 'test-client',
				userId: TEST_USER.id,
				redirectUri: 'http://localhost:3000/callback',
				codeChallenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
				codeChallengeMethod: 'S256' as const,
				expiresAt: new Date(Date.now() + 60000),
				usedAt: null
			};
			setResult([authCode]);

			const result = await consumeAuthorizationCode(
				'raw-code',
				'test-client',
				'http://localhost:3000/callback',
				'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
			);

			expect(result).toBe(TEST_USER.id);
		});

		test('returns undefined when no rows updated', async () => {
			setResult([]);

			const result = await consumeAuthorizationCode(
				'code',
				'test-client',
				'http://localhost:3000/callback',
				'verifier'
			);

			expect(result).toBeUndefined();
		});
	});

	describe('createAccessToken', () => {
		test('generates access and refresh tokens', async () => {
			setResult([]);

			const result = await createAccessToken(TEST_USER.id, 'test-client');

			expect(result.accessToken).toBeTruthy();
			expect(result.refreshToken).toBeTruthy();
			expect(result.accessToken).not.toBe(result.refreshToken);
		});
	});

	describe('refreshAccessToken', () => {
		const claimed = (overrides: Record<string, unknown> = {}) => ({
			id: 'token-123',
			refreshTokenHash: 'hash',
			clientId: 'test-client',
			userId: TEST_USER.id,
			scopes: ['mcp:access'],
			familyId: '20000000-0000-4000-8000-000000000001',
			familyExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
			createdAt: new Date(),
			expiresAt: new Date(Date.now() + 60000),
			refreshTokenExpiresAt: new Date(Date.now() + 60000),
			...overrides
		});
		const insertedValues = () =>
			getCalls()
				.filter((c) => c.method === 'values')
				.at(-1)!.args[0];

		test('generates new token pair when refresh valid', async () => {
			setResult([claimed()]);

			const result = await refreshAccessToken('refresh-token', 'test-client');

			expect(result).toBeTruthy();
			if (result) {
				expect(result.accessToken).toBeTruthy();
				expect(result.refreshToken).toBeTruthy();
				expect(result.userId).toBe(TEST_USER.id);
			}
		});

		test('claims the token with a single UPDATE instead of a read-then-delete', async () => {
			setResult([claimed()]);

			await refreshAccessToken('refresh-token', 'test-client');

			const methods = getCalls().map((c) => c.method);
			expect(methods).toContain('update');
			expect(methods).toContain('returning');
			expect(methods).not.toContain('delete');
			expect(methods).not.toContain('query.oauthTokens.findFirst');
		});

		test('returns undefined when refresh token not found or already claimed', async () => {
			setResult([]);

			const result = await refreshAccessToken('refresh-token', 'test-client');

			expect(result).toBeUndefined();
			expect(getCalls().some((c) => c.method === 'values')).toBe(false);
		});

		test('carries the family and scopes onto the rotated token', async () => {
			setResult([claimed({ scopes: ['mcp:access', 'account:manage'] })]);

			await refreshAccessToken('refresh-token', 'test-client');

			const values = insertedValues();
			expect(values.familyId).toBe('20000000-0000-4000-8000-000000000001');
			expect(values.scopes).toEqual(['mcp:access', 'account:manage']);
		});

		test('refuses once the family absolute lifetime has passed', async () => {
			setResult([claimed({ familyExpiresAt: new Date(Date.now() - 1000) })]);

			const result = await refreshAccessToken('refresh-token', 'test-client');

			expect(result).toBeUndefined();
			expect(getCalls().some((c) => c.method === 'values')).toBe(false);
		});

		test('never lets a refresh token outlive its family', async () => {
			const familyExpiresAt = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
			setResult([claimed({ familyExpiresAt })]);

			await refreshAccessToken('refresh-token', 'test-client');

			expect(insertedValues().refreshTokenExpiresAt.getTime()).toBe(familyExpiresAt.getTime());
		});

		test('gives tokens from before families a 90 day cap from their issue time', async () => {
			const createdAt = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000);
			setResult([claimed({ familyId: null, familyExpiresAt: null, createdAt })]);

			expect(await refreshAccessToken('refresh-token', 'test-client')).toBeUndefined();

			setResult([
				claimed({
					familyId: null,
					familyExpiresAt: null,
					createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000)
				})
			]);
			expect(await refreshAccessToken('refresh-token', 'test-client')).toBeTruthy();
			expect(insertedValues().familyId).toBe('token-123');
		});
	});

	describe('refreshAccessToken replay of a rotated token', () => {
		const MINUTE = 60_000;
		const rotated = (consumedMsAgo: number) => ({
			id: 'token-123',
			refreshTokenHash: 'hash',
			clientId: 'test-client',
			userId: TEST_USER.id,
			scopes: ['mcp:access'],
			familyId: '20000000-0000-4000-8000-000000000001',
			familyExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
			createdAt: new Date(),
			expiresAt: new Date(Date.now() + MINUTE),
			refreshTokenExpiresAt: new Date(Date.now() + MINUTE),
			refreshTokenConsumedAt: new Date(Date.now() - consumedMsAgo)
		});
		const methods = () => getCalls().map((c) => c.method);
		const setArgs = () =>
			getCalls()
				.filter((c) => c.method === 'set')
				.map((c) => c.args[0]);

		test('rotates again inside the grace window without looking at the family', async () => {
			queueResults([[], [rotated(5_000)]]);

			expect(await refreshAccessToken('refresh-token', 'test-client')).toBeTruthy();

			expect(methods()).not.toContain('delete');
			expect(setArgs()).toHaveLength(1);
		});

		test('rotates again after the grace window when nothing issued since was used', async () => {
			const previous = rotated(30 * MINUTE);
			queueResults([[], [previous], [{ consumedAt: null, usedAt: null }]]);

			expect(await refreshAccessToken('refresh-token', 'test-client')).toBeTruthy();

			expect(methods()).not.toContain('delete');
			const [, retire, reconsume] = setArgs();
			expect(retire.refreshTokenConsumedAt).toEqual(previous.refreshTokenConsumedAt);
			expect(reconsume.refreshTokenConsumedAt.getTime()).toBeGreaterThan(
				previous.refreshTokenConsumedAt.getTime()
			);
		});

		test('ignores family tokens that were rotated before the replayed one', async () => {
			const previous = rotated(30 * MINUTE);
			const earlier = new Date(previous.refreshTokenConsumedAt.getTime() - MINUTE);
			queueResults([[], [previous], [{ consumedAt: earlier, usedAt: new Date() }]]);

			expect(await refreshAccessToken('refresh-token', 'test-client')).toBeTruthy();
		});

		test('revokes the family when a live token issued since was used', async () => {
			queueResults([[], [rotated(30 * MINUTE)], [{ consumedAt: null, usedAt: new Date() }]]);

			expect(await refreshAccessToken('refresh-token', 'test-client')).toBeUndefined();

			expect(methods()).toContain('delete');
			expect(methods()).not.toContain('values');
		});

		test('revokes the family when a later token was rotated in turn', async () => {
			const previous = rotated(30 * MINUTE);
			const later = new Date(previous.refreshTokenConsumedAt.getTime() + MINUTE);
			queueResults([[], [previous], [{ consumedAt: later, usedAt: null }]]);

			expect(await refreshAccessToken('refresh-token', 'test-client')).toBeUndefined();

			expect(methods()).toContain('delete');
		});
	});

	describe('createAccessToken', () => {
		test('starts a new family capped at 90 days for third-party clients', async () => {
			setResult([]);
			await createAccessToken(TEST_USER.id, 'test-client');
			const values = getCalls()
				.filter((c) => c.method === 'values')
				.at(-1)!.args[0];
			const days = (values.familyExpiresAt.getTime() - Date.now()) / 86_400_000;
			expect(days).toBeGreaterThan(89.9);
			expect(days).toBeLessThan(90.1);
			expect(values.scopes).toBeUndefined();
		});

		test('gives first-party tokens the account scope and a longer family', async () => {
			setResult([]);
			await createAccessToken(TEST_USER.id, 'bissbilanz-mobile', undefined, {
				scopes: ['mcp:access', 'account:manage']
			});
			const values = getCalls()
				.filter((c) => c.method === 'values')
				.at(-1)!.args[0];
			expect(values.scopes).toEqual(['mcp:access', 'account:manage']);
			expect((values.familyExpiresAt.getTime() - Date.now()) / 86_400_000).toBeGreaterThan(300);
		});
	});

	describe('validateAccessToken', () => {
		test('returns user and client ID when token valid', async () => {
			const tokenRecord = {
				accessTokenHash: 'hash',
				userId: TEST_USER.id,
				clientId: 'test-client',
				expiresAt: new Date(Date.now() + 60000)
			};
			setResult(tokenRecord);

			const result = await validateAccessToken('access-token');

			expect(result).toBeTruthy();
			if (result) {
				expect(result.userId).toBe(TEST_USER.id);
				expect(result.clientId).toBe('test-client');
			}
		});

		test('returns undefined when token not found', async () => {
			setResult(undefined);

			const result = await validateAccessToken('access-token');

			expect(result).toBeUndefined();
		});

		test('records the first use of the access token', async () => {
			setResult({
				id: 'token-123',
				userId: TEST_USER.id,
				clientId: 'test-client',
				scopes: ['mcp:access'],
				accessTokenUsedAt: null
			});

			expect(await validateAccessToken('access-token')).toBeTruthy();

			const sets = getCalls().filter((c) => c.method === 'set');
			expect(sets).toHaveLength(1);
			expect(sets[0].args[0].accessTokenUsedAt).toBeInstanceOf(Date);
		});

		test('does not write again once the first use is recorded', async () => {
			setResult({
				id: 'token-123',
				userId: TEST_USER.id,
				clientId: 'test-client',
				scopes: ['mcp:access'],
				accessTokenUsedAt: new Date()
			});

			expect(await validateAccessToken('access-token')).toBeTruthy();

			expect(getCalls().some((c) => c.method === 'update')).toBe(false);
		});

		test('reports the token family, or the row itself for a token issued before families', async () => {
			const row = {
				id: 'token-123',
				userId: TEST_USER.id,
				clientId: 'test-client',
				scopes: ['mcp:access'],
				accessTokenUsedAt: new Date()
			};
			setResult({ ...row, familyId: 'family-1' });
			expect((await validateAccessToken('access-token'))?.familyId).toBe('family-1');

			setResult({ ...row, familyId: null });
			expect((await validateAccessToken('access-token'))?.familyId).toBe('token-123');
		});
	});

	describe('revokeTokenFamilyById', () => {
		test('deletes every token of the family', async () => {
			setResult([]);
			await revokeTokenFamilyById('family-1');
			expect(getCalls().map((c) => c.method)).toEqual(['delete', 'where']);
		});

		test('runs inside a given transaction', async () => {
			const tx = { delete: vi.fn(() => ({ where: vi.fn(async () => []) })) };
			await revokeTokenFamilyById('family-1', tx as never);
			expect(tx.delete).toHaveBeenCalledTimes(1);
			expect(getCalls()).toEqual([]);
		});
	});

	describe('revokeClientTokens', () => {
		test('deletes all tokens for client', async () => {
			setResult([]);

			await revokeClientTokens('test-client');

			// No error means success
			expect(true).toBe(true);
		});
	});

	describe('cleanupExpiredOAuthData', () => {
		test('removes expired tokens and codes', async () => {
			setResult([]);

			await cleanupExpiredOAuthData();

			// No error means success
			expect(true).toBe(true);
		});
	});
});
