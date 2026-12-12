import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { boundAppleNonce, isOwnOrigin } from '../../src/lib/server/apple-nonce';

const raw = '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0';
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

describe('boundAppleNonce', () => {
	test('differs for every server address', () => {
		expect(boundAppleNonce(raw, 'https://food.example.com')).not.toBe(
			boundAppleNonce(raw, 'https://other.example.org')
		);
	});

	// A sign-in without server_origin is checked against sha256(nonce), and the nonce
	// is whatever string the request carries. No such string may reproduce a bound
	// value, or a server could replay a token it was given through that check.
	test('is no plain SHA-256 of a string a request could send as its nonce', () => {
		const origin = 'https://evil.example';
		const bound = boundAppleNonce(raw, origin);
		for (const candidate of [
			raw,
			`${origin}${raw}`,
			`${origin}\u0000${raw}`,
			`ÿ${origin}\u0000${raw}`,
			`�${origin}\u0000${raw}`,
			`\ud800${origin}\u0000${raw}`
		]) {
			expect(sha256(candidate)).not.toBe(bound);
		}
	});

	test('keeps the address and the nonce apart', () => {
		expect(boundAppleNonce('bc', 'https://a')).not.toBe(boundAppleNonce('c', 'https://ab'));
	});
});

describe('isOwnOrigin', () => {
	const own = 'https://food.example.com';

	test.each([
		'https://food.example.com',
		'https://food.example.com/',
		'https://FOOD.Example.com',
		'https://food.example.com:443'
	])('%s is this server', (origin) => {
		expect(isOwnOrigin(origin, own)).toBe(true);
	});

	test('a host outside ASCII matches its punycode form', () => {
		expect(isOwnOrigin('https://bücher.example', 'https://xn--bcher-kva.example')).toBe(true);
	});

	test('PUBLIC_APP_URL may carry a trailing slash or a path', () => {
		expect(isOwnOrigin(own, 'https://food.example.com/')).toBe(true);
		expect(isOwnOrigin('https://food.example.com:8443', 'https://food.example.com:8443/app')).toBe(
			true
		);
	});

	test.each([
		'https://evil.example',
		'https://food.example.com.evil.example',
		'https://evil.example/https://food.example.com',
		'https://food.example.com@evil.example',
		'http://food.example.com',
		'https://food.example.com:8443',
		'food.example.com',
		'',
		'https://food.example.com\u0000.evil.example'
	])('%s is not', (origin) => {
		expect(isOwnOrigin(origin, own)).toBe(false);
	});

	test('nothing matches an address that is no http(s) URL', () => {
		expect(isOwnOrigin('foo://x', 'foo://x')).toBe(false);
		expect(isOwnOrigin('', '')).toBe(false);
	});
});
