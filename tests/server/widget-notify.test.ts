import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { decodeJwt, decodeProtectedHeader, exportPKCS8, generateKeyPair } from 'jose';
import * as Sentry from '@sentry/sveltekit';
import type { ApnsRequest, ApnsResponse } from '../../src/lib/server/widgets/apns';
import type { WidgetPushTarget } from '../../src/lib/server/widgets/installations';

vi.mock('@sentry/sveltekit', () => ({
	captureMessage: vi.fn(),
	captureException: vi.fn(),
	addBreadcrumb: vi.fn()
}));
vi.mock('$lib/server/env', () => ({
	config: { apns: {} }
}));
vi.mock('../../src/lib/server/widgets/installations', () => ({
	listWidgetPushTargets: vi.fn(),
	markWidgetPushed: vi.fn(),
	dropWidgetPushToken: vi.fn()
}));

const {
	createWidgetNotifier,
	notifyWidgetChange,
	WIDGET_PUSH_BURST_MS,
	WIDGET_PUSH_CONFIG_PAUSE_MS,
	WIDGET_PUSH_INTERVAL_MS,
	WIDGET_PUSH_MAX_RETRIES,
	WIDGET_PUSH_RETRY_MAX_MS
} = await import('../../src/lib/server/widgets/notify');

const { privateKey } = await generateKeyPair('ES256', { extractable: true });
const apns = {
	keyId: 'KEY1234567',
	teamId: 'TEAM123456',
	privateKey: await exportPKCS8(privateKey),
	bundleId: 'com.example.app'
};

const START = Date.UTC(2026, 11, 6, 12, 0, 0);

function target(overrides: Partial<WidgetPushTarget> = {}): WidgetPushTarget {
	return {
		id: 'inst-1',
		pushToken: 'aa11',
		environment: 'production',
		originFamilyId: null,
		lastPushedAt: null,
		...overrides
	};
}

function setup(
	options: { targets?: WidgetPushTarget[]; configured?: boolean; realSigner?: boolean } = {}
) {
	let targets = options.targets ?? [target()];
	const requests: ApnsRequest[] = [];
	let respond: (request: ApnsRequest) => Promise<ApnsResponse> = async () => ({ status: 200 });
	const store = {
		targets: vi.fn(async () => targets),
		markPushed: vi.fn(async (id: string, at: Date) => {
			targets = targets.map((t) => (t.id === id ? { ...t, lastPushedAt: at } : t));
		}),
		dropToken: vi.fn(async () => {})
	};
	let version = 1;
	const signer = {
		get: vi.fn(async () => `jwt-${version}`),
		invalidate: vi.fn(() => {
			version += 1;
		})
	};
	const notifier = createWidgetNotifier({
		config: () => (options.configured === false ? null : apns),
		transport: () => async (request) => {
			requests.push(request);
			return respond(request);
		},
		store,
		providerTokens: options.realSigner ? undefined : () => signer
	});
	return {
		notifier,
		store,
		signer,
		requests,
		respond: (fn: typeof respond) => (respond = fn),
		setTargets: (next: WidgetPushTarget[]) => (targets = next)
	};
}

