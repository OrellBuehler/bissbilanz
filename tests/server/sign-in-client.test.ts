import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const captureException = vi.hoisted(() => vi.fn());
const startAuthentication = vi.hoisted(() => vi.fn());
const startRegistration = vi.hoisted(() => vi.fn());
vi.mock('@sentry/sveltekit', () => ({ captureException }));
vi.mock('@simplewebauthn/browser', () => ({ startAuthentication, startRegistration }));

const { authRequest, confirmWithPasskey, createPasskey, signInWithPasskey } =
	await import('../../src/lib/sign-in/client');
const { failureMessage } = await import('../../src/lib/sign-in/messages');

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => Response.json(body, { status });
const sent = (call: number) => {
	const [url, init] = fetchMock.mock.calls[call];
	return { url, method: init.method, body: init.body && JSON.parse(init.body) };
};
const named = (name: string) => Object.assign(new Error(name), { name });

beforeEach(() => {
	vi.clearAllMocks();
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	vi.stubGlobal('navigator', { onLine: true });
});
afterEach(() => vi.unstubAllGlobals());

describe('authRequest', () => {
	test('returns the data, or the code the server refused with', async () => {
		fetchMock.mockResolvedValueOnce(json({ location: '/home', external: false }));
		expect(await authRequest('POST', 'local/login', { username: 'a' })).toEqual({
			ok: true,
			data: { location: '/home', external: false }
		});
		expect(sent(0)).toEqual({
			url: '/api/auth/local/login',
			method: 'POST',
			body: { username: 'a' }
		});
		fetchMock.mockResolvedValueOnce(json({ code: 'invalid_credentials' }, 401));
		expect(await authRequest('GET', 'security')).toEqual({
			ok: false,
			failure: 'invalid_credentials'
		});
	});

	test('a page from a proxy is a failure without a code', async () => {
		fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 502 }));
		expect(await authRequest('GET', 'security')).toEqual({ ok: false, failure: 'failed' });
		fetchMock.mockResolvedValueOnce(new Response('slow down', { status: 429 }));
		expect(await authRequest('GET', 'security')).toEqual({ ok: false, failure: 'rate_limited' });
	});

	test('tells no connection from a request that failed, and reports only the latter', async () => {
		fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
		expect(await authRequest('GET', 'security')).toEqual({ ok: false, failure: 'failed' });
		expect(captureException).toHaveBeenCalledTimes(1);
		vi.stubGlobal('navigator', { onLine: false });
		expect(await authRequest('GET', 'security')).toEqual({ ok: false, failure: 'offline' });
		expect(captureException).toHaveBeenCalledTimes(1);
	});
});

describe('passkeys', () => {
	test('sign in with what the browser signed, for the app that asked', async () => {
		fetchMock.mockResolvedValueOnce(json({ challenge: 'c' }));
		fetchMock.mockResolvedValueOnce(json({ location: 'bissbilanz://x', external: true }));
		startAuthentication.mockResolvedValue({ id: 'key' });
		expect((await signInWithPasskey({ app: 'app-1' })).ok).toBe(true);
		expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: { challenge: 'c' } });
		expect(sent(0).url).toBe('/api/auth/passkey/options');
		expect(sent(1)).toMatchObject({
			url: '/api/auth/passkey/login',
			body: { passkey: { id: 'key' }, app: 'app-1' }
		});
	});

	test('confirm a change', async () => {
		fetchMock.mockResolvedValueOnce(json({ challenge: 'c' }));
		fetchMock.mockResolvedValueOnce(json({ ok: true }));
		startAuthentication.mockResolvedValue({ id: 'key' });
		expect((await confirmWithPasskey()).ok).toBe(true);
		expect(sent(1).url).toBe('/api/auth/security/confirm');
	});

	test('are made from the options the server gave', async () => {
		startRegistration.mockResolvedValue({ id: 'key' });
		fetchMock.mockResolvedValueOnce(json({ passkey: { id: '1' } }, 201));
		expect(await createPasskey({ challenge: 'c' } as never)).toEqual({
			ok: true,
			data: { passkey: { id: '1' } }
		});
		expect(sent(0)).toMatchObject({
			url: '/api/auth/security/passkeys',
			body: { passkey: { id: 'key' } }
		});
	});

	test.each([
		['NotAllowedError', 'cancelled', 0],
		['AbortError', 'cancelled', 0],
		['InvalidStateError', 'passkey_exists', 0],
		['SecurityError', 'passkey_failed', 1]
	])('%s from the browser is %s', async (name, failure, reports) => {
		startRegistration.mockRejectedValue(named(name));
		expect(await createPasskey({ challenge: 'c' } as never)).toEqual({ ok: false, failure });
		expect(fetchMock).not.toHaveBeenCalled();
		expect(captureException).toHaveBeenCalledTimes(reports);
	});

	test('no dialog opens when the server refuses the options', async () => {
		fetchMock.mockImplementation(async () => json({ code: 'not_available' }, 404));
		expect(await signInWithPasskey()).toEqual({ ok: false, failure: 'not_available' });
		expect(await confirmWithPasskey()).toEqual({ ok: false, failure: 'not_available' });
		expect(startAuthentication).not.toHaveBeenCalled();
	});
});

describe('failureMessage', () => {
	test('has a text for every failure but the person’s own', () => {
		expect(failureMessage('cancelled')).toBeNull();
		expect(failureMessage('password_too_short')).toContain('10');
		expect(failureMessage('password_too_long')).toContain('256');
		expect(failureMessage('invalid_credentials')).not.toBe(failureMessage('failed'));
	});

	test('a code of a newer server gets the general text', () => {
		expect(failureMessage('something_new' as never)).toBe(failureMessage('failed'));
	});
});
