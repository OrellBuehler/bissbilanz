import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest();

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const BACKUP_ELIGIBLE = 0x08;
const BACKED_UP = 0x10;
const HAS_CREDENTIAL = 0x40;

/** A passkey in software: makes and uses one ES256 credential like a phone would. */
export function createAuthenticator(input: { origin: string; rpId: string }) {
	const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
	const credentialId = randomBytes(32);
	const { origin, rpId } = input;
	let counter = 0;
	let userHandle: string | undefined;

	const clientData = (type: string, challenge: string, from: string) =>
		Buffer.from(JSON.stringify({ type, challenge, origin: from, crossOrigin: false }));

	const authData = (flags: number, extra: Uint8Array = new Uint8Array()) => {
		const count = Buffer.alloc(4);
		count.writeUInt32BE(counter);
		return Buffer.concat([sha256(rpId), Buffer.from([flags]), count, extra]);
	};

	const envelope = {
		id: b64(credentialId),
		rawId: b64(credentialId),
		type: 'public-key' as const,
		clientExtensionResults: {}
	};

	return {
		id: envelope.id,

		register(options: { challenge: string; user: { id: string } }): RegistrationResponseJSON {
			userHandle = options.user.id;
			const jwk = publicKey.export({ format: 'jwk' });
			const cose = isoCBOR.encode(
				new Map<number, number | Uint8Array>([
					[1, 2],
					[3, -7],
					[-1, 1],
					[-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))],
					[-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))]
				])
			);
			const idLength = Buffer.alloc(2);
			idLength.writeUInt16BE(credentialId.length);
			const data = authData(
				USER_PRESENT | USER_VERIFIED | BACKUP_ELIGIBLE | BACKED_UP | HAS_CREDENTIAL,
				Buffer.concat([Buffer.alloc(16), idLength, credentialId, cose])
			);
			const attestation = isoCBOR.encode(
				new Map<string, unknown>([
					['fmt', 'none'],
					['attStmt', new Map()],
					['authData', new Uint8Array(data)]
				]) as never
			);
			return {
				...envelope,
				response: {
					clientDataJSON: b64(clientData('webauthn.create', options.challenge, origin)),
					attestationObject: b64(attestation),
					transports: ['internal', 'hybrid']
				}
			};
		},

		sign(
			options: { challenge: string },
			tweak: { origin?: string; userVerified?: boolean } = {}
		): AuthenticationResponseJSON {
			counter += 1;
			const flags =
				USER_PRESENT |
				(tweak.userVerified === false ? 0 : USER_VERIFIED) |
				BACKUP_ELIGIBLE |
				BACKED_UP;
			const data = authData(flags);
			const client = clientData('webauthn.get', options.challenge, tweak.origin ?? origin);
			const signature = createSign('sha256')
				.update(Buffer.concat([data, sha256(client)]))
				.sign(privateKey);
			return {
				...envelope,
				response: {
					clientDataJSON: b64(client),
					authenticatorData: b64(data),
					signature: b64(signature),
					userHandle
				}
			};
		}
	};
}
