import { describe, expect, test } from 'vitest';
import { usernameKey } from '../../src/lib/auth-rules';
import {
	hashPassword,
	passwordProblem,
	verifyAgainstNothing,
	verifyPassword
} from '../../src/lib/server/local-auth/password';
import {
	base32Decode,
	base32Encode,
	generateTotpSecret,
	matchTotp,
	totpCode,
	totpStep,
	totpUri
} from '../../src/lib/server/local-auth/totp';
import { deviceName } from '../../src/lib/server/local-auth/summary';

describe('TOTP', () => {
	// RFC 6238 appendix B, SHA-1, cut to six digits.
	const secret = base32Encode(new TextEncoder().encode('12345678901234567890'));
	test.each([
		[59, '287082'],
		[1111111109, '081804'],
		[1111111111, '050471'],
		[1234567890, '005924'],
		[2000000000, '279037'],
		[20000000000, '353130']
	])('at %i seconds the code is %s', (seconds, code) => {
		expect(totpCode(secret, totpStep(seconds * 1000))).toBe(code);
		expect(matchTotp(secret, code, seconds * 1000)).toBe(totpStep(seconds * 1000));
	});

	test('accepts the step before and after, not two away', () => {
		const now = 1_800_000_000_000;
		const step = totpStep(now);
		expect(matchTotp(secret, totpCode(secret, step - 1), now)).toBe(step - 1);
		expect(matchTotp(secret, totpCode(secret, step + 1), now)).toBe(step + 1);
		expect(matchTotp(secret, totpCode(secret, step - 2), now)).toBeNull();
		expect(matchTotp(secret, totpCode(secret, step + 2), now)).toBeNull();
	});

	test('a spent step is refused, and so is every earlier one', () => {
		const now = 1_800_000_000_000;
		const step = totpStep(now);
		expect(matchTotp(secret, totpCode(secret, step), now, step)).toBeNull();
		expect(matchTotp(secret, totpCode(secret, step - 1), now, step)).toBeNull();
		expect(matchTotp(secret, totpCode(secret, step + 1), now, step)).toBe(step + 1);
	});

	test('anything but six digits is no code', () => {
		for (const code of ['', '12345', '1234567', '12345a', '１２３４５６']) {
			expect(matchTotp(secret, code, 59_000)).toBeNull();
		}
	});

	test('base32 matches RFC 4648 and round-trips', () => {
		const text = (value: string) => new TextEncoder().encode(value);
		expect(base32Encode(text('foobar'))).toBe('MZXW6YTBOI');
		expect(base32Encode(text('foob'))).toBe('MZXW6YQ');
		expect(base32Decode('mzxw 6ytb oi==')).toEqual(text('foobar'));
		const made = generateTotpSecret();
		expect(made).toMatch(/^[A-Z2-7]{32}$/);
		expect(base32Encode(base32Decode(made))).toBe(made);
		expect(() => base32Decode('1')).toThrow();
	});

	test('the QR code names the server and the account', () => {
		const uri = totpUri({ secret: 'ABC', issuer: 'Bissbilanz (food.example.com)', account: 'a b' });
		expect(uri).toMatch(/^otpauth:\/\/totp\/Bissbilanz%20\(food\.example\.com\):a%20b\?/);
		const params = new URL(uri).searchParams;
		expect(params.get('secret')).toBe('ABC');
		expect(params.get('issuer')).toBe('Bissbilanz (food.example.com)');
	});
});

describe('usernames', () => {
	test('are compared in lower case, without outer spaces', () => {
		expect(usernameKey(' Anna.B ')).toBe('anna.b');
		expect(usernameKey('me@example.com')).toBe('me@example.com');
	});

	test.each(['', 'ab', '.anna', 'an na', 'änna', 'a'.repeat(65), 'anna\u200b'])(
		'refuses %j',
		(name) => expect(usernameKey(name)).toBeNull()
	);
});

describe('passwords', () => {
	test('the rules', () => {
		expect(passwordProblem('kurz')).toBe('password_too_short');
		expect(passwordProblem('x'.repeat(257))).toBe('password_too_long');
		expect(passwordProblem('Password123')).toBe('password_too_common');
		expect(passwordProblem('aaaaaaaaaaaa')).toBe('password_too_common');
		expect(passwordProblem('orellbuehler1', 'OrellBuehler')).toBe('password_too_common');
		expect(passwordProblem('three brown horses', 'orell')).toBeNull();
	});

	test('length counts characters, not code units', () => {
		expect(passwordProblem('🥐🥐🥨🥖🧀')).toBe('password_too_short');
	});

	test('are hashed with argon2id and match however accents are typed', async () => {
		const hash = await hashPassword('Zürcher Gschnätzlets');
		expect(hash).toMatch(/^\$argon2id\$/);
		expect(await verifyPassword('Zürcher Gschnätzlets'.normalize('NFD'), hash)).toBe(true);
		expect(await verifyPassword('Zurcher Gschnatzlets', hash)).toBe(false);
		expect(await verifyAgainstNothing('anything')).toBe(false);
	});
});

test('a passkey is first named after its device', () => {
	expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)')).toBe('iPhone');
	expect(deviceName('Mozilla/5.0 (Linux; Android 16; Pixel 10)')).toBe('Android');
	expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('Mac');
	expect(deviceName('curl/8')).toBe('Passkey');
});
