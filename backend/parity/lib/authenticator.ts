import { createHash, createHmac, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const b64 = (data: Uint8Array) => Buffer.from(data).toString('base64url');
const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest();

const head = (major: number, n: number) =>
	n < 24
		? [(major << 5) | n]
		: n < 256
			? [(major << 5) | 24, n]
			: [(major << 5) | 25, n >> 8, n & 0xff];

/** Just the CBOR an authenticator writes: integers, strings, bytes, lists and maps. */
export const cbor = (value: unknown): Buffer => {
	if (typeof value === 'number') {
		return Buffer.from(value < 0 ? head(1, -value - 1) : head(0, value));
	}
	if (typeof value === 'string') {
		return Buffer.concat([Buffer.from(head(3, Buffer.byteLength(value))), Buffer.from(value)]);
	}
	if (value instanceof Uint8Array) {
		return Buffer.concat([Buffer.from(head(2, value.length)), value]);
	}
	if (Array.isArray(value)) {
		return Buffer.concat([Buffer.from(head(4, value.length)), ...value.map(cbor)]);
	}
	const entries =
		value instanceof Map ? [...value] : Object.entries(value as Record<string, unknown>);
	return Buffer.concat([
		Buffer.from(head(5, entries.length)),
		...entries.flatMap(([key, item]) => [cbor(key), cbor(item)])
	]);
};

export type Ceremony = {
	origin?: string;
	rpId?: string;
	challenge?: string;
	type?: string;
	/** User present 0x01, verified 0x04, backup eligible 0x08, backed up 0x10. */
	flags?: number;
	counter?: number;
	crossOrigin?: boolean;
	topOrigin?: string;
	/** Instead of the attestation statement; `undefined` leaves it out. */
	attStmt?: unknown;
};

/** A software passkey: one ES256 credential that answers options as a browser would. */
export class Authenticator {
	readonly credentialId: Buffer;
	private readonly keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });

	constructor(
		readonly defaults: { origin: string; rpId: string },
		idLength = 32
	) {
		this.credentialId = randomBytes(idLength);
	}

	get id() {
		return b64(this.credentialId);
	}

	private publicKey() {
		const jwk = this.keys.publicKey.export({ format: 'jwk' });
		return cbor(
			new Map<number, unknown>([
				[1, 2],
				[3, -7],
				[-1, 1],
				[-2, Buffer.from(jwk.x!, 'base64url')],
				[-3, Buffer.from(jwk.y!, 'base64url')]
			])
		);
	}

	private clientData(type: string, options: { challenge: string }, c: Ceremony) {
		return Buffer.from(
			JSON.stringify({
				type: c.type ?? type,
				challenge: c.challenge ?? options.challenge,
				origin: c.origin ?? this.defaults.origin,
				crossOrigin: c.crossOrigin ?? false,
				topOrigin: c.topOrigin
			})
		);
	}

	private authData(flags: number, c: Ceremony, attested?: Buffer) {
		const counter = Buffer.alloc(4);
		counter.writeUInt32BE(c.counter ?? 0);
		return Buffer.concat([
			sha256(c.rpId ?? this.defaults.rpId),
			Buffer.from([c.flags ?? flags]),
			counter,
			attested ?? Buffer.alloc(0)
		]);
	}

	private signature(data: Buffer) {
		return sign('sha256', data, this.keys.privateKey);
	}

	/** The answer to registration options, attested with nothing or by itself. */
	register(options: { challenge: string }, c: Ceremony = {}, format: 'none' | 'packed' = 'none') {
		const length = Buffer.alloc(2);
		length.writeUInt16BE(this.credentialId.length);
		const attested = Buffer.concat([Buffer.alloc(16), length, this.credentialId, this.publicKey()]);
		const authData = this.authData(0x5d, c, attested);
		const clientData = this.clientData('webauthn.create', options, c);
		const statement =
			format === 'none'
				? {}
				: { alg: -7, sig: this.signature(Buffer.concat([authData, sha256(clientData)])) };
		return {
			id: this.id,
			rawId: this.id,
			type: 'public-key',
			clientExtensionResults: { credProps: { rk: true } },
			authenticatorAttachment: 'platform',
			response: {
				clientDataJSON: b64(clientData),
				attestationObject: b64(
					cbor({
						fmt: format,
						...('attStmt' in c
							? c.attStmt === undefined
								? {}
								: { attStmt: c.attStmt }
							: { attStmt: statement }),
						authData
					})
				),
				transports: ['internal', 'hybrid']
			}
		};
	}

	/** The answer to sign-in options. */
	assert(options: { challenge: string }, c: Ceremony = {}) {
		const authData = this.authData(0x1d, c);
		const clientData = this.clientData('webauthn.get', options, c);
		return {
			id: this.id,
			rawId: this.id,
			type: 'public-key',
			clientExtensionResults: {},
			response: {
				clientDataJSON: b64(clientData),
				authenticatorData: b64(authData),
				signature: b64(this.signature(Buffer.concat([authData, sha256(clientData)]))),
				userHandle: b64(Buffer.from('someone'))
			}
		};
	}
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** The code an authenticator app shows for a Base32 secret, `steps` periods from now. */
export const totp = (secret: string, steps = 0, now = Date.now()) => {
	let bits = '';
	for (const c of secret) bits += BASE32.indexOf(c).toString(2).padStart(5, '0');
	const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
	const counter = Buffer.alloc(8);
	counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000) + steps));
	const mac = createHmac('sha1', key).update(counter).digest();
	const offset = mac[mac.length - 1] & 0x0f;
	return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
};
