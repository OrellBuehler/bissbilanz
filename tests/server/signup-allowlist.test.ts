import { describe, expect, test, vi } from 'vitest';

vi.mock('$lib/server/db', () => ({ getDB: vi.fn(), identities: {}, users: {} }));

const { isSignupAllowed } = await import('../../src/lib/server/auth-account');
const { parseLocalAccounts, parseSignupAllowlist, validateEnv } =
	await import('../../src/lib/server/env');

describe('parseSignupAllowlist', () => {
	test('unset or blank means open sign-up', () => {
		expect(parseSignupAllowlist(undefined)).toBeNull();
		expect(parseSignupAllowlist('  ,  ')).toBeNull();
	});

	test('trims, lowercases and drops empty entries', () => {
		expect(parseSignupAllowlist(' Me@Example.com , @Family.CH ,')).toEqual([
			'me@example.com',
			'@family.ch'
		]);
	});
});

describe('parseLocalAccounts', () => {
	const on = { LOCAL_ACCOUNTS_ENABLED: 'true' };

	test('off unless switched on, and then nobody can sign up either', () => {
		expect(parseLocalAccounts({})).toEqual({ enabled: false, signup: false });
		expect(parseLocalAccounts({ LOCAL_ACCOUNTS_ENABLED: 'false' }).enabled).toBe(false);
		expect(parseLocalAccounts({ LOCAL_SIGNUP_ENABLED: 'true' })).toEqual({
			enabled: false,
			signup: false
		});
	});

	test('sign-up is open by default and can be closed', () => {
		expect(parseLocalAccounts(on)).toEqual({ enabled: true, signup: true });
		expect(parseLocalAccounts({ ...on, LOCAL_SIGNUP_ENABLED: 'False' }).signup).toBe(false);
	});

	test('an allowlist of addresses closes it unless it is opened on purpose', () => {
		const listed = { ...on, SIGNUP_ALLOWED_EMAILS: '@family.ch' };
		expect(parseLocalAccounts(listed)).toEqual({ enabled: true, signup: false });
		expect(parseLocalAccounts({ ...listed, LOCAL_SIGNUP_ENABLED: 'true' }).signup).toBe(true);
	});
});

describe('isSignupAllowed', () => {
	const list = ['me@example.com', '@family.ch'];

	test('everyone without a list, even without an email', () => {
		expect(isSignupAllowed({}, null)).toBe(true);
	});

	test('a listed address, any casing', () => {
		expect(isSignupAllowed({ email: 'ME@example.com', emailVerified: true }, list)).toBe(true);
	});

	test('any address of a listed domain, but not its subdomains', () => {
		expect(isSignupAllowed({ email: 'kid@family.ch', emailVerified: true }, list)).toBe(true);
		expect(isSignupAllowed({ email: 'kid@mail.family.ch', emailVerified: true }, list)).toBe(false);
	});

	test('an unlisted address', () => {
		expect(isSignupAllowed({ email: 'other@example.com', emailVerified: true }, list)).toBe(false);
	});

	test('an unverified or missing email', () => {
		expect(isSignupAllowed({ email: 'me@example.com', emailVerified: false }, list)).toBe(false);
		expect(isSignupAllowed({ email: 'me@example.com' }, list)).toBe(false);
		expect(isSignupAllowed({ emailVerified: true }, list)).toBe(false);
	});
});

describe('validateEnv sign-in providers and allowlist', () => {
	const base = {
		DATABASE_URL: 'postgres://user:pass@localhost:5432/bissbilanz',
		SESSION_SECRET: 'a'.repeat(44),
		PUBLIC_APP_URL: 'https://food.example.com'
	};
	const google = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' };

	test('local accounts alone are enough', () => {
		expect(validateEnv({ ...base, LOCAL_ACCOUNTS_ENABLED: 'true' })).toEqual([]);
	});

	test('the local account switches are true or false', () => {
		const problems = validateEnv({
			...base,
			...google,
			LOCAL_ACCOUNTS_ENABLED: 'yes',
			LOCAL_SIGNUP_ENABLED: '1'
		});
		expect(problems).toEqual([
			'LOCAL_ACCOUNTS_ENABLED must be true or false',
			'LOCAL_SIGNUP_ENABLED must be true or false'
		]);
	});

	test('Infomaniak is optional when another provider is configured', () => {
		expect(validateEnv({ ...base, ...google })).toEqual([]);
	});

	test('at least one provider is required', () => {
		expect(validateEnv(base)).toContain(
			'Configure at least one way to sign in: LOCAL_ACCOUNTS_ENABLED=true, INFOMANIAK_*, GOOGLE_* or APPLE_* (web flow)'
		);
	});

	test('APPLE_BUNDLE_ID alone is no web sign-in', () => {
		expect(validateEnv({ ...base, APPLE_BUNDLE_ID: 'com.bissbilanz.ios' })).toContain(
			'Configure at least one way to sign in: LOCAL_ACCOUNTS_ENABLED=true, INFOMANIAK_*, GOOGLE_* or APPLE_* (web flow)'
		);
	});

	test('a half-configured Infomaniak is refused', () => {
		expect(validateEnv({ ...base, ...google, INFOMANIAK_CLIENT_ID: 'x' })).toContain(
			'INFOMANIAK_CLIENT_ID, INFOMANIAK_CLIENT_SECRET, INFOMANIAK_REDIRECT_URI must be set together (or all left unset)'
		);
	});

	test('allowlist entries must be addresses or domains', () => {
		expect(
			validateEnv({ ...base, ...google, SIGNUP_ALLOWED_EMAILS: 'me@example.com, @family.ch' })
		).toEqual([]);
		expect(validateEnv({ ...base, ...google, SIGNUP_ALLOWED_EMAILS: 'example.com' })).toContain(
			'SIGNUP_ALLOWED_EMAILS entry "example.com" must be an address (me@example.com) or a domain (@example.com)'
		);
	});
});

describe('SignupClosedError', () => {
	test('names itself and says why', async () => {
		const { SignupClosedError } = await import('../../src/lib/server/auth-account');
		const e = new SignupClosedError();
		expect(e.name).toBe('SignupClosedError');
		expect(e.message).toMatch(/new accounts/);
	});
});
