import { and, eq, ne } from 'drizzle-orm';
import { usernameKey } from '$lib/auth-rules';
import type { getDB, User } from '../db';
import { MOBILE_CLIENT_ID } from '../mobile-client';
import { pgConstraintName } from '../pg-errors';
import { identities, localCredentials, oauthTokens, sessions, users } from '../schema';
import { AuthError } from './errors';
import { hashPassword, passwordProblem } from './password';

// Shared with scripts/account.ts, which runs without the server's environment: this file
// takes the database as an argument and never reads the configuration.

/** The `identities.provider` of a username and password on this server. */
export const LOCAL_PROVIDER = 'local';

type Db = ReturnType<typeof getDB>;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export const requireUsername = (username: string): string => {
	const key = usernameKey(username);
	if (!key) throw new AuthError('username_invalid');
	return key;
};

export const requirePassword = (password: string, username: string) => {
	const problem = passwordProblem(password, username);
	if (problem) throw new AuthError(problem);
};

export async function insertCredentials(
	tx: Tx,
	userId: string,
	subject: string,
	passwordHash: string
) {
	await tx.insert(identities).values({ userId, provider: LOCAL_PROVIDER, subject });
	await tx.insert(localCredentials).values({ userId, passwordHash });
}

export async function withUniqueUsername<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (err) {
		if (pgConstraintName(err) === 'uq_identities_provider_subject') {
			throw new AuthError('username_taken');
		}
		throw err;
	}
}

/** Creates an account with a username and password. The caller decides whether it may. */
export async function createLocalAccount(
	db: Db,
	input: { username: string; password: string; locale: string }
): Promise<User> {
	const subject = requireUsername(input.username);
	requirePassword(input.password, subject);
	const passwordHash = await hashPassword(input.password);
	return withUniqueUsername(() =>
		db.transaction(async (tx) => {
			const [user] = await tx
				.insert(users)
				.values({ name: input.username.trim(), locale: input.locale })
				.returning();
			await insertCredentials(tx, user.id, subject, passwordHash);
			return user;
		})
	);
}

/**
 * Ends every other way in that the old password may have opened: web sessions (but the
 * one given) and the apps' tokens. Apps connected over MCP keep the access they were
 * granted; Settings lists them.
 */
async function revokeAccess(tx: Tx, userId: string, keepSessionId?: string) {
	await tx
		.delete(sessions)
		.where(
			and(eq(sessions.userId, userId), keepSessionId ? ne(sessions.id, keepSessionId) : undefined)
		);
	await tx
		.delete(oauthTokens)
		.where(and(eq(oauthTokens.userId, userId), eq(oauthTokens.clientId, MOBILE_CLIENT_ID)));
}

/** Replaces the password of an account that has one. */
export async function changePassword(
	db: Db,
	input: { userId: string; username: string; password: string; keepSessionId?: string }
): Promise<void> {
	requirePassword(input.password, input.username);
	const passwordHash = await hashPassword(input.password);
	await db.transaction(async (tx) => {
		await tx
			.update(localCredentials)
			.set({ passwordHash, passwordChangedAt: new Date() })
			.where(eq(localCredentials.userId, input.userId));
		await revokeAccess(tx, input.userId, input.keepSessionId);
	});
}
