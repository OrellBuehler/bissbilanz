import { connect, type ClientHttp2Session } from 'node:http2';
import * as Sentry from '@sentry/sveltekit';
import { SignJWT, importPKCS8 } from 'jose';
import { config } from '../env';

export type ApnsConfig = { keyId: string; teamId: string; privateKey: string; bundleId: string };
export type ApnsEnvironment = 'sandbox' | 'production';

/** Null unless every piece of the APNs key material is present. */
export function apnsConfig(): ApnsConfig | null {
	const { keyId, teamId, privateKey, bundleId } = config.apns;
	if (!keyId || !teamId || !privateKey || !bundleId) return null;
	return { keyId, teamId, privateKey, bundleId };
}

export const APNS_ORIGINS: Record<ApnsEnvironment, string> = {
	sandbox: 'https://api.sandbox.push.apple.com',
	production: 'https://api.push.apple.com'
};

export type ApnsRequest = {
	origin: string;
	path: string;
	headers: Record<string, string>;
	body: string;
};
export type ApnsResponse = { status: number; reason?: string };
export type ApnsTransport = (request: ApnsRequest) => Promise<ApnsResponse>;

// Apple rejects a provider token older than an hour and one refreshed more often
// than every 20 minutes, so one is reused for 40 minutes.
export const PROVIDER_TOKEN_TTL_MS = 40 * 60 * 1000;
const PROVIDER_TOKEN_MIN_AGE_MS = 20 * 60 * 1000;
// A widget reload is worth nothing after an hour: the next one carries newer data.
const PUSH_EXPIRATION_SECONDS = 60 * 60;

// Env vars carry the .p8 with escaped newlines.
const importApnsKey = (apns: ApnsConfig) =>
	importPKCS8(apns.privateKey.replace(/\\n/g, '\n'), 'ES256') as Promise<CryptoKey>;

/**
 * Reads the configured key once at startup, so a key that is not a .p8 shows
 * up at deploy time instead of at the first push. Never throws and never logs
 * the key itself.
 */
export async function checkApnsKey(apns: ApnsConfig): Promise<boolean> {
	try {
		await importApnsKey(apns);
		return true;
	} catch (err) {
		const kind = err instanceof Error ? err.name : typeof err;
		console.error(`[widget-push] APNS_PRIVATE_KEY is not a usable .p8 key (${kind})`);
		Sentry.captureMessage('APNS_PRIVATE_KEY is not a usable .p8 key', {
			level: 'error',
			tags: { job: 'widget-push' },
			extra: { kind }
		});
		return false;
	}
}

export function createProviderTokens(apns: ApnsConfig, now: () => number = Date.now) {
	let key: Promise<CryptoKey> | null = null;
	let current: { token: Promise<string>; issuedAt: number } | null = null;

	const sign = async (issuedAt: number) => {
		key ??= importApnsKey(apns);
		return new SignJWT({})
			.setProtectedHeader({ alg: 'ES256', kid: apns.keyId })
			.setIssuer(apns.teamId)
			.setIssuedAt(Math.floor(issuedAt / 1000))
			.sign(await key);
	};

	return {
		get(): Promise<string> {
			if (!current || now() - current.issuedAt >= PROVIDER_TOKEN_TTL_MS) {
				const issuedAt = now();
				const token = sign(issuedAt);
				current = { token, issuedAt };
				token.catch(() => {
					if (current?.token === token) current = null;
				});
			}
			return current.token;
		},
		/** APNs called the token expired: mint a new one, but never sooner than Apple allows. */
		invalidate() {
			if (current && now() - current.issuedAt >= PROVIDER_TOKEN_MIN_AGE_MS) current = null;
		}
	};
}

export function buildWidgetPush(
	apns: ApnsConfig,
	environment: ApnsEnvironment,
	deviceToken: string,
	providerToken: string,
	now: number
): ApnsRequest {
	return {
		origin: APNS_ORIGINS[environment],
		path: `/3/device/${deviceToken}`,
		headers: {
			authorization: `bearer ${providerToken}`,
			'apns-push-type': 'widgets',
			'apns-topic': `${apns.bundleId}.push-type.widgets`,
			'apns-priority': '5',
			'apns-expiration': String(Math.floor(now / 1000) + PUSH_EXPIRATION_SECONDS),
			'content-type': 'application/json'
		},
		body: JSON.stringify({ aps: { 'content-changed': true } })
	};
}

export type ApnsOutcome =
	/** APNs accepted the push. */
	| 'delivered'
	/** 410: the app left the device or the token expired; the token is gone for good. */
	| 'unregistered'
	/** 400 BadDeviceToken: not a token of this environment (a Release build run from Xcode). */
	| 'bad-device-token'
	/** 403 ExpiredProviderToken: sign a new provider token and try again later. */
	| 'expired-provider-token'
	/** The key, team, topic or App ID does not fit: every push would fail the same way. */
	| 'misconfigured'
	/** 429 and 5xx: APNs asks to try again later. */
	| 'later'
	/** Anything else concerns this one push. */
	| 'failed';

