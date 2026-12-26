import { and, eq, ne } from 'drizzle-orm';
import {
	getDB,
	identities,
	localCredentials,
	oauthTokens,
	sessions,
	users,
	type User
} from '../db';
import { config } from '../env';
import { pgConstraintName } from '../errors';
import { MOBILE_CLIENT_ID } from '../mobile-auth';
import { usernameKey } from '$lib/auth-rules';
import { AuthError } from './errors';
import { hashPassword, passwordProblem, verifyAgainstNothing, verifyPassword } from './password';

/** The `identities.provider` of a username and password on this server. */
export const LOCAL_PROVIDER = 'local';

type Db = ReturnType<typeof getDB>;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const requireUsername = (username: string): string => {
	const key = usernameKey(username);
	if (!key) throw new AuthError('username_invalid');
	return key;
};

const requirePassword = (password: string, username: string) => {
	const problem = passwordProblem(password, username);
	if (problem) throw new AuthError(problem);
};

async function insertCredentials(tx: Tx, userId: string, subject: string, passwordHash: string) {
	await tx.insert(identities).values({ userId, provider: LOCAL_PROVIDER, subject });
	await tx.insert(localCredentials).values({ userId, passwordHash });
}

async function withUniqueUsername<T>(run: () => Promise<T>): Promise<T> {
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

export async function registerLocalAccount(input: {
	username: string;
	password: string;
	locale: string;
}): Promise<User> {
	if (!config.localAccounts.signup) throw new AuthError('signup_closed');
	return createLocalAccount(getDB(), input);
}

export async function verifyLocalSignIn(username: string, password: string): Promise<User> {
	const subject = usernameKey(username);
	const [row] = subject
		? await getDB()
				.select({ user: users, passwordHash: localCredentials.passwordHash })
				.from(identities)
				.innerJoin(users, eq(users.id, identities.userId))
				.innerJoin(localCredentials, eq(localCredentials.userId, users.id))
				.where(and(eq(identities.provider, LOCAL_PROVIDER), eq(identities.subject, subject)))
		: [];
	const valid = row
		? await verifyPassword(password, row.passwordHash)
		: await verifyAgainstNothing(password);
	if (!row || !valid) throw new AuthError('invalid_credentials');
	return row.user;
}

export async function getLocalUsername(userId: string): Promise<string | null> {
	const [row] = await getDB()
		.select({ subject: identities.subject })
		.from(identities)
		.where(and(eq(identities.userId, userId), eq(identities.provider, LOCAL_PROVIDER)));
	return row?.subject ?? null;
}

export async function isUsersPassword(userId: string, password: string): Promise<boolean> {
	const [row] = await getDB()
		.select({ passwordHash: localCredentials.passwordHash })
		.from(localCredentials)
		.where(eq(localCredentials.userId, userId));
	return row ? verifyPassword(password, row.passwordHash) : false;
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

/** Gives an account that signs in with a provider a username and password as well. */
export async function addPassword(input: {
	userId: string;
	username: string;
	password: string;
}): Promise<void> {
	if (!config.localAccounts.enabled) throw new AuthError('not_available');
	const subject = requireUsername(input.username);
	requirePassword(input.password, subject);
	const passwordHash = await hashPassword(input.password);
	await withUniqueUsername(() =>
		getDB().transaction((tx) => insertCredentials(tx, input.userId, subject, passwordHash))
	);
}
