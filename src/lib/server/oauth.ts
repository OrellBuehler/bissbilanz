import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'crypto';
import * as Sentry from '@sentry/sveltekit';
import { compareSync, hashSync } from 'bcrypt';
import { eq, and, gt, lt, ne, isNull, or } from 'drizzle-orm';
import {
	getDB,
	oauthClients,
	oauthTokens,
	oauthAuthorizations,
	oauthAuthorizationCodes,
	type OAuthClient,
	type NewOAuthClient,
	type OAuthAuthorization,
	type NewOAuthAuthorization,
	type NewOAuthAuthorizationCode
} from './db';

// Constants
export const SALT_ROUNDS = 10;
export const ACCESS_TOKEN_LIFETIME_MS = 60 * 60 * 1000; // 1 hour
export const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const AUTH_CODE_LIFETIME_MS = 10 * 60 * 1000; // 10 minutes
// Rotation extends a refresh token indefinitely; the family cap bounds the chain.
export const REFRESH_FAMILY_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
// A just-rotated refresh token presented again within this window is a retry (lost
// response, concurrent refresh), not reuse. A later replay revokes the whole family
// unless nothing issued since was ever used (see refreshAccessToken).
export const REFRESH_REUSE_GRACE_MS = 60 * 1000;
// Consumed rows only serve reuse detection; older ones are pruned.
export const CONSUMED_TOKEN_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
// First-party apps stay signed in much longer, so their chain is capped later.
export const FIRST_PARTY_REFRESH_FAMILY_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;

/** Lets a bearer token act on the REST API and MCP. Every token carries it. */
export const SCOPE_API_ACCESS = 'mcp:access';
/** Lets a bearer token delete, export or import the account. First-party mobile apps only. */
export const SCOPE_ACCOUNT_MANAGE = 'account:manage';
export const FIRST_PARTY_SCOPES = [SCOPE_API_ACCESS, SCOPE_ACCOUNT_MANAGE];
/** Lets a bearer token read the widget summary and nothing else (the iOS widget extension). */
export const SCOPE_WIDGETS_READ = 'widgets:read';

export function generateToken(bytes: number = 32): string {
	return randomBytes(bytes).toString('base64url');
}

export function generateClientId(): string {
	return generateToken(24);
}

export function generateClientSecret(): string {
	return generateToken(32);
}

export function hashToken(token: string): string {
	return hashSync(token, SALT_ROUNDS);
}

export function verifyToken(token: string, hash: string): boolean {
	return compareSync(token, hash);
}

export function verifyPKCE(codeVerifier: string, codeChallenge: string): boolean {
	const hash = createHash('sha256').update(codeVerifier).digest('base64url');
	if (hash.length !== codeChallenge.length) return false;
	return timingSafeEqual(Buffer.from(hash), Buffer.from(codeChallenge));
}

const ALLOWED_SCHEMES = new Set(['https:', 'http:']);
const CUSTOM_APP_SCHEME = /^[a-z][a-z0-9+.-]*:$/;
const BROWSER_SCHEMES = new Set([
	'javascript:',
	'vbscript:',
	'data:',
	'blob:',
	'file:',
	'about:',
	'chrome:',
	'chrome-extension:',
	'moz-extension:',
	'ms-browser-extension:',
	'view-source:'
]);

export function isValidRedirectUriFormat(uri: string): boolean {
	try {
		const url = new URL(uri);
		if (url.protocol === 'https:') return true;
		if (url.protocol === 'http:') {
			return (
				url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
			);
		}
		return CUSTOM_APP_SCHEME.test(url.protocol) && !BROWSER_SCHEMES.has(url.protocol);
	} catch (err) {
		Sentry.captureException(err, { level: 'warning' });
		return false;
	}
}

const CODE_VERIFIER_REGEX = /^[A-Za-z0-9\-._~]{43,128}$/;
const CODE_CHALLENGE_S256_REGEX = /^[A-Za-z0-9\-_]{43}$/;

export function isValidCodeVerifier(codeVerifier: string): boolean {
	return CODE_VERIFIER_REGEX.test(codeVerifier);
}

export function isValidCodeChallengeS256(codeChallenge: string): boolean {
	return CODE_CHALLENGE_S256_REGEX.test(codeChallenge);
}

