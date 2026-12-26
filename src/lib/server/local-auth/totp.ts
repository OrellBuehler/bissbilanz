import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// RFC 6238 with the values every authenticator app assumes: SHA-1, 6 digits, 30 seconds.
const DIGITS = 6;
const PERIOD_SECONDS = 30;
/** Accepts the neighbouring steps too, for a phone whose clock is a little off. */
const WINDOW = 1;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
	let bits = 0;
	let value = 0;
	let out = '';
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			out += BASE32[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
		value &= (1 << bits) - 1;
	}
	return bits > 0 ? out + BASE32[(value << (5 - bits)) & 31] : out;
}

export function base32Decode(text: string): Uint8Array {
	const out: number[] = [];
	let bits = 0;
	let value = 0;
	for (const char of text.toUpperCase().replace(/[\s=]/g, '')) {
		const index = BASE32.indexOf(char);
		if (index < 0) throw new Error('Not base32');
		value = (value << 5) | index;
		bits += 5;
		if (bits >= 8) {
			out.push((value >>> (bits - 8)) & 255);
			bits -= 8;
		}
		value &= (1 << bits) - 1;
	}
	return Uint8Array.from(out);
}

export const generateTotpSecret = (): string => base32Encode(randomBytes(20));

export const totpStep = (nowMs: number): number => Math.floor(nowMs / 1000 / PERIOD_SECONDS);

export function totpCode(secret: string, step: number): string {
	const counter = Buffer.alloc(8);
	counter.writeBigUInt64BE(BigInt(step));
	const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
	const offset = mac[mac.length - 1] & 15;
	const truncated = mac.readUInt32BE(offset) & 0x7fffffff;
	return String(truncated % 10 ** DIGITS).padStart(DIGITS, '0');
}

/** The time step `code` belongs to, or null. A step up to `lastUsedStep` is spent. */
export function matchTotp(
	secret: string,
	code: string,
	nowMs: number,
	lastUsedStep: number | null = null
): number | null {
	if (!/^\d{6}$/.test(code)) return null;
	const current = totpStep(nowMs);
	let match: number | null = null;
	for (let step = current - WINDOW; step <= current + WINDOW; step++) {
		const same = timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code));
		if (same && (lastUsedStep === null || step > lastUsedStep)) match ??= step;
	}
	return match;
}

/** What the QR code says (Key URI format). `issuer` is the server, `account` the person. */
export function totpUri(input: { secret: string; issuer: string; account: string }): string {
	const label = `${encodeURIComponent(input.issuer)}:${encodeURIComponent(input.account)}`;
	const params = new URLSearchParams({
		secret: input.secret,
		algorithm: 'SHA1',
		digits: String(DIGITS),
		period: String(PERIOD_SECONDS)
	});
	return `otpauth://totp/${label}?${params}&issuer=${encodeURIComponent(input.issuer)}`;
}
