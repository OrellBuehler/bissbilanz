import { describe, expect, test } from 'vitest';
import { lostWrites, oldestServed, servedReleases } from '../../scripts/api/released';

describe('released app builds', () => {
	test('are served from the lowest minimum of any platform on', () => {
		expect(oldestServed({})).toBe('1.52.0');
		expect(oldestServed({ ios: '2.4.0' })).toBe('1.52.0');
		expect(
			oldestServed({
				web: '2.10.0',
				android: '2.9.0',
				wearos: '2.9.0',
				ios: '2.4.0',
				watchos: '2.4.0'
			})
		).toBe('2.4.0');
	});

	test('are the release tags in version order', () => {
		const tags = ['v2.10.0', 'v2.9.0', 'v1.51.0', 'v1.52.0', 'v2.11.0-rc.1', 'mobile-1', ''];
		expect(servedReleases(tags, '1.52.0')).toEqual(['v1.52.0', 'v2.9.0', 'v2.10.0']);
	});

	test('keep their recorded writes until they are locked out', () => {
		const ios = { name: 'a', client: 'ios 2.0.4', body: { servings: 1 } };
		const android = { name: 'b', client: 'android 1.50.0', body: {} };
		expect(lostWrites([ios, android], [android, ios], {})).toEqual([]);
		expect(
			lostWrites([ios, android], [{ ...ios, body: { servings: 2 } } as typeof ios], {})
		).toEqual([ios, android]);
		expect(lostWrites([ios, android], [ios], { android: '2.0.0' })).toEqual([]);
	});
});
