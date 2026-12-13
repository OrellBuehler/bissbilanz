import { describe, expect, test, vi } from 'vitest';

const config = vi.hoisted(() => ({
	apple: { bundleId: undefined as string | undefined },
	infomaniak: { clientId: '', clientSecret: '' },
	google: { clientId: '', clientSecret: '' }
}));
vi.mock('$lib/server/env', () => ({ config }));
vi.mock('$lib/server/apple-secret', () => ({ appleConfig: () => null }));

const { nativeProviderIds, defaultProviderId } =
	await import('../../src/lib/server/auth-providers');

describe('nativeProviderIds', () => {
	test('offers native Apple sign-in once APPLE_BUNDLE_ID is set', () => {
		config.apple.bundleId = 'com.bissbilanz.ios';
		expect(nativeProviderIds()).toEqual(['apple']);
	});

	test('offers nothing without a bundle id, or with a blank one', () => {
		config.apple.bundleId = undefined;
		expect(nativeProviderIds()).toEqual([]);
		config.apple.bundleId = '  ';
		expect(nativeProviderIds()).toEqual([]);
	});
});

describe('defaultProviderId', () => {
	test('is Infomaniak when it is configured', () => {
		config.infomaniak = { clientId: 'i', clientSecret: 's' };
		config.google = { clientId: 'g', clientSecret: 's' };
		expect(defaultProviderId()).toBe('infomaniak');
	});

	test('is the first configured provider on a server without Infomaniak', () => {
		config.infomaniak = { clientId: '', clientSecret: '' };
		config.google = { clientId: 'g', clientSecret: 's' };
		expect(defaultProviderId()).toBe('google');
	});
});