export async function getOrCreateOAuthClient(
	userId: string
): Promise<{ client: OAuthClient; secret?: string }> {
	const db = getDB();

	const existing = await db.query.oauthClients.findFirst({
		where: eq(oauthClients.userId, userId)
	});

	if (existing) {
		return { client: existing };
	}

	const clientId = generateClientId();
	const clientSecret = generateClientSecret();
	const clientSecretHash = hashToken(clientSecret);

	const newClient: NewOAuthClient = {
		userId,
		clientId,
		clientSecretHash
	};

	const [client] = await db.insert(oauthClients).values(newClient).returning();

	return {
		client,
		secret: clientSecret
	};
}

export async function getOAuthClient(clientId: string): Promise<OAuthClient | undefined> {
	const db = getDB();
	return db.query.oauthClients.findFirst({
		where: eq(oauthClients.clientId, clientId)
	});
}

export async function verifyOAuthClient(
	clientId: string,
	clientSecret: string
): Promise<OAuthClient | undefined> {
	const client = await getOAuthClient(clientId);

	if (!client || !client.clientSecretHash) {
		return undefined;
	}

	const isValid = verifyToken(clientSecret, client.clientSecretHash);
	return isValid ? client : undefined;
}

export async function getPublicOAuthClient(clientId: string): Promise<OAuthClient | undefined> {
	const client = await getOAuthClient(clientId);

	if (!client || client.tokenEndpointAuthMethod !== 'none') {
		return undefined;
	}

	return client;
}

export async function regenerateClientSecret(
	userId: string
): Promise<{ client: OAuthClient; secret: string }> {
	const db = getDB();

	const existing = await db.query.oauthClients.findFirst({
		where: eq(oauthClients.userId, userId)
	});

	if (!existing) {
		throw new Error('No OAuth client found for user');
	}

	const clientSecret = generateClientSecret();
	const clientSecretHash = hashToken(clientSecret);

	const [client] = await db
		.update(oauthClients)
		.set({ clientSecretHash })
		.where(eq(oauthClients.userId, userId))
		.returning();

	await db.delete(oauthTokens).where(eq(oauthTokens.clientId, existing.clientId));

	return {
		client,
		secret: clientSecret
	};
}

export async function addAllowedRedirectUri(
	clientId: string,
	redirectUri: string
): Promise<OAuthClient> {
	const db = getDB();

	const client = await getOAuthClient(clientId);
	if (!client) {
		throw new Error('OAuth client not found');
	}

	const normalizedUri = redirectUri.replace(/\/$/, '');

	if (client.allowedRedirectUris.includes(normalizedUri)) {
		return client;
	}

	const [updated] = await db
		.update(oauthClients)
		.set({
			allowedRedirectUris: [...client.allowedRedirectUris, normalizedUri]
		})
		.where(eq(oauthClients.clientId, clientId))
		.returning();

	return updated;
}

