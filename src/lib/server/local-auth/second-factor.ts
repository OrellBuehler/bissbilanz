import { createHash, randomInt } from 'node:crypto';
import * as Sentry from '@sentry/sveltekit';
import { and, count, eq, isNull, lt, or } from 'drizzle-orm';
import { getDB, recoveryCodes, totpCredentials } from '../db';
import { config } from '../env';
import { decryptToken, encryptToken } from '../token-crypto';
import { AuthError } from './errors';
import { generateTotpSecret, matchTotp, totpUri } from './totp';

const RECOVERY_CODE_COUNT = 10;
const RECOVERY_CODE_LENGTH = 16;
// No I, L, O, U, 0 or 1: easy to misread on paper.
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

type Tx = Parameters<Parameters<ReturnType<typeof getDB>['transaction']>[0]>[0];

const plain = (code: string) => code.toUpperCase().replace(/[\s-]/g, '');

// The codes are random enough (78 bits) that a plain hash cannot be searched, and unlike
// the authenticator secret they keep working when SESSION_SECRET changes.
const hashRecoveryCode = (code: string) => createHash('sha256').update(plain(code)).digest('hex');

function generateRecoveryCode(): string {
	const chars = Array.from(
		{ length: RECOVERY_CODE_LENGTH },
		() => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]
	).join('');
	return chars.match(/.{4}/g)!.join('-');
}

async function replaceRecoveryCodes(tx: Tx, userId: string): Promise<string[]> {
	const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
	await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
	await tx
		.insert(recoveryCodes)
		.values(codes.map((code) => ({ userId, codeHash: hashRecoveryCode(code) })));
	return codes;
}

export async function isSecondFactorEnabled(userId: string): Promise<boolean> {
	const [row] = await getDB()
		.select({ confirmedAt: totpCredentials.confirmedAt })
		.from(totpCredentials)
		.where(eq(totpCredentials.userId, userId));
	return row?.confirmedAt != null;
}

export async function recoveryCodesLeft(userId: string): Promise<number> {
	const [row] = await getDB()
		.select({ left: count() })
		.from(recoveryCodes)
		.where(and(eq(recoveryCodes.userId, userId), isNull(recoveryCodes.usedAt)));
	return row?.left ?? 0;
}

/** Makes a new secret. It asks for nothing at sign-in until `enableSecondFactor` saw a code. */
export async function startSecondFactor(
	userId: string,
	account: string
): Promise<{ secret: string; uri: string }> {
	const secret = generateTotpSecret();
	const encrypted = await encryptToken(secret, config.session.secret);
	const [row] = await getDB()
		.insert(totpCredentials)
		.values({ userId, secret: encrypted })
		.onConflictDoUpdate({
			target: totpCredentials.userId,
			set: { secret: encrypted, lastUsedStep: null, createdAt: new Date() },
			setWhere: isNull(totpCredentials.confirmedAt)
		})
		.returning({ userId: totpCredentials.userId });
	if (!row) throw new AuthError('already_enabled');
	const { hostname } = new URL(config.app.url);
	return { secret, uri: totpUri({ secret, issuer: `Bissbilanz (${hostname})`, account }) };
}

async function readSecret(encrypted: string, userId: string): Promise<string | null> {
	try {
		return await decryptToken(encrypted, config.session.secret);
	} catch (err) {
		// SESSION_SECRET changed since: only the recovery codes work now.
		Sentry.captureException(err, { level: 'warning', extra: { userId } });
		return null;
	}
}

/** Checks a code from the authenticator app and spends it. */
async function spendTotp(userId: string, code: string, confirmed: boolean): Promise<boolean> {
	const db = getDB();
	const [row] = await db.select().from(totpCredentials).where(eq(totpCredentials.userId, userId));
	if (!row || (row.confirmedAt !== null) !== confirmed) return false;
	const secret = await readSecret(row.secret, userId);
	const step = secret ? matchTotp(secret, code, Date.now(), row.lastUsedStep) : null;
	if (step === null) return false;
	const spent = await db
		.update(totpCredentials)
		.set({ lastUsedStep: step })
		.where(
			and(
				eq(totpCredentials.userId, userId),
				eq(totpCredentials.secret, row.secret),
				or(isNull(totpCredentials.lastUsedStep), lt(totpCredentials.lastUsedStep, step))
			)
		)
		.returning({ userId: totpCredentials.userId });
	return spent.length > 0;
}

/** Turns two-factor sign-in on with a first code, and returns the recovery codes once. */
export async function enableSecondFactor(userId: string, code: string): Promise<string[]> {
	if (await isSecondFactorEnabled(userId)) throw new AuthError('already_enabled');
	if (!(await spendTotp(userId, plain(code), false))) throw new AuthError('invalid_code');
	return getDB().transaction(async (tx) => {
		const enabled = await tx
			.update(totpCredentials)
			.set({ confirmedAt: new Date() })
			.where(and(eq(totpCredentials.userId, userId), isNull(totpCredentials.confirmedAt)))
			.returning({ userId: totpCredentials.userId });
		if (enabled.length === 0) throw new AuthError('already_enabled');
		return replaceRecoveryCodes(tx, userId);
	});
}

export async function disableSecondFactor(userId: string): Promise<void> {
	await getDB().transaction(async (tx) => {
		await tx.delete(totpCredentials).where(eq(totpCredentials.userId, userId));
		await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
	});
}

export async function renewRecoveryCodes(userId: string): Promise<string[]> {
	if (!(await isSecondFactorEnabled(userId))) throw new AuthError('not_enabled');
	return getDB().transaction((tx) => replaceRecoveryCodes(tx, userId));
}

/** A code from the authenticator app or an unused recovery code; either works once. */
export async function verifySecondFactor(userId: string, input: string): Promise<boolean> {
	const code = plain(input);
	if (/^\d{6}$/.test(code)) return spendTotp(userId, code, true);
	if (code.length !== RECOVERY_CODE_LENGTH) return false;
	const spent = await getDB()
		.update(recoveryCodes)
		.set({ usedAt: new Date() })
		.where(
			and(
				eq(recoveryCodes.userId, userId),
				eq(recoveryCodes.codeHash, hashRecoveryCode(code)),
				isNull(recoveryCodes.usedAt)
			)
		)
		.returning({ id: recoveryCodes.id });
	return spent.length > 0;
}
