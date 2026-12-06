import { createServer, type Http2Server, type ServerHttp2Stream } from 'node:http2';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import {
	decodeJwt,
	decodeProtectedHeader,
	exportPKCS8,
	exportSPKI,
	generateKeyPair,
	importSPKI,
	jwtVerify
} from 'jose';

const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
const pem = await exportPKCS8(privateKey);

const env = vi.hoisted(() => ({
	apns: {
		keyId: undefined as string | undefined,
		teamId: undefined as string | undefined,
		privateKey: undefined as string | undefined,
		bundleId: undefined as string | undefined
	}
}));
vi.mock('$lib/server/env', () => ({ config: env }));
vi.mock('@sentry/sveltekit', () => ({ captureMessage: vi.fn() }));
const Sentry = await import('@sentry/sveltekit');

const {
	apnsConfig,
	buildWidgetPush,
	checkApnsKey,
	classifyApnsResponse,
	createHttp2Transport,
	createProviderTokens,
	PROVIDER_TOKEN_TTL_MS
} = await import('../../src/lib/server/widgets/apns');

const apns = {
	keyId: 'KEY1234567',
	teamId: 'TEAM123456',
	// Env vars carry the .p8 with escaped newlines.
	privateKey: pem.replace(/\n/g, '\\n'),
	bundleId: 'com.example.app'
};

describe('apnsConfig', () => {
	test('is null until every piece of key material is set', () => {
		expect(apnsConfig()).toBeNull();
		Object.assign(env.apns, { ...apns, bundleId: undefined });
		expect(apnsConfig()).toBeNull();
		Object.assign(env.apns, apns);
		expect(apnsConfig()).toEqual(apns);
	});
});

describe('createProviderTokens', () => {
	test('signs an ES256 token with the key id and the team as issuer', async () => {
		const token = await createProviderTokens(apns, () => 1_800_000_000_000).get();
		expect(decodeProtectedHeader(token)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
		expect(decodeJwt(token)).toEqual({ iss: 'TEAM123456', iat: 1_800_000_000 });
		const spki = await importSPKI(await exportSPKI(publicKey), 'ES256');
		await expect(jwtVerify(token, spki)).resolves.toBeTruthy();
	});

	test('reuses a token for 40 minutes, then signs a new one', async () => {
		let now = 1_800_000_000_000;
		const tokens = createProviderTokens(apns, () => now);
		const first = await tokens.get();
		now += PROVIDER_TOKEN_TTL_MS - 1;
		expect(await tokens.get()).toBe(first);
		now += 1;
		const second = await tokens.get();
		expect(second).not.toBe(first);
		expect(decodeJwt(second).iat).toBe(Math.floor(now / 1000));
	});

	test('honours an invalidation only once the token is 20 minutes old', async () => {
		let now = 1_800_000_000_000;
		const tokens = createProviderTokens(apns, () => now);
		const first = await tokens.get();
		now += 19 * 60_000;
		tokens.invalidate();
		expect(await tokens.get()).toBe(first);
		now += 60_000;
		tokens.invalidate();
		expect(await tokens.get()).not.toBe(first);
	});

	test('does not cache a failed signature', async () => {
		const tokens = createProviderTokens({ ...apns, privateKey: 'not a key' });
		await expect(tokens.get()).rejects.toThrow();
		await expect(tokens.get()).rejects.toThrow();
	});
});

describe('checkApnsKey', () => {
	test('accepts a .p8 key', async () => {
		await expect(checkApnsKey(apns)).resolves.toBe(true);
		expect(Sentry.captureMessage).not.toHaveBeenCalled();
	});

	test('reports a key that is not one, without logging it', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			await expect(checkApnsKey({ ...apns, privateKey: 'secret-but-broken' })).resolves.toBe(false);
			expect(error).toHaveBeenCalledTimes(1);
			expect(String(error.mock.calls[0])).not.toContain('secret-but-broken');
			expect(Sentry.captureMessage).toHaveBeenCalledWith(
				'APNS_PRIVATE_KEY is not a usable .p8 key',
				expect.objectContaining({ level: 'error' })
			);
		} finally {
			error.mockRestore();
		}
	});
});

describe('buildWidgetPush', () => {
	test('addresses a widgets push to the device in the right environment', () => {
		const request = buildWidgetPush(apns, 'sandbox', 'abc123', 'jwt', 1_800_000_000_500);
		expect(request).toEqual({
			origin: 'https://api.sandbox.push.apple.com',
			path: '/3/device/abc123',
			headers: {
				authorization: 'bearer jwt',
				'apns-push-type': 'widgets',
				'apns-topic': 'com.example.app.push-type.widgets',
				'apns-priority': '5',
				'apns-expiration': '1800003600',
				'content-type': 'application/json'
			},
			body: '{"aps":{"content-changed":true}}'
		});
		expect(buildWidgetPush(apns, 'production', 'abc', 'jwt', 0).origin).toBe(
			'https://api.push.apple.com'
		);
	});
});