const MISCONFIGURED: Record<number, string[]> = {
	400: ['BadTopic', 'DeviceTokenNotForTopic', 'InvalidPushType', 'MissingTopic', 'TopicDisallowed'],
	403: [
		'BadCertificate',
		'BadCertificateEnvironment',
		'Forbidden',
		'InvalidProviderToken',
		'MissingProviderToken',
		'UnrelatedKeyIdInToken'
	]
};

/** What a response means for the installation, following Apple's error table. */
export function classifyApnsResponse({ status, reason }: ApnsResponse): ApnsOutcome {
	if (status === 200) return 'delivered';
	if (status === 410) return 'unregistered';
	if (status === 400 && reason === 'BadDeviceToken') return 'bad-device-token';
	if (status === 403 && reason === 'ExpiredProviderToken') return 'expired-provider-token';
	if (reason && MISCONFIGURED[status]?.includes(reason)) return 'misconfigured';
	if (status === 429 || status >= 500) return 'later';
	return 'failed';
}

const REQUEST_TIMEOUT_MS = 10_000;
const IDLE_CLOSE_MS = 5 * 60 * 1000;

type Connection = { session: ClientHttp2Session; idle?: NodeJS.Timeout };

/**
 * APNs speaks HTTP/2 only; Bun's fetch talks HTTP/1.1 to it and fails, so this
 * goes through node:http2. One connection per host is kept while pushes flow and
 * closed after a few idle minutes. A connection that times out, errors or is
 * told to go away is never used again: on a half-open connection every later
 * request would wait for its timeout too.
 */
export function createHttp2Transport(timeoutMs = REQUEST_TIMEOUT_MS): ApnsTransport {
	const connections = new Map<string, Connection>();

	const forget = (origin: string, connection: Connection) => {
		if (connections.get(origin) !== connection) return;
		clearTimeout(connection.idle);
		connections.delete(origin);
	};

	// Fails the connection's other open streams too, which reject their requests.
	const discard = (origin: string, connection: Connection) => {
		forget(origin, connection);
		if (!connection.session.destroyed) connection.session.destroy();
	};

	const connectionFor = (origin: string) => {
		const existing = connections.get(origin);
		if (existing && !existing.session.closed && !existing.session.destroyed) {
			clearTimeout(existing.idle);
			return existing;
		}
		const connection: Connection = { session: connect(origin) };
		connection.session.unref();
		connection.session.on('error', () => discard(origin, connection));
		// GOAWAY lets the streams already accepted finish; new requests open a new connection.
		connection.session.on('goaway', () => {
			forget(origin, connection);
			connection.session.close();
		});
		connection.session.on('close', () => forget(origin, connection));
		connections.set(origin, connection);
		return connection;
	};

	return (request) =>
		new Promise<ApnsResponse>((resolve, reject) => {
			const connection = connectionFor(request.origin);
			const stream = connection.session.request({
				':method': 'POST',
				':path': request.path,
				...request.headers
			});
			let status = 0;
			let data = '';
			let settled = false;
			// Bun's http2 ignores stream and session setTimeout, so both run on plain timers.
			const timeout = setTimeout(() => {
				finish(new Error('APNs request timed out'));
				stream.destroy();
				discard(request.origin, connection);
			}, timeoutMs);
			timeout.unref();
			const finish = (error: unknown, response?: ApnsResponse) => {
				if (settled) return;
				settled = true;
				clearTimeout(timeout);
				if (connections.get(request.origin) === connection) {
					clearTimeout(connection.idle);
					connection.idle = setTimeout(() => connection.session.close(), IDLE_CLOSE_MS);
					connection.idle.unref();
				}
				if (response) resolve(response);
				else reject(error);
			};
			stream.setEncoding('utf8');
			stream.on('response', (headers) => {
				status = Number(headers[':status']);
			});
			stream.on('data', (chunk: string) => {
				data += chunk;
			});
			stream.on('end', () => {
				let reason: string | undefined;
				try {
					reason = parseReason(data);
				} catch (err) {
					finish(err);
					return;
				}
				finish(null, { status, reason });
			});
			stream.on('error', (err) => finish(err));
			stream.on('close', () => finish(new Error('APNs stream closed without a response')));
			stream.end(request.body);
		});
}

function parseReason(body: string): string | undefined {
	if (!body) return undefined;
	const parsed: unknown = JSON.parse(body);
	if (parsed && typeof parsed === 'object' && 'reason' in parsed) {
		return String(parsed.reason);
	}
	return undefined;
}
