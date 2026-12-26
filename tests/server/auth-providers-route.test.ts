import { describe, expect, test, vi } from 'vitest';
import { expectResponseContract } from '../helpers/contract';

vi.mock('$lib/server/auth-providers', () => ({
	enabledProviderIds: () => ['infomaniak', 'google'],
	nativeProviderIds: () => nativeProviders
}));

const config = vi.hoisted(() => ({
	localAccounts: { enabled: false, signup: false },
	app: { url: 'https://food.example.com' }
}));
vi.mock('$lib/server/env', () => ({ config }));
vi.mock('$lib/server/db', () => ({}));

let nativeProviders: string[] = [];

const providersModule = await import('../../src/routes/api/auth/providers/+server');

describe('public providers route', () => {
	test('lists enabled providers without requiring a user', async () => {
		const response = await providersModule.GET({ locals: {} } as any);
		await expectResponseContract('GET', '/api/auth/providers', response);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			providers: ['infomaniak', 'google'],
			nativeProviders: [],
			localAccounts: false,
			passkeys: true
		});
	});

	test('lists native Sign in with Apple separately from the web flows', async () => {
		nativeProviders = ['apple'];
		const response = await providersModule.GET({ locals: {} } as any);
		await expectResponseContract('GET', '/api/auth/providers', response);
		expect(await response.json()).toEqual({
			providers: ['infomaniak', 'google'],
			nativeProviders: ['apple'],
			localAccounts: false,
			passkeys: true
		});
		nativeProviders = [];
	});

	test('says when the server has accounts of its own', async () => {
		config.localAccounts.enabled = true;
		const response = await providersModule.GET({ locals: {} } as any);
		expect(await response.json()).toMatchObject({ localAccounts: true });
		config.localAccounts.enabled = false;
	});

	test.each([
		['http://localhost:4000', true],
		['http://food.example.com', false],
		['https://192.168.1.10', false],
		['https://[::1]:3000', false]
	])('offers passkeys only where browsers allow them: %s', async (url, passkeys) => {
		config.app.url = url;
		const response = await providersModule.GET({ locals: {} } as any);
		expect(await response.json()).toMatchObject({ passkeys });
		config.app.url = 'https://food.example.com';
	});
});