describe('widget notifier', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(START);
		vi.clearAllMocks();
		vi.spyOn(console, 'error').mockReturnValue();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	test('sends one widgets push after a burst of writes', async () => {
		const { notifier, requests, store } = setup();
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(5_000);
		notifier.notify('user-1');
		notifier.notify('user-1');
		expect(requests).toHaveLength(0);

		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS - 5_000);
		expect(requests).toEqual([
			{
				origin: 'https://api.push.apple.com',
				path: '/3/device/aa11',
				headers: {
					authorization: 'bearer jwt-1',
					'apns-push-type': 'widgets',
					'apns-topic': 'com.example.app.push-type.widgets',
					'apns-priority': '5',
					'apns-expiration': String((START + 15_000) / 1000 + 3600),
					'content-type': 'application/json'
				},
				body: '{"aps":{"content-changed":true}}'
			}
		]);
		expect(store.targets).toHaveBeenCalledWith('user-1', 'com.example.app');
		expect(store.markPushed).toHaveBeenCalledWith('inst-1', new Date(START + 15_000));
		expect(notifier.pendingUsers()).toBe(0);
	});

	test('signs with the APNs key and keeps the provider token between pushes', async () => {
		const { notifier, requests, setTargets } = setup({ realSigner: true });
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		await vi.waitFor(() => expect(requests).toHaveLength(1));

		const jwt = requests[0].headers.authorization.replace('bearer ', '');
		expect(decodeProtectedHeader(jwt)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
		expect(decodeJwt(jwt).iss).toBe('TEAM123456');

		setTargets([target({ id: 'inst-2', pushToken: 'bb22' })]);
		notifier.notify('user-2');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		await vi.waitFor(() => expect(requests).toHaveLength(2));
		expect(requests[1].headers.authorization).toBe(requests[0].headers.authorization);
	});

	test('does nothing when APNs is not configured', async () => {
		const { notifier, requests, store } = setup({ configured: false });
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_INTERVAL_MS);
		expect(requests).toHaveLength(0);
		expect(store.targets).not.toHaveBeenCalled();
		expect(notifier.pendingUsers()).toBe(0);
	});

	test('skips the installation the change came from', async () => {
		const { notifier, requests } = setup({
			targets: [
				target({ id: 'phone', pushToken: 'aa01', originFamilyId: 'family-phone' }),
				target({ id: 'ipad', pushToken: 'aa02', originFamilyId: 'family-ipad' })
			]
		});
		notifier.notify('user-1', 'family-phone');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests.map((r) => r.path)).toEqual(['/3/device/aa02']);
	});

	test('pushes everywhere when a burst mixes origins', async () => {
		const { notifier, requests } = setup({
			targets: [target({ id: 'phone', pushToken: 'aa01', originFamilyId: 'family-phone' })]
		});
		notifier.notify('user-1', 'family-phone');
		notifier.notify('user-1', null);
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(1);
	});

	test('holds a push inside the interval and sends it when the interval ends', async () => {
		const { notifier, requests } = setup();
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(1);

		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(1);
		expect(notifier.pendingUsers()).toBe(1);

		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_INTERVAL_MS - WIDGET_PUSH_BURST_MS - 1);
		expect(requests).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(requests).toHaveLength(2);
		expect(notifier.pendingUsers()).toBe(0);
	});

	test('a new write does not wait behind a held push for another installation', async () => {
		const { notifier, requests, setTargets } = setup();
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(1);

		setTargets([
			target({ lastPushedAt: new Date(START + WIDGET_PUSH_BURST_MS) }),
			target({ id: 'inst-2', pushToken: 'bb22' })
		]);
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests.map((r) => r.path)).toEqual(['/3/device/aa11', '/3/device/bb22']);
	});

	test('drops a device token APNs no longer accepts', async () => {
		const { notifier, store, respond } = setup();
		respond(async () => ({ status: 410, reason: 'Unregistered' }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(store.dropToken).toHaveBeenCalledWith('inst-1', 'aa11');
		expect(store.markPushed).not.toHaveBeenCalled();
	});

	test('an expired provider token is signed again and the push retried later', async () => {
		const { notifier, requests, respond, signer, store } = setup();
		respond(async () => ({ status: 403, reason: 'ExpiredProviderToken' }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(signer.invalidate).toHaveBeenCalledTimes(1);
		expect(Sentry.captureMessage).not.toHaveBeenCalled();

		respond(async () => ({ status: 200 }));
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_INTERVAL_MS);
		expect(requests.map((r) => r.headers.authorization)).toEqual(['bearer jwt-1', 'bearer jwt-2']);
		expect(store.markPushed).toHaveBeenCalledTimes(1);
		expect(notifier.pendingUsers()).toBe(0);
	});

	test('a throttled push is retried after the interval and the device gets nothing sooner', async () => {
		const { notifier, requests, respond, store } = setup();
		respond(async () => ({ status: 429, reason: 'TooManyRequests' }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(1);
		expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
			expect.objectContaining({ category: 'widget-push' })
		);
		expect(Sentry.captureMessage).not.toHaveBeenCalled();

		respond(async () => ({ status: 200 }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_INTERVAL_MS - WIDGET_PUSH_BURST_MS - 1);
		expect(requests).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(requests).toHaveLength(2);
		expect(store.markPushed).toHaveBeenCalledTimes(1);
		expect(notifier.pendingUsers()).toBe(0);
	});

	test('a push APNs keeps deferring is given up, and the device stays spaced', async () => {
		const { notifier, requests, respond } = setup();
		respond(async () => ({ status: 503, reason: 'ServiceUnavailable' }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(8 * 60 * 60_000);
		expect(requests).toHaveLength(WIDGET_PUSH_MAX_RETRIES + 1);
		expect(notifier.pendingUsers()).toBe(0);

		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(WIDGET_PUSH_MAX_RETRIES + 1);
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_RETRY_MAX_MS);
		expect(requests).toHaveLength(WIDGET_PUSH_MAX_RETRIES + 2);

		// Long after its last retry the device starts afresh.
		await vi.advanceTimersByTimeAsync(3 * WIDGET_PUSH_RETRY_MAX_MS);
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(WIDGET_PUSH_MAX_RETRIES + 3);
	});

	test('a configuration APNs refuses is reported once, keeps the tokens and pauses sending', async () => {
		const { notifier, requests, respond, store } = setup();
		respond(async () => ({ status: 400, reason: 'TopicDisallowed' }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		notifier.notify('user-2');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(1);
		expect(store.dropToken).not.toHaveBeenCalled();
		expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
		expect(Sentry.captureMessage).toHaveBeenCalledWith(
			expect.stringContaining('APNs refuses every widget push: 400 TopicDisallowed'),
			expect.objectContaining({ level: 'warning' })
		);

		respond(async () => ({ status: 200 }));
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_CONFIG_PAUSE_MS);
		expect(requests).toHaveLength(2);
		expect(store.markPushed).toHaveBeenCalledTimes(1);
	});

	test('a token of the wrong environment is dropped and reported once', async () => {
		const { notifier, respond, store } = setup();
		respond(async () => ({ status: 400, reason: 'BadDeviceToken' }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		notifier.notify('user-2');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(store.dropToken).toHaveBeenCalledTimes(2);
		expect(store.dropToken).toHaveBeenCalledWith('inst-1', 'aa11');
		expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
	});

	test('reports any other refusal once per reason and leaves it at that', async () => {
		const { notifier, requests, respond, store } = setup();
		respond(async () => ({ status: 413, reason: 'PayloadTooLarge' }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		notifier.notify('user-2');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(2);
		expect(store.dropToken).not.toHaveBeenCalled();
		expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
		expect(Sentry.captureMessage).toHaveBeenCalledWith(
			'APNs refused a widget push: 413 PayloadTooLarge',
			expect.anything()
		);
		expect(notifier.pendingUsers()).toBe(0);
	});

	test('a dropped connection is reported once per error code and retried', async () => {
		const { notifier, requests, respond, store } = setup({
			targets: [target({ id: 'a', pushToken: 'aa01' }), target({ id: 'b', pushToken: 'aa02' })]
		});
		respond(async (request) => {
			if (request.path.endsWith('aa01')) {
				throw Object.assign(new Error('read ECONNRESET 17.188.1.1:443'), { code: 'ECONNRESET' });
			}
			return { status: 200 };
		});
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(2);
		expect(store.markPushed).toHaveBeenCalledWith('b', expect.any(Date));
		expect(Sentry.captureException).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_INTERVAL_MS);
		expect(requests.map((r) => r.path)).toEqual([
			'/3/device/aa01',
			'/3/device/aa02',
			'/3/device/aa01'
		]);
		expect(Sentry.captureException).toHaveBeenCalledTimes(1);
	});

	test('a key that cannot sign pauses sending and is reported', async () => {
		const { notifier, requests, signer } = setup();
		signer.get.mockRejectedValueOnce(new Error('bad key'));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(0);
		expect(Sentry.captureException).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'bad key' }),
			expect.objectContaining({ tags: { job: 'widget-push' } })
		);

		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_CONFIG_PAUSE_MS);
		expect(requests).toHaveLength(1);
	});

	test('a push whose outcome cannot be recorded does not stop the others', async () => {
		const { notifier, requests, store } = setup({
			targets: [target({ id: 'a', pushToken: 'aa01' }), target({ id: 'b', pushToken: 'aa02' })]
		});
		store.markPushed.mockRejectedValueOnce(Object.assign(new Error('db down'), { code: '57P01' }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(2);
		expect(store.markPushed).toHaveBeenCalledTimes(2);
		expect(Sentry.captureException).toHaveBeenCalledTimes(1);
		expect(notifier.pendingUsers()).toBe(0);
	});

	test('reports a failed lookup instead of throwing', async () => {
		const { notifier, store } = setup();
		store.targets.mockRejectedValueOnce(new Error('db down'));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(Sentry.captureException).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'db down' }),
			expect.objectContaining({ tags: { job: 'widget-push' } })
		);
		expect(notifier.pendingUsers()).toBe(0);
	});

	test('a burst that ends while the last one is still sending waits for it', async () => {
		const { notifier, requests, respond } = setup({
			targets: [target({ id: 'a', pushToken: 'aa01' })]
		});
		let release: () => void = () => {};
		respond(
			() =>
				new Promise<ApnsResponse>((resolve) => {
					release = () => resolve({ status: 200 });
				})
		);
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		notifier.notify('user-1', 'other');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(1);
		release();
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(notifier.pendingUsers()).toBe(1);
	});

	test('the shared notifier is a no-op without APNs settings', () => {
		expect(() => notifyWidgetChange('user-1', 'family')).not.toThrow();
	});
});