describe('classifyApnsResponse', () => {
	test.each([
		[{ status: 200 }, 'delivered'],
		[{ status: 410, reason: 'Unregistered' }, 'unregistered'],
		[{ status: 410, reason: 'ExpiredToken' }, 'unregistered'],
		[{ status: 400, reason: 'BadDeviceToken' }, 'bad-device-token'],
		[{ status: 403, reason: 'ExpiredProviderToken' }, 'expired-provider-token'],
		[{ status: 400, reason: 'DeviceTokenNotForTopic' }, 'misconfigured'],
		[{ status: 400, reason: 'TopicDisallowed' }, 'misconfigured'],
		[{ status: 403, reason: 'InvalidProviderToken' }, 'misconfigured'],
		[{ status: 403, reason: 'MissingProviderToken' }, 'misconfigured'],
		[{ status: 429, reason: 'TooManyRequests' }, 'later'],
		[{ status: 429, reason: 'TooManyProviderTokenUpdates' }, 'later'],
		[{ status: 503, reason: 'ServiceUnavailable' }, 'later'],
		[{ status: 413, reason: 'PayloadTooLarge' }, 'failed'],
		[{ status: 403, reason: 'BadEnvironmentKeyIdInToken' }, 'failed'],
		[{ status: 400 }, 'failed']
	] as const)('%o is %s', (response, outcome) => {
		expect(classifyApnsResponse(response)).toBe(outcome);
	});
});

describe('createHttp2Transport', () => {
	let server: Http2Server;
	let origin: string;
	let handler: (stream: ServerHttp2Stream, headers: Record<string, unknown>, body: string) => void;

	beforeAll(async () => {
		server = createServer();
		server.on('stream', (stream, headers) => {
			let body = '';
			stream.setEncoding('utf8');
			stream.on('data', (chunk: string) => (body += chunk));
			stream.on('end', () => handler(stream as ServerHttp2Stream, headers, body));
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
	});

	afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

	test('posts the request over HTTP/2 and reads the reason', async () => {
		const seen: { headers: Record<string, unknown>; body: string }[] = [];
		handler = (stream, headers, body) => {
			seen.push({ headers, body });
			stream.respond({ ':status': 410, 'content-type': 'application/json' });
			stream.end(JSON.stringify({ reason: 'Unregistered', timestamp: 1 }));
		};
		const transport = createHttp2Transport();
		const request = { ...buildWidgetPush(apns, 'sandbox', 'abc', 'jwt', 0), origin };

		await expect(transport(request)).resolves.toEqual({ status: 410, reason: 'Unregistered' });
		expect(seen[0].headers).toMatchObject({
			':method': 'POST',
			':path': '/3/device/abc',
			'apns-push-type': 'widgets',
			'apns-topic': 'com.example.app.push-type.widgets',
			authorization: 'bearer jwt'
		});
		expect(seen[0].body).toBe('{"aps":{"content-changed":true}}');

		handler = (stream) => {
			stream.respond({ ':status': 200 });
			stream.end();
		};
		await expect(transport(request)).resolves.toEqual({ status: 200, reason: undefined });
	});

	test('rejects a body that is not JSON', async () => {
		handler = (stream) => {
			stream.respond({ ':status': 500 });
			stream.end('<html>');
		};
		const transport = createHttp2Transport();
		await expect(
			transport({ origin, path: '/3/device/abc', headers: {}, body: '{}' })
		).rejects.toThrow();
	});

	test('gives up on a request that gets no answer and never reuses that connection', async () => {
		const sessions = new Set<unknown>();
		const track = (session: unknown) => sessions.add(session);
		server.on('session', track);
		try {
			let calls = 0;
			handler = (stream) => {
				calls += 1;
				if (calls === 1) return;
				stream.respond({ ':status': 200 });
				stream.end();
			};
			const transport = createHttp2Transport(50);
			const request = { origin, path: '/3/device/abc', headers: {}, body: '{}' };
			await expect(transport(request)).rejects.toThrow('APNs request timed out');
			await expect(transport(request)).resolves.toEqual({ status: 200, reason: undefined });
			expect(sessions.size).toBe(2);
		} finally {
			server.off('session', track);
		}
	});

	test('opens a new connection after the server sends GOAWAY', async () => {
		const sessions = new Set<unknown>();
		const track = (session: unknown) => sessions.add(session);
		server.on('session', track);
		try {
			handler = (stream) => {
				stream.respond({ ':status': 200 });
				stream.end();
				stream.session?.goaway();
			};
			const transport = createHttp2Transport();
			const request = { origin, path: '/3/device/abc', headers: {}, body: '{}' };
			await expect(transport(request)).resolves.toEqual({ status: 200, reason: undefined });
			await vi.waitFor(() => expect(sessions.size).toBe(1));
			await new Promise((resolve) => setTimeout(resolve, 20));
			await expect(transport(request)).resolves.toEqual({ status: 200, reason: undefined });
			expect(sessions.size).toBe(2);
		} finally {
			server.off('session', track);
		}
	});

	test('rejects when the host refuses the connection', async () => {
		const closed = createServer();
		await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
		const port = (closed.address() as { port: number }).port;
		await new Promise<void>((resolve) => closed.close(() => resolve()));

		const transport = createHttp2Transport();
		await expect(
			transport({
				origin: `http://127.0.0.1:${port}`,
				path: '/3/device/abc',
				headers: {},
				body: '{}'
			})
		).rejects.toThrow();
	});
});
