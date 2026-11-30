import { afterEach, describe, expect, test, vi } from 'vitest';
import { validateEnv } from '$lib/server/env';

const validEnv = {
	DATABASE_URL: 'postgres://user:pass@localhost:5432/bissbilanz',
	INFOMANIAK_CLIENT_ID: 'client-id',
	INFOMANIAK_CLIENT_SECRET: 'client-secret',
	INFOMANIAK_REDIRECT_URI: 'https://app.example.com/api/auth/callback',
	SESSION_SECRET: 'a'.repeat(44),
	PUBLIC_APP_URL: 'https://app.example.com'
};

describe('validateEnv OpenRouter group', () => {
	test('the key is optional and accepted alone', () => {
		expect(validateEnv({ ...validEnv, OPENROUTER_API_KEY: 'sk-or-v1-x' })).toEqual([]);
	});

	test('CLAUDE_MODEL can name an OpenRouter model when the key is set', () => {
		expect(
			validateEnv({
				...validEnv,
				OPENROUTER_API_KEY: 'sk-or-v1-x',
				CLAUDE_MODEL: 'openrouter:google/gemini-2.5-flash'
			})
		).toEqual([]);
	});

	test('an OpenRouter CLAUDE_MODEL needs the key', () => {
		expect(
			validateEnv({ ...validEnv, CLAUDE_MODEL: 'openrouter:google/gemini-2.5-flash' })
		).toContain('CLAUDE_MODEL names an OpenRouter model, so OPENROUTER_API_KEY is required');
		expect(
			validateEnv({
				...validEnv,
				OPENROUTER_API_KEY: '   ',
				CLAUDE_MODEL: 'openrouter:google/gemini-2.5-flash'
			})
		).toContain('CLAUDE_MODEL names an OpenRouter model, so OPENROUTER_API_KEY is required');
	});

	test.each([
		'openrouter:gpt-5',
		'openrouter:openai/gpt-5:online',
		'openrouter:',
		'openrouter:A/b'
	])('rejects the OpenRouter model %s', (model) => {
		expect(validateEnv({ ...validEnv, OPENROUTER_API_KEY: 'k', CLAUDE_MODEL: model })).toContain(
			'CLAUDE_MODEL must look like openrouter:<author>/<model> (not :online)'
		);
	});
});

describe('OpenRouter config', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.resetModules();
	});

	test('reads a trimmed key and treats a blank one as unset', async () => {
		vi.resetModules();
		vi.stubEnv('OPENROUTER_API_KEY', ' sk-or-v1-x ');
		expect((await import('$lib/server/env')).config.openrouter.apiKey).toBe('sk-or-v1-x');
		vi.resetModules();
		vi.stubEnv('OPENROUTER_API_KEY', '   ');
		expect((await import('$lib/server/env')).config.openrouter.apiKey).toBeUndefined();
	});
});
