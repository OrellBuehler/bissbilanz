import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import type { Session } from '../db';
import { markSessionConfirmed } from '../session';
import { getLocalUsername, isUsersPassword } from './accounts';
import { AuthError } from './errors';
import { listPasskeys, verifyPasskeyConfirmation } from './passkeys';
import { isSecondFactorEnabled, verifySecondFactor } from './second-factor';

const CONFIRMATION_LIFETIME_MS = 15 * 60 * 1000;

export type ConfirmationMethod = 'password' | 'code' | 'passkey';

/**
 * How this account can prove it is its owner who asks, for changes to the way it signs
 * in. With two-factor sign-in on, the password alone does not count. An account that only
 * uses a provider has nothing to ask for, and is not asked.
 */
export async function confirmationMethods(userId: string): Promise<ConfirmationMethod[]> {
	const [username, secondFactor, passkeys] = await Promise.all([
		getLocalUsername(userId),
		isSecondFactorEnabled(userId),
		listPasskeys(userId)
	]);
	const methods: ConfirmationMethod[] = [];
	if (secondFactor) methods.push('code');
	else if (username) methods.push('password');
	if (passkeys.length > 0) methods.push('passkey');
	return methods;
}

export const isFresh = (session: Pick<Session, 'confirmedAt'>, now = Date.now()): boolean =>
	session.confirmedAt != null && now - session.confirmedAt.getTime() < CONFIRMATION_LIFETIME_MS;

/** Throws unless the session proved itself lately, or the account has nothing to ask for. */
export async function requireConfirmation(session: Session): Promise<void> {
	if (isFresh(session)) return;
	if ((await confirmationMethods(session.userId)).length > 0) {
		throw new AuthError('confirmation_required');
	}
}

export async function confirmSession(
	session: Session,
	proof: { password: string } | { code: string } | { passkey: AuthenticationResponseJSON }
): Promise<void> {
	const methods = await confirmationMethods(session.userId);
	if ('passkey' in proof) {
		await verifyPasskeyConfirmation(session.userId, proof.passkey);
	} else if ('code' in proof) {
		if (!methods.includes('code') || !(await verifySecondFactor(session.userId, proof.code))) {
			throw new AuthError('invalid_code');
		}
	} else if (
		!methods.includes('password') ||
		!(await isUsersPassword(session.userId, proof.password))
	) {
		throw new AuthError('invalid_credentials');
	}
	await markSessionConfirmed(session.id);
}