export async function removeAllowedRedirectUri(
	client: OAuthClient,
	redirectUri: string
): Promise<OAuthClient> {
	const normalizedUri = redirectUri.replace(/\/$/, '');
	const [updated] = await getDB()
		.update(oauthClients)
		.set({
			allowedRedirectUris: client.allowedRedirectUris.filter((uri) => uri !== normalizedUri)
		})
		.where(eq(oauthClients.clientId, client.clientId))
		.returning();
	return updated;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function loopbackKey(uri: string): string | undefined {
	if (!URL.canParse(uri)) return undefined;
	const url = new URL(uri);
	if (url.protocol !== 'http:' || !LOOPBACK_HOSTS.has(url.hostname)) return undefined;
	return `${url.hostname}${url.pathname}${url.search}`;
}

// RFC 8252 §7.3: native clients bind an ephemeral port, so a registered
// loopback redirect matches any port as long as host and path agree.
export function validateRedirectUri(client: OAuthClient, redirectUri: string): boolean {
	const normalizedUri = redirectUri.replace(/\/$/, '');
	if (client.allowedRedirectUris.includes(normalizedUri)) return true;

	const requested = loopbackKey(normalizedUri);
	if (!requested) return false;
	return client.allowedRedirectUris.some((allowed) => loopbackKey(allowed) === requested);
}

export function isLoopbackRedirectUri(redirectUri: string): boolean {
	return loopbackKey(redirectUri) !== undefined;
}

export async function hasAuthorization(userId: string, clientId: string): Promise<boolean> {
	const db = getDB();
	const authorization = await db.query.oauthAuthorizations.findFirst({
		where: and(eq(oauthAuthorizations.userId, userId), eq(oauthAuthorizations.clientId, clientId))
	});
	return !!authorization;
}

export async function createAuthorization(
	userId: string,
	clientId: string
): Promise<OAuthAuthorization> {
	const db = getDB();

	const existing = await db.query.oauthAuthorizations.findFirst({
		where: and(eq(oauthAuthorizations.userId, userId), eq(oauthAuthorizations.clientId, clientId))
	});

	if (existing) {
		return existing;
	}

	const newAuth: NewOAuthAuthorization = {
		userId,
		clientId
	};

	const [authorization] = await db.insert(oauthAuthorizations).values(newAuth).returning();
	return authorization;
}

function hashAuthorizationCode(code: string): string {
	return createHash('sha256').update(code).digest('hex');
}

export async function createAuthorizationCode(
	userId: string,
	clientId: string,
	redirectUri: string,
	codeChallenge: string
): Promise<string> {
	const db = getDB();

	const code = generateToken(32);
	const codeHash = hashAuthorizationCode(code);
	const expiresAt = new Date(Date.now() + AUTH_CODE_LIFETIME_MS);

	const newCode: NewOAuthAuthorizationCode = {
		code: codeHash,
		clientId,
		userId,
		redirectUri,
		codeChallenge,
		codeChallengeMethod: 'S256',
		expiresAt
	};

	await db.insert(oauthAuthorizationCodes).values(newCode);

	return code;
}

export async function consumeAuthorizationCode(
	code: string,
	clientId: string,
	redirectUri: string,
	codeVerifier: string
): Promise<string | undefined> {
	const db = getDB();

	const codeHash = hashAuthorizationCode(code);

	const [authCode] = await db
		.update(oauthAuthorizationCodes)
		.set({ usedAt: new Date() })
		.where(
			and(
				eq(oauthAuthorizationCodes.code, codeHash),
				isNull(oauthAuthorizationCodes.usedAt),
				gt(oauthAuthorizationCodes.expiresAt, new Date()),
				eq(oauthAuthorizationCodes.clientId, clientId),
				eq(oauthAuthorizationCodes.redirectUri, redirectUri)
			)
		)
		.returning();

	if (!authCode) return undefined;

	const pkceValid = verifyPKCE(codeVerifier, authCode.codeChallenge);
	if (!pkceValid) return undefined;

	return authCode.userId;
}

function hashAccessToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

type Tx = Parameters<Parameters<ReturnType<typeof getDB>['transaction']>[0]>[0];

type TokenFamily = { familyId: string; familyExpiresAt: Date };

export async function createAccessToken(
	userId: string,
	clientId: string,
	conn?: Tx,
	options?: { scopes?: string[]; family?: TokenFamily }
): Promise<{ accessToken: string; refreshToken: string }> {
	const db = conn ?? getDB();

	const accessToken = generateToken(32);
	const refreshToken = generateToken(32);
	const accessTokenHash = hashAccessToken(accessToken);
	const refreshTokenHash = hashAccessToken(refreshToken);

	const now = Date.now();
	const expiresAt = new Date(now + ACCESS_TOKEN_LIFETIME_MS);
	const firstParty = options?.scopes?.includes(SCOPE_ACCOUNT_MANAGE) ?? false;
	const family = options?.family ?? {
		familyId: randomUUID(),
		familyExpiresAt: new Date(
			now + (firstParty ? FIRST_PARTY_REFRESH_FAMILY_LIFETIME_MS : REFRESH_FAMILY_LIFETIME_MS)
		)
	};
	// A refresh token never outlives its family.
	const refreshTokenExpiresAt = new Date(
		Math.min(now + REFRESH_TOKEN_LIFETIME_MS, family.familyExpiresAt.getTime())
	);

	await db.insert(oauthTokens).values({
		accessTokenHash,
		refreshTokenHash,
		clientId,
		userId,
		expiresAt,
		refreshTokenExpiresAt,
		familyId: family.familyId,
		familyExpiresAt: family.familyExpiresAt,
		...(options?.scopes ? { scopes: options.scopes } : {})
	});

	return { accessToken, refreshToken };
}

type RefreshResult = { accessToken: string; refreshToken: string; userId: string };

function familyIdOf(row: { id: string; familyId: string | null }): string {
	return row.familyId ?? row.id;
}

function familyIdFilter(familyId: string) {
	return or(eq(oauthTokens.familyId, familyId), eq(oauthTokens.id, familyId));
}

function familyFilter(row: { id: string; familyId: string | null }) {
	return familyIdFilter(familyIdOf(row));
}

async function revokeTokenFamily(tx: Tx, row: { id: string; familyId: string | null }) {
	await tx.delete(oauthTokens).where(familyFilter(row));
}

export async function revokeTokenFamilyById(familyId: string, conn?: Tx): Promise<void> {
	await (conn ?? getDB()).delete(oauthTokens).where(familyIdFilter(familyId));
}

/**
 * Whether the chain moved on after `replayed` was rotated: a later token of the family
 * was rotated in turn, or a live one has authenticated a request. Then whoever presents
 * `replayed` is not the holder of the current token.
 */
async function familyMovedOn(
	tx: Tx,
	replayed: { id: string; familyId: string | null; refreshTokenConsumedAt: Date }
): Promise<boolean> {
	const others = await tx
		.select({
			consumedAt: oauthTokens.refreshTokenConsumedAt,
			usedAt: oauthTokens.accessTokenUsedAt
		})
		.from(oauthTokens)
		.where(and(familyFilter(replayed), ne(oauthTokens.id, replayed.id)));
	return others.some((other) =>
		other.consumedAt ? other.consumedAt >= replayed.refreshTokenConsumedAt : other.usedAt !== null
	);
}

/**
 * Rotates a refresh token. The presented token is marked consumed rather than deleted,
 * so a later replay can be recognised:
 * - within REFRESH_REUSE_GRACE_MS of the rotation it is treated as a lost response or a
 *   racing refresh from the same client and answered with a fresh rotation of the same
 *   family (the family expiry is unchanged, so this extends nothing);
 * - after that, if no token issued since was used, the response never reached the client
 *   (a mobile app on a bad connection retries minutes later). The unused replacements are
 *   retired and the token is rotated again. A retired replacement that shows up later
 *   counts as reuse, so a thief who redeemed the token first is still caught;
 * - otherwise it is treated as theft, the whole family (every refresh and access
 *   token descending from the original grant) is revoked and undefined is returned.
 */
export async function refreshAccessToken(
	refreshToken: string,
	clientId: string
): Promise<RefreshResult | undefined> {
	const db = getDB();
	const tokenHash = hashAccessToken(refreshToken);
	const now = new Date();

	return db.transaction(async (tx) => {
		// Claim the token atomically: of two concurrent refreshes with the same token
		// exactly one gets the row back, the other blocks on it and then sees it consumed.
		const [claimed] = await tx
			.update(oauthTokens)
			.set({ refreshTokenConsumedAt: now })
			.where(
				and(
					eq(oauthTokens.refreshTokenHash, tokenHash),
					eq(oauthTokens.clientId, clientId),
					isNull(oauthTokens.refreshTokenConsumedAt),
					gt(oauthTokens.refreshTokenExpiresAt, now)
				)
			)
			.returning();

		let row = claimed;
		if (!row) {
			const [previous] = await tx
				.select()
				.from(oauthTokens)
				.where(
					and(
						eq(oauthTokens.refreshTokenHash, tokenHash),
						eq(oauthTokens.clientId, clientId),
						gt(oauthTokens.refreshTokenExpiresAt, now)
					)
				)
				.limit(1)
				.for('update');
			const consumedAt = previous?.refreshTokenConsumedAt;
			if (!consumedAt) return undefined;

			const ageMs = now.getTime() - consumedAt.getTime();
			if (ageMs > REFRESH_REUSE_GRACE_MS) {
				if (await familyMovedOn(tx, { ...previous, refreshTokenConsumedAt: consumedAt })) {
					await revokeTokenFamily(tx, previous);
					Sentry.captureMessage('OAuth refresh token reuse detected, token family revoked', {
						level: 'warning',
						tags: { clientId },
						extra: { familyId: familyIdOf(previous), userId: previous.userId, ageMs }
					});
					return undefined;
				}
				// Retired with the old timestamp, so they are older than the replayed token
				// from here on and presenting one of them revokes the family.
				await tx
					.update(oauthTokens)
					.set({ refreshTokenConsumedAt: consumedAt })
					.where(and(familyFilter(previous), isNull(oauthTokens.refreshTokenConsumedAt)));
				await tx
					.update(oauthTokens)
					.set({ refreshTokenConsumedAt: now })
					.where(eq(oauthTokens.id, previous.id));
				Sentry.addBreadcrumb({
					category: 'oauth',
					message: 'Refresh token replayed with unused replacement, rotated again',
					data: { clientId, ageMs }
				});
			}
			row = previous;
		}

		// Tokens issued before families existed get one now, capped from their issue time.
		const familyExpiresAt =
			row.familyExpiresAt ??
			new Date(
				(row.createdAt ?? now).getTime() +
					(row.scopes.includes(SCOPE_ACCOUNT_MANAGE)
						? FIRST_PARTY_REFRESH_FAMILY_LIFETIME_MS
						: REFRESH_FAMILY_LIFETIME_MS)
			);
		if (familyExpiresAt <= now) return undefined;

		const result = await createAccessToken(row.userId, clientId, tx, {
			scopes: row.scopes,
			family: { familyId: familyIdOf(row), familyExpiresAt }
		});
		return { ...result, userId: row.userId };
	});
}

export async function validateAccessToken(
	token: string
): Promise<{ userId: string; clientId: string; scopes: string[]; familyId: string } | undefined> {
	const db = getDB();

	const tokenHash = hashAccessToken(token);
	const now = new Date();

	const tokenRecord = await db.query.oauthTokens.findFirst({
		where: and(
			eq(oauthTokens.accessTokenHash, tokenHash),
			gt(oauthTokens.expiresAt, now),
			isNull(oauthTokens.refreshTokenConsumedAt)
		)
	});

	if (!tokenRecord) return undefined;

	if (!tokenRecord.accessTokenUsedAt) {
		await db
			.update(oauthTokens)
			.set({ accessTokenUsedAt: now })
			.where(and(eq(oauthTokens.id, tokenRecord.id), isNull(oauthTokens.accessTokenUsedAt)));
	}

	return {
		userId: tokenRecord.userId,
		clientId: tokenRecord.clientId,
		scopes: tokenRecord.scopes,
		familyId: familyIdOf(tokenRecord)
	};
}

export async function listAuthorizedClients(
	userId: string
): Promise<{ clientId: string; clientName: string | null; approvedAt: Date | null }[]> {
	const db = getDB();
	const results = await db
		.select({
			clientId: oauthAuthorizations.clientId,
			clientName: oauthClients.clientName,
			approvedAt: oauthAuthorizations.approvedAt
		})
		.from(oauthAuthorizations)
		.innerJoin(oauthClients, eq(oauthAuthorizations.clientId, oauthClients.clientId))
		.where(eq(oauthAuthorizations.userId, userId));
	return results;
}

export async function revokeAuthorization(userId: string, clientId: string): Promise<void> {
	const db = getDB();
	await db.transaction(async (tx) => {
		await tx
			.delete(oauthAuthorizations)
			.where(
				and(eq(oauthAuthorizations.userId, userId), eq(oauthAuthorizations.clientId, clientId))
			);
		await tx
			.delete(oauthTokens)
			.where(and(eq(oauthTokens.clientId, clientId), eq(oauthTokens.userId, userId)));
	});
}

export async function revokeClientTokens(clientId: string): Promise<void> {
	const db = getDB();
	await db.delete(oauthTokens).where(eq(oauthTokens.clientId, clientId));
}

export async function cleanupExpiredOAuthData(): Promise<void> {
	const db = getDB();
	const now = new Date();

	// A token row is dead only once its refresh token has expired too.
	await db
		.delete(oauthTokens)
		.where(
			and(
				lt(oauthTokens.expiresAt, now),
				or(isNull(oauthTokens.refreshTokenExpiresAt), lt(oauthTokens.refreshTokenExpiresAt, now))
			)
		);
	await db
		.delete(oauthTokens)
		.where(
			lt(oauthTokens.refreshTokenConsumedAt, new Date(now.getTime() - CONSUMED_TOKEN_RETENTION_MS))
		);
	await db.delete(oauthAuthorizationCodes).where(lt(oauthAuthorizationCodes.expiresAt, now));
}
