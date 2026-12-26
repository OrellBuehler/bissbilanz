import { randomInt } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { getDB } from '../db';
import { resolveUser, type AdminFlagUser } from '../admin/flag';
import { identities, recoveryCodes, totpCredentials } from '../schema';
import { changePassword, createLocalAccount, LOCAL_PROVIDER } from './credentials';

type Db = ReturnType<typeof getDB>;

// Same letters as the recovery codes: none that is easy to misread.
const ALPHABET = 'abcdefghjkmnpqrstvwxyz23456789';

const temporaryPassword = () =>
	Array.from({ length: 20 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** Creates an account for someone, whatever the sign-up switch says. */
export async function createAccountFor(
	db: Db,
	username: string
): Promise<{ user: AdminFlagUser; password: string }> {
	const password = temporaryPassword();
	return { user: await createLocalAccount(db, { username, password, locale: 'en' }), password };
}

/** Replaces a forgotten password and ends every session of the account. */
export async function resetPassword(
	db: Db,
	name: string
): Promise<{ user: AdminFlagUser; username: string; password: string }> {
	const user = await resolveUser(db, name);
	const [identity] = await db
		.select({ username: identities.subject })
		.from(identities)
		.where(and(eq(identities.userId, user.id), eq(identities.provider, LOCAL_PROVIDER)));
	if (!identity) throw new Error(`"${name}" signs in with a provider and has no password`);
	const password = temporaryPassword();
	await changePassword(db, { userId: user.id, username: identity.username, password });
	return { user, username: identity.username, password };
}

/** For someone who lost both the authenticator app and the recovery codes. */
export async function removeSecondFactor(
	db: Db,
	name: string
): Promise<{ user: AdminFlagUser; removed: boolean }> {
	const user = await resolveUser(db, name);
	const removed = await db.transaction(async (tx) => {
		await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, user.id));
		return tx.delete(totpCredentials).where(eq(totpCredentials.userId, user.id)).returning();
	});
	return { user, removed: removed.length > 0 };
}
