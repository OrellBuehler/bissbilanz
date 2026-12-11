import { describe, expect, test, vi } from 'vitest';

const apple = vi.hoisted(() => ({ bundleId: undefined as string | undefined }));
vi.mock('$lib/server/env', () => ({ config: { apple } }));

const { nativeProviderIds } = await import('../../src/lib/server/auth-providers');

describe('nativeProviderIds', () => {
	test('offers native Apple sign-in once APPLE_BUNDLE_ID is set', () => {
		apple.bundleId = 'com.bissbilanz.ios';
		expect(nativeProviderIds()).toEqual(['apple']);
	});

	test('offers nothing without a bundle id, or with a blank one', () => {
		apple.bundleId = undefined;
		expect(nativeProviderIds()).toEqual([]);
		apple.bundleId = '  ';
		expect(nativeProviderIds()).toEqual([]);
	});
});
