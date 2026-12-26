import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type AuthenticationResponseJSON,
	type RegistrationResponseJSON
} from '@simplewebauthn/server';
import * as Sentry from '@sentry/sveltekit';
import { and, asc, eq } from 'drizzle-orm';
import { createTtlStore } from '../auth-transactions';
import { getDB, identities, passkeys, users, type Passkey, type User } from '../db';
import { config } from '../env';
import { pgConstraintName } from '../errors';
import { LOCAL_PROVIDER } from './accounts';
import { AuthError } from './errors';

const MAX_PASSKEYS = 20;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

type Ceremony = { purpose: 'sign-in' } | { purpose: 'register' | 'confirm'; userId: string };

// Keyed by the challenge itself: single use, and only good for what it was made for.
const challenges = createTtlStore<Ceremony>(CHALLENGE_TTL_MS);

const spendChallenge =
	(purpose: Ceremony['purpose'], userId?: string) =>
	(challenge: string): boolean => {
		const ceremony = challenges.consume(challenge);
		if (!ceremony || ceremony.purpose !== purpose) return false;
		return ceremony.purpose === 'sign-in' || ceremony.userId === userId;
	};

const IP_ADDRESS = /^(\d{1,3}(\.\d{1,3}){3}|\[.*\])$/;

/** The domain passkeys belong to, or null when browsers refuse them at this address. */
function relyingParty(): { id: string; origin: string } | null {
	if (!URL.canParse(config.app.url)) return null;
	const { protocol, hostname, origin } = new URL(config.app.url);
	if (IP_ADDRESS.test(hostname)) return null;
	if (protocol !== 'https:' && hostname !== 'localhost') return null;
	return { id: hostname, origin };
}

export const passkeysAvailable = (): boolean => relyingParty() !== null;

function requireRelyingParty() {
	const rp = relyingParty();
	if (!rp) throw new AuthError('not_available');
	return rp;
}

const transportsOf = (passkey: Pick<Passkey, 'transports'>) => passkey.transports ?? undefined;

export async function listPasskeys(userId: string): Promise<Passkey[]> {
	return getDB()
		.select()
		.from(passkeys)
		.where(eq(passkeys.userId, userId))
		.orderBy(asc(passkeys.createdAt), asc(passkeys.id));
}

export async function passkeyRegistrationOptions(user: Pick<User, 'id'>, account: string) {
	const rp = requireRelyingParty();
	const existing = await listPasskeys(user.id);
	if (existing.length >= MAX_PASSKEYS) throw new AuthError('passkey_limit');
	const options = await generateRegistrationOptions({
		rpName: 'Bissbilanz',
		rpID: rp.id,
		userID: new Uint8Array(Buffer.from(user.id)),
		userName: account,
		userDisplayName: account,
		attestationType: 'none',
		excludeCredentials: existing.map((passkey) => ({
			id: passkey.credentialId,
			transports: transportsOf(passkey)
		})),
		// A passkey signs in on its own: found without a username, and unlocked with a
		// fingerprint, a face or a PIN, so it counts as two factors.
		authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
	});
	challenges.set(options.challenge, { purpose: 'register', userId: user.id });
	return options;
}

/** A failed ceremony is the browser's or the visitor's doing, so it is a breadcrumb only. */
async function ceremony<T extends { verified: boolean }>(run: () => Promise<T>): Promise<T> {
	try {
		const result = await run();
		if (!result.verified) throw new AuthError('passkey_failed');
		return result;
	} catch (err) {
		if (err instanceof AuthError) throw err;
		Sentry.addBreadcrumb({
			category: 'passkey',
			level: 'warning',
			message: err instanceof Error ? err.message : String(err)
		});
		throw new AuthError('passkey_failed');
	}
}

