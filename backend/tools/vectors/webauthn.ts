import 'reflect-metadata';
import {
	constants,
	createHash,
	generateKeyPairSync,
	sign,
	webcrypto,
	KeyObject,
	type JsonWebKey
} from 'node:crypto';
import { gzipSync } from 'node:zlib';
import * as x509 from '@peculiar/x509';
import {
	SettingsService,
	verifyAuthenticationResponse,
	verifyRegistrationResponse
} from '@simplewebauthn/server';
import { cbor } from '../../parity/lib/authenticator';
import { write } from './lib';

x509.cryptoProvider.set(webcrypto as Crypto);

const ORIGIN = 'https://vectors.example';
const RP_ID = 'vectors.example';
const CHALLENGE = 'dmVjdG9yIGNoYWxsZW5nZQ';
const NOW = Date.now();
const YEAR = 365 * 24 * 3600 * 1000;

const b64 = (data: Uint8Array) => Buffer.from(data).toString('base64url');
const hash = (alg: string, ...data: (Uint8Array | string)[]) => {
	const h = createHash(alg);
	for (const part of data) h.update(part);
	return h.digest();
};
const sha256 = (...data: (Uint8Array | string)[]) => hash('sha256', ...data);
const concat = (...parts: Uint8Array[]) => Buffer.concat(parts);
const u16 = (n: number) => Buffer.from([n >> 8, n & 0xff]);
const u32 = (n: number) => concat(u16(n >>> 16), u16(n & 0xffff));

/* DER */
const tlv = (tag: number, ...content: Uint8Array[]) => {
	const body = concat(...content);
	const n = body.length;
	const length = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
	return concat(Buffer.from([tag, ...length]), body);
};
const octets = (data: Uint8Array) => tlv(0x04, data);
const seq = (...items: Uint8Array[]) => tlv(0x30, ...items);
const set = (...items: Uint8Array[]) => tlv(0x31, ...items);
const oid = (text: string) => {
	const [a, b, ...rest] = text.split('.').map(Number);
	const bytes = [a * 40 + b];
	for (let n of rest) {
		const part = [n & 0x7f];
		while ((n >>= 7)) part.unshift(0x80 | (n & 0x7f));
		bytes.push(...part);
	}
	return tlv(0x06, Buffer.from(bytes));
};

/* Keys */
type Pair = { publicKey: KeyObject; privateKey: KeyObject };
const ec = (namedCurve: string): Pair => generateKeyPairSync('ec', { namedCurve });
const rsa = (): Pair => generateKeyPairSync('rsa', { modulusLength: 2048 });
const p256 = ec('P-256');
const p384 = ec('P-384');
const p521 = ec('P-521');
const rsaKey = rsa();
const ed = generateKeyPairSync('ed25519');
const jwkBytes = (key: KeyObject, name: keyof JsonWebKey) =>
	Buffer.from(key.export({ format: 'jwk' })[name] as string, 'base64url');

const coseMap = (pair: Pair, alg: number) => {
	const key = pair.publicKey;
	const type = key.asymmetricKeyType;
	if (type === 'rsa') {
		return new Map<number, unknown>([
			[1, 3],
			[3, alg],
			[-1, jwkBytes(key, 'n')],
			[-2, jwkBytes(key, 'e')]
		]);
	}
	if (type === 'ed25519') {
		return new Map<number, unknown>([
			[1, 1],
			[3, alg],
			[-1, 6],
			[-2, jwkBytes(key, 'x')]
		]);
	}
	const curve = key.asymmetricKeyDetails!.namedCurve;
	return new Map<number, unknown>([
		[1, 2],
		[3, alg],
		[-1, curve === 'prime256v1' ? 1 : curve === 'secp384r1' ? 2 : 3],
		[-2, jwkBytes(key, 'x')],
		[-3, jwkBytes(key, 'y')]
	]);
};
const cose = (pair: Pair, alg: number, change?: (map: Map<number, unknown>) => void) => {
	const map = coseMap(pair, alg);
	change?.(map);
	return cbor(map);
};

const HASHES: Record<number, string> = {
	[-7]: 'sha256',
	[-35]: 'sha384',
	[-36]: 'sha512',
	[-37]: 'sha256',
	[-38]: 'sha384',
	[-39]: 'sha512',
	[-257]: 'sha256',
	[-258]: 'sha384',
	[-259]: 'sha512',
	[-65535]: 'sha1'
};
const signWith = (pair: Pair, alg: number, data: Buffer) => {
	if (alg === -8) return sign(null, data, pair.privateKey);
	if (alg <= -37 && alg >= -39) {
		return sign(HASHES[alg], data, {
			key: pair.privateKey,
			padding: constants.RSA_PKCS1_PSS_PADDING,
			saltLength: constants.RSA_PSS_SALTLEN_DIGEST
		});
	}
	return sign(HASHES[alg], data, pair.privateKey);
};

/* Certificates */
type Issued = { cert: x509.X509Certificate; der: Buffer; keys: CryptoKeyPair; pair: Pair };

