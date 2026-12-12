import { afterEach, describe, expect, test, vi } from 'vitest';
import { parseDatabaseConfig, validateEnv } from '../../src/lib/server/env';

describe('parseDatabaseConfig', () => {
	test('uses defaults when env vars are missing', () => {
		const config = parseDatabaseConfig({
			DATABASE_URL: 'postgres://user:pass@localhost:5432/bissbilanz'
		});

		expect(config.poolMax).toBe(5);
		expect(config.idleTimeoutSeconds).toBe(300);
		expect(config.connectTimeoutSeconds).toBe(10);
		expect(config.statementTimeoutMs).toBe(30_000);
		expect(config.maxLifetimeSeconds).toBe(1800);
		expect(config.applicationName).toBe('bissbilanz');
	});

	test('parses numeric overrides', () => {
		const config = parseDatabaseConfig({
			DATABASE_URL: 'postgres://user:pass@localhost:5432/bissbilanz',
			DATABASE_POOL_MAX: '25',
			DATABASE_IDLE_TIMEOUT_SECONDS: '60',
			DATABASE_CONNECT_TIMEOUT_SECONDS: '5',
			DATABASE_STATEMENT_TIMEOUT_MS: '5000',
			DATABASE_MAX_LIFETIME_SECONDS: '600',
			DATABASE_APPLICATION_NAME: 'bissbilanz-prod'
		});

		expect(config.poolMax).toBe(25);
		expect(config.idleTimeoutSeconds).toBe(60);
		expect(config.connectTimeoutSeconds).toBe(5);
		expect(config.statementTimeoutMs).toBe(5000);
		expect(config.maxLifetimeSeconds).toBe(600);
		expect(config.applicationName).toBe('bissbilanz-prod');
	});
});

describe('validateEnv', () => {
	const validEnv = {
		DATABASE_URL: 'postgres://user:pass@localhost:5432/bissbilanz',
		INFOMANIAK_CLIENT_ID: 'client-id',
		INFOMANIAK_CLIENT_SECRET: 'client-secret',
		INFOMANIAK_REDIRECT_URI: 'https://app.example.com/api/auth/callback',
		SESSION_SECRET: 'a'.repeat(44),
		PUBLIC_APP_URL: 'https://app.example.com'
	};

	test('returns no problems for a valid env', () => {
		expect(validateEnv(validEnv)).toEqual([]);
	});

	test('reports every missing required var', () => {
		const problems = validateEnv({});
		expect(problems).toContain('DATABASE_URL is required');
		expect(problems).toContain('INFOMANIAK_CLIENT_ID is required');
		expect(problems).toContain('INFOMANIAK_CLIENT_SECRET is required');
		expect(problems).toContain('INFOMANIAK_REDIRECT_URI is required');
		expect(problems).toContain('SESSION_SECRET is required');
		expect(problems).toContain('PUBLIC_APP_URL is required');
	});

	test('rejects short SESSION_SECRET', () => {
		expect(validateEnv({ ...validEnv, SESSION_SECRET: 'short' })).toContain(
			'SESSION_SECRET must be at least 32 characters'
		);
	});

	test('rejects non-postgres DATABASE_URL', () => {
		expect(validateEnv({ ...validEnv, DATABASE_URL: 'mysql://x' })).toContain(
			'DATABASE_URL must be a postgres:// connection string'
		);
	});

	test('allows optional providers to be entirely absent', () => {
		expect(validateEnv(validEnv)).toEqual([]);
	});

	test('accepts an optional provider when both credentials are set', () => {
		expect(
			validateEnv({ ...validEnv, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' })
		).toEqual([]);
	});

	test('rejects a half-configured optional provider', () => {
		expect(validateEnv({ ...validEnv, GOOGLE_CLIENT_ID: 'id' })).toContain(
			'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together (or both left unset)'
		);
		expect(validateEnv({ ...validEnv, GOOGLE_CLIENT_SECRET: 'secret' })).toContain(
			'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together (or both left unset)'
		);
	});

	test('rejects TEST_MODE in production', () => {
		expect(validateEnv({ ...validEnv, TEST_MODE: 'true', NODE_ENV: 'production' })).toContain(
			'TEST_MODE must not be enabled in production'
		);
	});

	test('allows TEST_MODE outside production when TEST_AUTH_TOKEN is set', () => {
		expect(validateEnv({ ...validEnv, TEST_MODE: 'true', TEST_AUTH_TOKEN: 'some-token' })).toEqual(
			[]
		);
	});

	test('requires TEST_AUTH_TOKEN when TEST_MODE is enabled', () => {
		expect(validateEnv({ ...validEnv, TEST_MODE: 'true' })).toContain(
			'TEST_AUTH_TOKEN is required when TEST_MODE is enabled'
		);
	});

	describe('APNs widget push', () => {
		const pemLine = (kind: string) => `-----${kind} PRIVATE KEY-----`;
		const apns = {
			APNS_KEY_ID: 'ABC123DEFG',
			APNS_TEAM_ID: 'TEAM123456',
			APNS_PRIVATE_KEY: `${pemLine('BEGIN')}\\nabc\\n${pemLine('END')}`,
			APNS_BUNDLE_ID: 'com.example.app'
		};

		test('accepts a complete configuration', () => {
			expect(validateEnv({ ...validEnv, ...apns })).toEqual([]);
		});

		test('rejects a partial configuration', () => {
			expect(validateEnv({ ...validEnv, APNS_KEY_ID: apns.APNS_KEY_ID })).toContain(
				'APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY, APNS_BUNDLE_ID must be set together (or all left unset)'
			);
		});

		test('rejects malformed values', () => {
			const problems = validateEnv({
				...validEnv,
				APNS_KEY_ID: 'short',
				APNS_TEAM_ID: 'lowercase12',
				APNS_PRIVATE_KEY: 'not a key',
				APNS_BUNDLE_ID: 'nodots'
			});
			expect(problems).toEqual([
				'APNS_KEY_ID must be the 10-character identifier from the developer account',
				'APNS_TEAM_ID must be the 10-character identifier from the developer account',
				'APNS_PRIVATE_KEY must be the contents of the .p8 key file',
				'APNS_BUNDLE_ID must be the iOS app bundle id, such as com.example.app'
			]);
		});
	});

	describe('Swiss Food Composition Database switch', () => {
		test.each(['', ' ', 'true', 'false', 'FALSE', ' True '])('accepts %j', (value) => {
			expect(validateEnv({ ...validEnv, SWISS_FOOD_DATABASE_ENABLED: value })).toEqual([]);
		});

		test.each(['0', 'off', 'no', 'disabled'])('rejects %j instead of staying on', (value) => {
			expect(validateEnv({ ...validEnv, SWISS_FOOD_DATABASE_ENABLED: value })).toEqual([
				'SWISS_FOOD_DATABASE_ENABLED must be true or false'
			]);
		});
	});
});

describe('Swiss Food Composition Database config', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.resetModules();
	});

	const enabledWith = async (value: string | undefined) => {
		vi.resetModules();
		vi.stubEnv('SWISS_FOOD_DATABASE_ENABLED', value);
		const { config } = await import('../../src/lib/server/env');
		return config.swissFoods.enabled;
	};

	test('on unless set to false', async () => {
		expect(await enabledWith(undefined)).toBe(true);
		expect(await enabledWith('')).toBe(true);
		expect(await enabledWith('true')).toBe(true);
		expect(await enabledWith('false')).toBe(false);
		expect(await enabledWith(' FALSE ')).toBe(false);
	});
});
