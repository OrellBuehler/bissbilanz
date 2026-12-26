import {
	PASSWORD_MAX_LENGTH,
	PASSWORD_MIN_LENGTH,
	usernameKey,
	type AuthErrorCode
} from '$lib/auth-rules';

// The most used passwords that pass the length rule, so guessing online does not start
// with a hit. Compared without case.
const COMMON_PASSWORDS = new Set([
	'0123456789',
	'0987654321',
	'1029384756',
	'1111111111',
	'1122334455',
	'1234567890',
	'12345678910',
	'123456789a',
	'123456789q',
	'1234567891',
	'123qweasdzxc',
	'1q2w3e4r5t',
	'1q2w3e4r5t6y',
	'1qaz2wsx3edc',
	'aa12345678',
	'abcd123456',
	'abcdefghij',
	'administrator',
	'asdfghjkl1',
	'basketball',
	'bissbilanz',
	'changeme123',
	'football123',
	'hallo12345',
	'iloveyou123',
	'letmein123',
	'password01',
	'password11',
	'password12',
	'password123',
	'password1234',
	'passwort123',
	'passwort1234',
	'q1w2e3r4t5',
	'q1w2e3r4t5y6',
	'qwer123456',
	'qwertyuiop',
	'qwertzuiop',
	'qwerty1234',
	'qwerty12345',
	'qwerty123456',
	'qwertz1234',
	'schweiz123',
	'sommer2026',
	'winter2026',
	'superman123',
	'unbelievable',
	'welcome123',
	'willkommen',
	'willkommen1',
	'zaq12wsxcde3'
]);

/** The same password typed on two keyboards can differ in how accents are composed. */
const normalized = (password: string) => password.normalize('NFKC');

export function passwordProblem(password: string, username?: string): AuthErrorCode | null {
	const value = normalized(password);
	const length = [...value].length;
	if (length < PASSWORD_MIN_LENGTH) return 'password_too_short';
	if (length > PASSWORD_MAX_LENGTH) return 'password_too_long';
	const lower = value.toLowerCase();
	const name = username ? usernameKey(username) : null;
	if (COMMON_PASSWORDS.has(lower) || new Set(lower).size < 4) return 'password_too_common';
	if (name && lower.includes(name) && length - [...name].length < 4) return 'password_too_common';
	return null;
}

export const hashPassword = (password: string): Promise<string> =>
	Bun.password.hash(normalized(password), 'argon2id');

export const verifyPassword = (password: string, hash: string): Promise<boolean> =>
	Bun.password.verify(normalized(password), hash);

let decoy: Promise<string> | undefined;

/** Spends the time of a real check, so an unknown username does not answer faster. */
export async function verifyAgainstNothing(password: string): Promise<false> {
	decoy ??= hashPassword(crypto.randomUUID());
	await verifyPassword(password, await decoy);
	return false;
}