const cryptoPair = async (pair: Pair): Promise<CryptoKeyPair> => {
	const type = pair.publicKey.asymmetricKeyType;
	const algorithm =
		type === 'rsa'
			? { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
			: {
					name: 'ECDSA',
					namedCurve:
						pair.publicKey.asymmetricKeyDetails!.namedCurve === 'prime256v1' ? 'P-256' : 'P-384'
				};
	const load = (key: KeyObject, format: 'spki' | 'pkcs8', usage: KeyUsage) =>
		webcrypto.subtle.importKey(
			format,
			key.export({ type: format, format: 'der' }),
			algorithm,
			true,
			[usage]
		);
	return {
		publicKey: (await load(pair.publicKey, 'spki', 'verify')) as CryptoKey,
		privateKey: (await load(pair.privateKey, 'pkcs8', 'sign')) as CryptoKey
	};
};

let serial = 0;
type CertOptions = {
	subject?: string;
	pair?: Pair;
	from?: Issued;
	ca?: boolean | null;
	pathLength?: number;
	usage?: number;
	before?: number;
	after?: number;
	ski?: boolean;
	aki?: Issued;
	crl?: string;
	extensions?: x509.Extension[];
};
const issue = async (options: CertOptions = {}): Promise<Issued> => {
	const pair = options.pair ?? ec('P-256');
	const keys = await cryptoPair(pair);
	const subject = options.subject ?? `CN=Vector ${++serial}`;
	const extensions: x509.Extension[] = [...(options.extensions ?? [])];
	if (options.ca !== null && options.ca !== undefined) {
		extensions.push(new x509.BasicConstraintsExtension(options.ca, options.pathLength, true));
	}
	if (options.usage !== undefined) {
		extensions.push(new x509.KeyUsagesExtension(options.usage, true));
	}
	if (options.ski) extensions.push(await x509.SubjectKeyIdentifierExtension.create(keys.publicKey));
	if (options.aki) {
		extensions.push(await x509.AuthorityKeyIdentifierExtension.create(options.aki.keys.publicKey));
	}
	if (options.crl) extensions.push(new x509.CRLDistributionPointsExtension([options.crl]));
	const signer = options.from?.keys ?? keys;
	const cert = await x509.X509CertificateGenerator.create({
		serialNumber: (1000 + ++serial).toString(16).padStart(4, '0'),
		subject,
		issuer: options.from?.cert.subject ?? subject,
		notBefore: new Date(options.before ?? NOW - 5 * YEAR),
		notAfter: new Date(options.after ?? NOW + 30 * YEAR),
		publicKey: keys.publicKey,
		signingKey: signer.privateKey,
		signingAlgorithm:
			signer.privateKey.algorithm.name === 'ECDSA'
				? { name: 'ECDSA', hash: 'SHA-256' }
				: signer.privateKey.algorithm,
		extensions
	});
	return { cert, der: Buffer.from(cert.rawData), keys, pair };
};

const crl = async (issuer: Issued, revoked: Issued[], options: { next?: number | null } = {}) => {
	const list = await x509.X509CrlGenerator.create({
		issuer: issuer.cert.subject,
		thisUpdate: new Date(NOW - YEAR),
		nextUpdate: options.next === null ? undefined : new Date(options.next ?? NOW + 30 * YEAR),
		entries: revoked.map((item) => ({ serialNumber: item.cert.serialNumber })),
		signingKey: issuer.keys.privateKey,
		signingAlgorithm: { name: 'ECDSA', hash: 'SHA-256' }
	});
	return Buffer.from(list.rawData);
};

/* Ceremonies */
type Client = Record<string, unknown>;
const clientData = (type: string, extra: Client = {}) =>
	Buffer.from(JSON.stringify({ type, challenge: CHALLENGE, origin: ORIGIN, ...extra }));

const CREDENTIAL = sha256('credential').subarray(0, 16);
const AAGUID = sha256('aaguid').subarray(0, 16);

type Auth = {
	rpId?: string;
	flags?: number;
	counter?: number;
	aaguid?: Buffer;
	key?: Buffer;
	extensions?: Buffer;
	trailing?: Buffer;
	id?: Buffer;
};
const authData = (a: Auth, attested: boolean) =>
	concat(
		sha256(a.rpId ?? RP_ID),
		Buffer.from([a.flags ?? (attested ? 0x45 : 0x05)]),
		u32(a.counter ?? 0),
		attested
			? concat(
					a.aaguid ?? AAGUID,
					u16((a.id ?? CREDENTIAL).length),
					a.id ?? CREDENTIAL,
					a.key ?? cose(p256, -7)
				)
			: Buffer.alloc(0),
		a.extensions ?? Buffer.alloc(0),
		a.trailing ?? Buffer.alloc(0)
	);

const frame = (response: Record<string, unknown>, change: Client = {}) => ({
	id: b64(CREDENTIAL),
	rawId: b64(CREDENTIAL),
	type: 'public-key',
	clientExtensionResults: {},
	response,
	...change
});

type Registration = {
	format?: unknown;
	auth?: Auth;
	client?: Client;
	frame?: Client;
	statement?: (auth: Buffer, clientHash: Buffer) => unknown;
	roots?: Issued[];
	crls?: Record<string, Buffer>;
};

const registrations: unknown[] = [];
const assertions: unknown[] = [];

const expected = { expectedChallenge: CHALLENGE, expectedOrigin: ORIGIN, expectedRPID: RP_ID };
const FORMATS = [
	'fido-u2f',
	'packed',
	'android-safetynet',
	'android-key',
	'tpm',
	'apple',
	'none'
] as const;
const defaults = Object.fromEntries(
	FORMATS.map((f) => [f, SettingsService.getRootCertificates({ identifier: f })])
);

/** One opaque string, so that secret scanners do not take signatures for keys. */
const packedUp = (response: unknown) => gzipSync(JSON.stringify(response)).toString('base64');

const registration = async (name: string, r: Registration) => {
	const auth = authData(r.auth ?? {}, true);
	const client = clientData('webauthn.create', r.client);
	const format = r.format ?? 'none';
	const statement = r.statement?.(auth, sha256(client)) ?? {};
	const response = frame(
		{
			clientDataJSON: b64(client),
			attestationObject: b64(cbor({ fmt: format, attStmt: statement, authData: auth })),
			transports: ['usb']
		},
		r.frame
	);
	const known = FORMATS.find((f) => f === format);
	const roots: Record<string, string[]> = {};
	if (known) {
		if (r.roots) {
			SettingsService.setRootCertificates({
				identifier: known,
				certificates: r.roots.map((root) => new Uint8Array(root.der))
			});
		}
		roots[known] = SettingsService.getRootCertificates({ identifier: known }) as string[];
	}
	const crls = Object.fromEntries(
		Object.entries(r.crls ?? {}).map(([url, data]) => [url, data.toString('base64')])
	);
	globalThis.fetch = (async (url: string) => {
		const data = r.crls?.[String(url)];
		if (!data) throw new Error('offline');
		return new Response(new Uint8Array(data));
	}) as typeof fetch;
	const args = [packedUp(response), roots, crls, NOW];
	let result: unknown;
	try {
		const { verified, registrationInfo: info } = await verifyRegistrationResponse({
			response: response as never,
			...expected,
			requireUserVerification: true
		});
		result = verified
			? [
					info!.credential.id,
					b64(info!.credential.publicKey),
					info!.credential.counter,
					info!.credentialBackedUp
				]
			: 'refused';
	} catch (err) {
		result = 'refused';
		if (process.env.VERBOSE) console.log(name, (err as Error).message);
	}
	if (process.env.VERBOSE) console.log(name, '=>', Array.isArray(result) ? 'ok' : result);
	registrations.push({ args: [...args, name], result });
	if (known) {
		SettingsService.setRootCertificates({
			identifier: known,
			certificates: [...(defaults[known] as string[])]
		});
	}
};

type Assert = {
	pair?: Pair;
	alg?: number;
	key?: Buffer;
	auth?: Auth;
	client?: Client;
	frame?: Client;
	counter?: number;
	signature?: Buffer;
	response?: Client;
};
const assertion = async (name: string, a: Assert = {}) => {
	const pair = a.pair ?? p256;
	const alg = a.alg ?? -7;
	const auth = authData(a.auth ?? {}, false);
	const client = clientData('webauthn.get', a.client);
	const signature = a.signature ?? signWith(pair, alg, concat(auth, sha256(client)));
	const response = frame(
		{
			clientDataJSON: b64(client),
			authenticatorData: b64(auth),
			signature: b64(signature),
			...a.response
		},
		a.frame
	);
	const key = a.key ?? cose(pair, alg);
	const args = [packedUp(response), b64(key), a.counter ?? 0];
	let result: unknown;
	try {
		const { verified, authenticationInfo: info } = await verifyAuthenticationResponse({
			response: response as never,
			...expected,
			requireUserVerification: true,
			credential: { id: b64(CREDENTIAL), publicKey: new Uint8Array(key), counter: a.counter ?? 0 }
		});
		result = verified ? [info.newCounter, info.credentialBackedUp] : 'refused';
	} catch (err) {
		result = 'refused';
		if (process.env.VERBOSE) console.log(name, (err as Error).message);
	}
	if (process.env.VERBOSE) console.log(name, '=>', JSON.stringify(result));
	assertions.push({ args: [...args, name], result });
};

/* Sign-ins */
const algorithms: [number, Pair][] = [
	[-7, p256],
	[-35, p384],
	[-36, p521],
	[-8, ed],
	[-257, rsaKey],
	[-258, rsaKey],
	[-259, rsaKey],
	[-37, rsaKey],
	[-38, rsaKey],
	[-39, rsaKey],
	[-65535, rsaKey]
];
for (const [alg, pair] of algorithms) {
	await assertion(`alg ${alg}`, { alg, pair });
	await assertion(`alg ${alg} bad signature`, { alg, pair, signature: sha256('no') });
	await assertion(`alg ${alg} empty signature`, { alg, pair, signature: Buffer.alloc(0) });
}
const good = signWith(p256, -7, Buffer.from('something else'));
await assertion('signature of other data', { signature: good });
await assertion('signature with trailing byte', { signature: concat(good, Buffer.alloc(1)) });
for (const [name, alg, pair, label] of [
	['unknown alg', -999, p256, -999],
	['ec key with rsa alg', -7, p256, -257],
	['rsa key with ec alg', -257, rsaKey, -7],
	['ed key with ec alg', -8, ed, -7],
	['es256 labelled es384', -7, p256, -35]
] as const) {
	await assertion(name, { alg, pair, key: cose(pair, label) });
}
const changes: [string, number, unknown][] = [
	['kty', 1, 4],
	['kty', 1, undefined],
	['kty', 1, 'EC'],
	['kty 3', 1, 3],
	['kty 1', 1, 1],
	['alg', 3, undefined],
	['alg', 3, 'ES256'],
	['alg zero', 3, 0],
	['crv', -1, undefined],
	['crv 2', -1, 2],
	['crv 9', -1, 9],
	['crv 0', -1, 0],
	['x', -2, undefined],
	['x short', -2, Buffer.alloc(31, 1)],
	['x long', -2, Buffer.alloc(33, 1)],
	['x number', -2, 5],
	['y', -3, undefined],
	['y wrong', -3, Buffer.alloc(32, 1)]
];
for (const [alg, pair] of [
	[-7, p256],
	[-8, ed],
	[-257, rsaKey]
] as const) {
	for (const [name, label, value] of changes) {
		await assertion(`${alg} without ${name} ${String(value).slice(0, 8)}`, {
			alg,
			pair,
			key: cose(pair, alg, (map) =>
				value === undefined ? map.delete(label) : map.set(label, value)
			)
		});
	}
}
for (const [name, key] of [
	['not a map', cbor(5)],
	['empty', Buffer.alloc(0)],
	['truncated', cose(p256, -7).subarray(0, 40)],
	['with more after it', concat(cose(p256, -7), cbor(1))],
	['indefinite map', concat(Buffer.from([0xbf]), cose(p256, -7).subarray(1), Buffer.from([0xff]))]
] as const) {
	await assertion(`key ${name}`, { key });
}
for (const flags of [0x00, 0x01, 0x04, 0x05, 0x0d, 0x15, 0x1d, 0x25, 0x45, 0x85]) {
	await assertion(`flags ${flags}`, { auth: { flags } });
}
for (const [name, extensions] of [
	['map', cbor({ credProtect: 2 })],
	['number', cbor(7)],
	['text', cbor('x')],
	['cut', cbor({ credProtect: 2 }).subarray(0, 4)],
	['array', Buffer.from([0x82, 1, 2])],
	['tag', Buffer.from([0xc1, 1])],
	['float', Buffer.from([0xfb, 0x3f, 0xf8, 0, 0, 0, 0, 0, 0])],
	['half', Buffer.from([0xf9, 0x3c, 0x00])],
	['single', Buffer.from([0xfa, 0x3f, 0xc0, 0, 0])],
	['true', Buffer.from([0xf5])],
	['null', Buffer.from([0xf6])],
	['undefined', Buffer.from([0xf7])],
	['simple', Buffer.from([0xf0])],
	['big', Buffer.from([0x1b, 0, 0x20, 0, 0, 0, 0, 0, 1])],
	['uint32', Buffer.from([0x1a, 0, 1, 0, 0])],
	['reserved', Buffer.from([0x1c])],
	['indefinite text', Buffer.from([0x7f, 0x61, 0x61, 0xff])],
	['indefinite bytes', Buffer.from([0x5f, 0x41, 1, 0xff])],
	['indefinite array', Buffer.from([0x9f, 1, 0xff])],
	['break', Buffer.from([0xff])],
	['duplicate keys', Buffer.from([0xa2, 1, 1, 1, 2])],
	['map key map', Buffer.from([0xa1, 0xa0, 1])]
] as const) {
	await assertion(`extensions ${name}`, { auth: { flags: 0x85, extensions } });
}
await assertion('trailing bytes', { auth: { trailing: Buffer.from([0]) } });
await assertion('another rp', { auth: { rpId: 'evil.example' } });
for (const [counter, stored] of [
	[0, 0],
	[1, 0],
	[5, 4],
	[5, 5],
	[4, 5],
	[0, 5],
	[4294967295, 1]
]) {
	await assertion(`counter ${counter} after ${stored}`, { auth: { counter }, counter: stored });
}
for (const [name, client] of Object.entries({
	type: { type: 'webauthn.create' },
	challenge: { challenge: 'x' },
	origin: { origin: 'https://evil.example' },
	'origin slash': { origin: `${ORIGIN}/` },
	crossOrigin: { crossOrigin: true },
	topOrigin: { topOrigin: ORIGIN },
	'empty topOrigin': { topOrigin: '' },
	'token binding': { tokenBinding: { status: 'supported' } },
	'token binding registration spelling': { tokenBinding: { status: 'not-supported' } },
	'token binding sign-in spelling': { tokenBinding: { status: 'notSupported' } },
	'token binding text': { tokenBinding: 'x' },
	'token binding false': { tokenBinding: false },
	'token binding list': { tokenBinding: [] }
})) {
	await assertion(`client ${name}`, { client });
	await registration(`client ${name}`, {
		client: name === 'type' ? { type: 'webauthn.get' } : client
	});
}
for (const [name, change] of Object.entries({
	'no id': { id: '' },
	'other raw id': { rawId: 'other' },
	'wrong type': { type: 'password' }
})) {
	await assertion(`frame ${name}`, { frame: change });
	await registration(`frame ${name}`, { frame: change });
}
await assertion('padded signature', { response: { signature: 'AA==' } });
await assertion('handle number', { response: { userHandle: 5 } });
await assertion('handle zero', { response: { userHandle: 0 } });
await assertion('no signature', { response: { signature: undefined } });
await assertion('data not base64url', { response: { authenticatorData: '!!' } });

/* Registrations without a certificate */
for (const [alg, pair] of algorithms) {
	await registration(`none ${alg}`, { auth: { key: cose(pair, alg) } });
	await registration(`packed self ${alg}`, {
		format: 'packed',
		auth: { key: cose(pair, alg) },
		statement: (auth, client) => ({ alg, sig: signWith(pair, alg, concat(auth, client)) })
	});
}
const self = (change: Record<string, unknown>) => (auth: Buffer, client: Buffer) => {
	const statement: Record<string, unknown> = {
		alg: -7,
		sig: signWith(p256, -7, concat(auth, client)),
		...change
	};
	for (const key of Object.keys(statement)) {
		if (statement[key] === undefined) delete statement[key];
	}
	return statement;
};
for (const [name, change] of Object.entries({
	'no sig': { sig: undefined },
	'no alg': { alg: undefined },
	'unknown alg': { alg: -999 },
	'other alg': { alg: -257 },
	'bad sig': { sig: Buffer.from('bad') }
})) {
	await registration(`packed self ${name}`, { format: 'packed', statement: self(change) });
}
await registration('none with a statement', { statement: () => ({ alg: -7 }) });
await registration('unknown format', { format: 'made-up' });
await registration('format is a number', { format: 1 });
await registration('backed up', { auth: { flags: 0x5d } });
await registration('backed up without being eligible', { auth: { flags: 0x55 } });
await registration('not verified', { auth: { flags: 0x41 } });
await registration('not present', { auth: { flags: 0x44 } });
await registration('nothing attested', { auth: { flags: 0x05 } });
await registration('another rp', { auth: { rpId: 'evil.example' } });
await registration('counter', { auth: { counter: 9 } });
await registration('long id', { auth: { id: Buffer.alloc(300, 7) } });
await registration('trailing bytes', { auth: { trailing: Buffer.from([0]) } });
await registration('extensions', { auth: { flags: 0xc5, extensions: cbor({ credProtect: 2 }) } });
await registration('unsupported alg', { auth: { key: cose(p256, -999) } });
await registration('alg as text', { auth: { key: cose(p256, -7, (m) => m.set(3, 'x')) } });

/* Packed with a certificate */
const root = await issue({ ca: true, ski: true });
const LEAF = 'C=CH, O=Vectors, OU=Authenticator Attestation, CN=Leaf';
const packed = (leaf: Issued, chain: Issued[] = [], alg = -7) => {
	return (auth: Buffer, client: Buffer) => ({
		alg,
		sig: signWith(leaf.pair, alg, concat(auth, client)),
		x5c: [leaf, ...chain].map((item) => item.der)
	});
};
const leafCase = async (name: string, options: CertOptions, extra: Registration = {}) => {
	const leaf = await issue({ subject: LEAF, from: root, ca: false, ...options });
	await registration(`packed ${name}`, {
		format: 'packed',
		statement: packed(leaf),
		roots: [root],
		...extra
	});
};
const aaguidExtension = (value: Buffer, critical = false) =>
	new x509.Extension('1.3.6.1.4.1.45724.1.1.4', critical, octets(value));
await leafCase('ok', {});
await leafCase('without basic constraints', { ca: null });
await leafCase('rsa leaf', { pair: rsa() });
await leafCase('p384 leaf', { pair: ec('P-384') });
await leafCase('ca', { ca: true });
await leafCase('other unit', { subject: 'C=CH, O=V, OU=Other, CN=L' });
await leafCase('no unit', { subject: 'C=CH, O=V, CN=L' });
await leafCase('no name', { subject: 'C=CH, O=V, OU=Authenticator Attestation' });
await leafCase('no organization', { subject: 'C=CH, OU=Authenticator Attestation, CN=L' });
await leafCase('long country', { subject: 'C=CHE, O=V, OU=Authenticator Attestation, CN=L' });
await leafCase('no country', { subject: 'O=V, OU=Authenticator Attestation, CN=L' });
await leafCase('expired', { before: NOW - 9 * YEAR, after: NOW - YEAR });
await leafCase('not yet valid', { before: NOW + YEAR });
await leafCase('matching aaguid', { extensions: [aaguidExtension(AAGUID)] });
await leafCase('other aaguid', { extensions: [aaguidExtension(Buffer.alloc(16, 1))] });
await leafCase('critical aaguid', { extensions: [aaguidExtension(AAGUID, true)] });
await leafCase('key cert sign', { usage: x509.KeyUsageFlags.keyCertSign });
await leafCase('digital signature', { usage: x509.KeyUsageFlags.digitalSignature });
await leafCase('authority key', { aki: root });
await leafCase('wrong authority key', { aki: await issue({ ca: true }) });
await leafCase('no roots', {}, { roots: [] });
await leafCase('unknown root', {}, { roots: [await issue({ ca: true })] });
await leafCase('two roots', {}, { roots: [await issue({ ca: true }), root] });
await leafCase(
	'expired root beside',
	{},
	{
		roots: [await issue({ ca: true, before: NOW - 9 * YEAR, after: NOW - YEAR }), root]
	}
);

const chainCase = async (
	name: string,
	options: CertOptions,
	more: { anchor?: CertOptions; send?: (chain: Issued[], anchor: Issued) => Issued[] } = {}
) => {
	const anchor = await issue({ ca: true, ski: true, ...more.anchor });
	const middle = await issue({ from: anchor, ca: true, ski: true, ...options });
	const leaf = await issue({ subject: LEAF, from: middle, ca: false });
	await registration(`packed chain ${name}`, {
		format: 'packed',
		statement: packed(leaf, more.send ? more.send([middle], anchor) : [middle]),
		roots: [anchor]
	});
};
await chainCase('ok', {});
await chainCase('not a ca', { ca: false });
await chainCase('no constraints', { ca: null });
await chainCase('path length 0', { pathLength: 0 });
await chainCase('anchor path length 0', {}, { anchor: { pathLength: 0 } });
await chainCase('cannot sign certificates', { usage: x509.KeyUsageFlags.digitalSignature });
await chainCase('can sign certificates', { usage: x509.KeyUsageFlags.keyCertSign });
await chainCase('expired', { before: NOW - 9 * YEAR, after: NOW - YEAR });
await chainCase('expired anchor', {}, { anchor: { before: NOW - 9 * YEAR, after: NOW - YEAR } });
await chainCase('anchor sent too', {}, { send: (chain, anchor) => [...chain, anchor] });
await chainCase('sent twice', {}, { send: (chain) => [...chain, ...chain] });
await chainCase('missing link', {}, { send: () => [] });
const cross = await issue({ ca: true });
const crossed = await issue({ subject: 'CN=Crossed', ca: true, ski: true });
const crossSigned = await issue({
	subject: 'CN=Crossed',
	pair: crossed.pair,
	from: cross,
	ca: true
});
const under = await issue({ subject: LEAF, from: crossed, ca: false });
await registration('packed chain cross signed anchor', {
	format: 'packed',
	statement: packed(under, [crossSigned]),
	roots: [crossed]
});

/* Revocation */
let lists = 0;
const revocation = async (
	name: string,
	make: (leaf: Issued, issuer: Issued) => Promise<Buffer | undefined>,
	options: CertOptions = {}
) => {
	const anchor = await issue({ ca: true, ski: options.ski ?? true });
	const url = `http://crl.vectors.example/${++lists}`;
	const leaf = await issue({
		subject: LEAF,
		from: anchor,
		ca: false,
		crl: url,
		...options,
		ski: false
	});
	const data = await make(leaf, anchor);
	await registration(`packed crl ${name}`, {
		format: 'packed',
		statement: packed(leaf),
		roots: [anchor],
		crls: data ? { [url]: data } : {}
	});
};
await revocation('clean', (_, issuer) => crl(issuer, []));
await revocation('revoked', (leaf, issuer) => crl(issuer, [leaf]));
await revocation('revoked without next update', (leaf, issuer) =>
	crl(issuer, [leaf], { next: null })
);
await revocation('stale list', (leaf, issuer) => crl(issuer, [leaf], { next: NOW - 1000 }));
await revocation('offline', async () => undefined);
await revocation('garbage', async () => Buffer.from('nonsense'));
await revocation('signed by another', async () => crl(await issue({ ca: true }), []));
await revocation('no subject key', (leaf, issuer) => crl(issuer, [leaf]), { ski: false });

/* FIDO U2F */
const point = concat(
	Buffer.from([4]),
	jwkBytes(p256.publicKey, 'x'),
	jwkBytes(p256.publicKey, 'y')
);
const u2fLeaf = await issue({ from: root, ca: false });
const u2f =
	(change: Record<string, unknown> = {}) =>
	(auth: Buffer, client: Buffer) => {
		const data = concat(Buffer.from([0]), sha256(RP_ID), client, CREDENTIAL, point);
		const statement: Record<string, unknown> = {
			sig: signWith(u2fLeaf.pair, -7, data),
			x5c: [u2fLeaf.der],
			...change
		};
		for (const key of Object.keys(statement)) {
			if (statement[key] === undefined) delete statement[key];
		}
		return statement;
	};
const zero = Buffer.alloc(16);
for (const [name, extra] of Object.entries({
	ok: {},
	'non-zero aaguid': { auth: { aaguid: AAGUID } },
	'no sig': { statement: u2f({ sig: undefined }) },
	'bad sig': { statement: u2f({ sig: Buffer.from('bad') }) },
	'no x5c': { statement: u2f({ x5c: undefined }) },
	'empty x5c': { statement: u2f({ x5c: [] }) },
	'unknown root': { roots: [await issue({ ca: true })] }
} as Record<string, Registration>)) {
	await registration(`u2f ${name}`, {
		format: 'fido-u2f',
		auth: { aaguid: zero },
		statement: u2f(),
		roots: [root],
		...extra
	});
}

/* Apple */
const apple = async (
	name: string,
	options: { nonce?: Buffer; extension?: boolean; pair?: Pair; roots?: Issued[] } = {}
) => {
	const auth = authData({}, true);
	const client = clientData('webauthn.create');
	const nonce = options.nonce ?? sha256(auth, sha256(client));
	const leaf = await issue({
		from: root,
		ca: false,
		pair: options.pair ?? p256,
		extensions:
			options.extension === false
				? []
				: [new x509.Extension('1.2.840.113635.100.8.2', false, seq(tlv(0xa1, octets(nonce))))]
	});
	await registration(`apple ${name}`, {
		format: 'apple',
		statement: () => ({ x5c: [leaf.der] }),
		roots: options.roots ?? [root]
	});
};
await apple('ok');
await apple('wrong nonce', { nonce: Buffer.alloc(32) });
await apple('no extension', { extension: false });
await apple('another key', { pair: ec('P-256') });
await apple('unknown root', { roots: [await issue({ ca: true })] });
await registration('apple no x5c', { format: 'apple', statement: () => ({}) });
await registration('apple against its own roots', {
	format: 'apple',
	statement: () => ({ x5c: [root.der] })
});

/* Android key */
const androidKey = async (
	name: string,
	options: {
		challenge?: Buffer;
		tee?: Buffer[];
		software?: Buffer[];
		extension?: boolean;
		pair?: Pair;
		roots?: Issued[];
		sig?: Buffer;
	} = {}
) => {
	const auth = authData({}, true);
	const client = clientData('webauthn.create');
	const integer = (n: number) => tlv(0x02, Buffer.from([n]));
	const enumerated = (n: number) => tlv(0x0a, Buffer.from([n]));
	const description = seq(
		integer(3),
		enumerated(1),
		integer(4),
		enumerated(1),
		octets(options.challenge ?? sha256(client)),
		octets(Buffer.alloc(0)),
		seq(...(options.software ?? [])),
		seq(...(options.tee ?? []))
	);
	const leaf = await issue({
		from: root,
		ca: false,
		pair: options.pair ?? p256,
		extensions:
			options.extension === false
				? []
				: [new x509.Extension('1.3.6.1.4.1.11129.2.1.17', false, description)]
	});
	await registration(`android-key ${name}`, {
		format: 'android-key',
		statement: () => ({
			alg: -7,
			sig: options.sig ?? signWith(leaf.pair, -7, concat(auth, sha256(client))),
			x5c: [leaf.der, root.der]
		}),
		roots: options.roots ?? [root]
	});
};
/** The [600] allApplications entry: a high tag number in its long form. */
const everything = concat(Buffer.from([0xbf, 0x84, 0x58, 2]), tlv(0x05));
await androidKey('ok');
await androidKey('wrong challenge', { challenge: Buffer.alloc(32) });
await androidKey('all applications in tee', { tee: [everything] });
await androidKey('all applications in software', { software: [everything] });
await androidKey('no extension', { extension: false });
await androidKey('another key', { pair: ec('P-256') });
await androidKey('unknown root', { roots: [await issue({ ca: true })] });
await androidKey('bad signature', { sig: Buffer.from('bad') });

/* Android SafetyNet */
const safetynet = async (
	name: string,
	options: {
		subject?: string;
		payload?: Record<string, unknown>;
		header?: Record<string, unknown>;
		statement?: Record<string, unknown>;
		signature?: string;
		roots?: Issued[];
		response?: string;
	} = {}
) => {
	const auth = authData({}, true);
	const client = clientData('webauthn.create');
	const leaf = await issue({
		subject: options.subject ?? 'CN=attest.android.com',
		from: root,
		ca: false,
		pair: rsa()
	});
	const part = (value: unknown) => b64(Buffer.from(JSON.stringify(value)));
	const input = `${part({ alg: 'RS256', x5c: [leaf.der.toString('base64')], ...options.header })}.${part(
		{
			timestampMs: NOW - 1000,
			nonce: sha256(auth, sha256(client)).toString('base64'),
			ctsProfileMatch: true,
			...options.payload
		}
	)}`;
	const signature = options.signature ?? b64(signWith(leaf.pair, -257, Buffer.from(input)));
	await registration(`safetynet ${name}`, {
		format: 'android-safetynet',
		statement: () => ({
			ver: '1',
			response: Buffer.from(options.response ?? `${input}.${signature}`),
			...options.statement
		}),
		roots: options.roots ?? [root]
	});
};
await safetynet('ok');
await safetynet('no version', { statement: { ver: '' } });
await safetynet('no timestamp', { payload: { timestampMs: undefined } });
await safetynet('future', { payload: { timestampMs: NOW + 3_600_000 } });
await safetynet('old', { payload: { timestampMs: NOW - 3_600_000 } });
await safetynet('text timestamp', { payload: { timestampMs: String(NOW - 1000) } });
await safetynet('null timestamp', { payload: { timestampMs: null } });
await safetynet('true timestamp', { payload: { timestampMs: true } });
await safetynet('object timestamp', { payload: { timestampMs: {} } });
await safetynet('wrong nonce', { payload: { nonce: 'x' } });
await safetynet('no integrity', { payload: { ctsProfileMatch: false } });
await safetynet('other name', { subject: 'CN=example.com' });
await safetynet('bad signature', { signature: 'AAAA' });
await safetynet('no x5c', { header: { x5c: undefined } });
await safetynet('empty x5c', { header: { x5c: [] } });
await safetynet('not a token', { response: 'x' });
await safetynet('null header', { response: `${b64(Buffer.from('null'))}.e30.x` });
await safetynet('unknown root', { roots: [await issue({ ca: true })] });
await registration('safetynet no response', {
	format: 'android-safetynet',
	statement: () => ({ ver: '1' })
});

/* TPM */
type Tpm = {
	pair?: Pair;
	alg?: number;
	ver?: string;
	magic?: number;
	kind?: number;
	nameAlg?: number;
	name?: Buffer;
	extra?: Buffer;
	curve?: number;
	scheme?: number;
	exponent?: number;
	unique?: Buffer;
	areaType?: number;
	subject?: string;
	manufacturer?: string | null;
	model?: string | null;
	usage?: string | null;
	san?: boolean;
	ca?: boolean;
	before?: number;
	after?: number;
	cut?: number;
	statement?: Record<string, unknown>;
	aaguid?: Buffer;
	roots?: Issued[];
};
const tpm = async (name: string, o: Tpm = {}) => {
	const pair = o.pair ?? p256;
	const alg = o.alg ?? -257;
	const credentialAlg = pair === rsaKey ? -257 : -7;
	const key = cose(pair, credentialAlg);
	const auth = authData({ key }, true);
	const client = clientData('webauthn.create');
	const sized = (data: Buffer) => concat(u16(data.length), data);
	const isRSA = pair === rsaKey;
	const unique = o.unique
		? sized(o.unique)
		: isRSA
			? sized(jwkBytes(pair.publicKey, 'n'))
			: concat(sized(jwkBytes(pair.publicKey, 'x')), sized(jwkBytes(pair.publicKey, 'y')));
	const scheme = o.scheme ?? 0x0010;
	const extraScheme =
		scheme === 0x0018 || scheme === 0x001c
			? u16(0x000b)
			: scheme === 0x001a
				? u32(0x000b0001)
				: Buffer.alloc(0);
	let area = concat(
		u16(o.areaType ?? (isRSA ? 0x0001 : 0x0023)),
		u16(0x000b),
		u32(0x00060472),
		sized(Buffer.alloc(0)),
		isRSA
			? concat(u16(0x0010), u16(0x0010), u16(2048), u32(o.exponent ?? 0), unique)
			: concat(u16(0x0010), u16(scheme), extraScheme, u16(o.curve ?? 0x0003), u16(0x0010), unique)
	);
	if (o.cut) area = area.subarray(0, o.cut);
	const nameAlg = o.nameAlg ?? 0x000b;
	const nameHash = nameAlg === 0x000c ? 'sha384' : nameAlg === 0x000d ? 'sha512' : 'sha256';
	const info = concat(
		u32(o.magic ?? 0xff544347),
		u16(o.kind ?? 0x8017),
		sized(Buffer.alloc(34)),
		sized(o.extra ?? hash(HASHES[alg], auth, sha256(client))),
		Buffer.alloc(17),
		Buffer.alloc(8),
		sized(o.name ?? concat(u16(nameAlg), hash(nameHash, area))),
		sized(Buffer.alloc(34))
	);
	const attribute = (id: string, value: string) => set(seq(oid(id), tlv(0x0c, Buffer.from(value))));
	const manufacturer = o.manufacturer === undefined ? 'id:494E5443' : o.manufacturer;
	const model = o.model === undefined ? 'model' : o.model;
	const directory = seq(
		...(manufacturer === null ? [] : [attribute('2.23.133.2.1', manufacturer)]),
		...(model === null ? [] : [attribute('2.23.133.2.2', model)]),
		attribute('2.23.133.2.3', 'id:00010000')
	);
	const extensions: x509.Extension[] = [];
	if (o.san !== false) {
		extensions.push(new x509.Extension('2.5.29.17', false, seq(tlv(0xa4, directory))));
	}
	if (o.usage !== null) {
		extensions.push(new x509.ExtendedKeyUsageExtension([o.usage ?? '2.23.133.8.3']));
	}
	if (o.aaguid) extensions.push(aaguidExtension(o.aaguid));
	const leaf = await issue({
		subject: o.subject ?? '',
		from: root,
		ca: o.ca ?? false,
		pair: rsa(),
		before: o.before,
		after: o.after,
		extensions
	});
	await registration(`tpm ${name}`, {
		format: 'tpm',
		auth: { key },
		statement: () => ({
			ver: o.ver ?? '2.0',
			alg,
			sig: signWith(leaf.pair, alg, info),
			x5c: [leaf.der],
			pubArea: area,
			certInfo: info,
			...o.statement
		}),
		roots: o.roots ?? [root]
	});
};
await tpm('ecc ok');
await tpm('rsa ok', { pair: rsaKey });
await tpm('rsa explicit exponent', { pair: rsaKey, exponent: 65537 });
await tpm('rsa other exponent', { pair: rsaKey, exponent: 3 });
await tpm('rsa other modulus', { pair: rsaKey, unique: Buffer.alloc(256, 1) });
await tpm('ecc other point', { unique: Buffer.alloc(64, 1) });
await tpm('ecc other curve', { curve: 0x0004 });
await tpm('ecc unknown curve', { curve: 0x0099 });
for (const scheme of [0x0018, 0x001a, 0x001c]) await tpm(`ecc scheme ${scheme}`, { scheme });
await tpm('other area type', { areaType: 0x0008 });
await tpm('short area', { cut: 12 });
await tpm('rs1', { alg: -65535 });
await tpm('version', { ver: '1.2' });
await tpm('magic', { magic: 1 });
await tpm('certify type', { kind: 0x8018 });
await tpm('name alg', { nameAlg: 0x0004 });
await tpm('name sha384', { nameAlg: 0x000c });
await tpm('name sha512', { nameAlg: 0x000d });
await tpm('other name', { name: concat(u16(0x000b), Buffer.alloc(32)) });
await tpm('short name', { name: Buffer.alloc(1) });
await tpm('other extra data', { extra: Buffer.alloc(32) });
await tpm('no pubArea', { statement: { pubArea: 1 } });
await tpm('no certInfo', { statement: { certInfo: 1 } });
await tpm('ca', { ca: true });
await tpm('subject', { subject: 'CN=x' });
await tpm('expired', { before: NOW - 9 * YEAR, after: NOW - YEAR });
await tpm('no alternative names', { san: false });
await tpm('no manufacturer', { manufacturer: null });
await tpm('unknown manufacturer', { manufacturer: 'id:00000000' });
await tpm('lower case manufacturer', { manufacturer: 'id:494e5443' });
await tpm('no model', { model: null });
await tpm('no usage', { usage: null });
await tpm('other usage', { usage: '1.3.6.1.5.5.7.3.1' });
await tpm('matching aaguid', { aaguid: AAGUID });
await tpm('other aaguid', { aaguid: Buffer.alloc(16, 1) });
await tpm('unknown root', { roots: [await issue({ ca: true })] });

write('signin/webauthn', { registration: registrations, assertion: assertions });