export async function addPasskey(
	userId: string,
	response: RegistrationResponseJSON,
	name: string
): Promise<Passkey> {
	const rp = requireRelyingParty();
	const { registrationInfo } = await ceremony(() =>
		verifyRegistrationResponse({
			response,
			expectedChallenge: spendChallenge('register', userId),
			expectedOrigin: rp.origin,
			expectedRPID: rp.id,
			requireUserVerification: true
		})
	);
	if (!registrationInfo) throw new AuthError('passkey_failed');
	const { credential, credentialBackedUp } = registrationInfo;
	try {
		const [passkey] = await getDB()
			.insert(passkeys)
			.values({
				userId,
				credentialId: credential.id,
				publicKey: Buffer.from(credential.publicKey).toString('base64url'),
				counter: credential.counter,
				transports: credential.transports ?? null,
				backedUp: credentialBackedUp,
				name
			})
			.returning();
		return passkey;
	} catch (err) {
		if (pgConstraintName(err) === 'idx_passkeys_credential_id') {
			throw new AuthError('passkey_exists');
		}
		throw err;
	}
}

export async function renamePasskey(
	userId: string,
	id: string,
	name: string
): Promise<Passkey | undefined> {
	const [passkey] = await getDB()
		.update(passkeys)
		.set({ name })
		.where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)))
		.returning();
	return passkey;
}

export async function removePasskey(userId: string, id: string): Promise<void> {
	await getDB()
		.delete(passkeys)
		.where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)));
}

/** Options to sign in with any passkey of this server; the passkey says who it is. */
export async function passkeySignInOptions() {
	const rp = requireRelyingParty();
	const options = await generateAuthenticationOptions({
		rpID: rp.id,
		userVerification: 'required',
		allowCredentials: []
	});
	challenges.set(options.challenge, { purpose: 'sign-in' });
	return options;
}

export async function passkeyConfirmOptions(userId: string) {
	const rp = requireRelyingParty();
	const options = await generateAuthenticationOptions({
		rpID: rp.id,
		userVerification: 'required',
		allowCredentials: (await listPasskeys(userId)).map((passkey) => ({
			id: passkey.credentialId,
			transports: transportsOf(passkey)
		}))
	});
	challenges.set(options.challenge, { purpose: 'confirm', userId });
	return options;
}

async function verifyAssertion(
	passkey: Passkey,
	response: AuthenticationResponseJSON,
	expectedChallenge: (challenge: string) => boolean
): Promise<void> {
	const rp = requireRelyingParty();
	const { authenticationInfo } = await ceremony(() =>
		verifyAuthenticationResponse({
			response,
			expectedChallenge,
			expectedOrigin: rp.origin,
			expectedRPID: rp.id,
			requireUserVerification: true,
			credential: {
				id: passkey.credentialId,
				publicKey: new Uint8Array(Buffer.from(passkey.publicKey, 'base64url')),
				counter: passkey.counter,
				transports: transportsOf(passkey)
			}
		})
	);
	await getDB()
		.update(passkeys)
		.set({
			counter: authenticationInfo.newCounter,
			backedUp: authenticationInfo.credentialBackedUp,
			lastUsedAt: new Date()
		})
		.where(eq(passkeys.id, passkey.id));
}

export async function verifyPasskeySignIn(response: AuthenticationResponseJSON): Promise<User> {
	requireRelyingParty();
	const db = getDB();
	const [row] = await db
		.select({ passkey: passkeys, user: users })
		.from(passkeys)
		.innerJoin(users, eq(users.id, passkeys.userId))
		.where(eq(passkeys.credentialId, response.id));
	if (!row) throw new AuthError('passkey_unknown');
	await verifyAssertion(row.passkey, response, spendChallenge('sign-in'));

	// Switching local accounts off closes them, whichever way they sign in.
	if (!config.localAccounts.enabled) {
		const providers = await db
			.select({ provider: identities.provider })
			.from(identities)
			.where(eq(identities.userId, row.user.id));
		if (providers.every(({ provider }) => provider === LOCAL_PROVIDER)) {
			throw new AuthError('not_available');
		}
	}
	return row.user;
}

export async function verifyPasskeyConfirmation(
	userId: string,
	response: AuthenticationResponseJSON
): Promise<void> {
	const passkey = (await listPasskeys(userId)).find((p) => p.credentialId === response.id);
	if (!passkey) throw new AuthError('passkey_unknown');
	await verifyAssertion(passkey, response, spendChallenge('confirm', userId));
}
