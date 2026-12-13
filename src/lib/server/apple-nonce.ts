import { createHash } from 'node:crypto';

/**
 * The nonce the iOS app hands Apple when it signs in at a self-hosted server: the raw
 * nonce tied to the address of that server. Every Bissbilanz server accepts identity
 * tokens for the same audience (the app's bundle id), so without this a server someone
 * signs in at could replay the token and the raw nonce to another one, the official
 * server included. A token bound to one address fails everywhere else.
 *
 * The leading 0xff byte is in no UTF-8 string, so the result can never equal the plain
 * SHA-256 of a raw nonce, which is what a sign-in without `server_origin` is checked
 * against. The 0x00 byte keeps address and nonce apart.
 */
export function boundAppleNonce(rawNonce: string, serverOrigin: string): string {
	return createHash('sha256')
		.update(Uint8Array.of(0xff))
		.update(serverOrigin, 'utf8')
		.update(Uint8Array.of(0x00))
		.update(rawNonce, 'utf8')
		.digest('hex');
}

const originOf = (value: string): string | null => {
	if (!URL.canParse(value)) return null;
	const { protocol, origin } = new URL(value);
	return protocol === 'https:' || protocol === 'http:' ? origin : null;
};

/** Whether `serverOrigin`, as the app sent it, is this server's own address (PUBLIC_APP_URL). */
export function isOwnOrigin(serverOrigin: string, appUrl: string): boolean {
	const own = originOf(appUrl);
	return own !== null && originOf(serverOrigin) === own;
}
