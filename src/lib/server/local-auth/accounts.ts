import { and, eq } from 'drizzle-orm';
import { usernameKey } from '$lib/auth-rules';
import { getDB, identities, localCredentials, users, type User } from '../db';
import { config } from '../env';
import {
	createLocalAccount,
	insertCredentials,
	LOCAL_PROVIDER,
	requirePassword,
	requireUsername,
	withUniqueUsername
} from './credentials';
import { AuthError } from './errors';
import { hashPassword, verifyAgainstNothing, verifyPassword } from './password';

export { changePassword, LOCAL_PROVIDER } from './credentials';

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
