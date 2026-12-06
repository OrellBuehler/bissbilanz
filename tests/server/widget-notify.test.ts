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

const { createWidgetNotifier, notifyWidgetChange, WIDGET_PUSH_BURST_MS, WIDGET_PUSH_INTERVAL_MS } =
	await import('../../src/lib/server/widgets/notify');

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

	test('reports a rejected provider token once and asks for a new one', async () => {
		const { notifier, requests, respond, signer } = setup();
		respond(async () => ({ status: 403, reason: 'ExpiredProviderToken' }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);

		expect(signer.invalidate).toHaveBeenCalledTimes(2);
		expect(requests.map((r) => r.headers.authorization)).toEqual(['bearer jwt-1', 'bearer jwt-2']);
		expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
		expect(Sentry.captureMessage).toHaveBeenCalledWith(
			'APNs rejected the provider token: ExpiredProviderToken',
			expect.objectContaining({ level: 'warning' })
		);
	});

	test('leaves a throttled push as a breadcrumb', async () => {
		const { notifier, store, respond } = setup();
		respond(async () => ({ status: 429, reason: 'TooManyRequests' }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
			expect.objectContaining({ category: 'widget-push' })
		);
		expect(Sentry.captureMessage).not.toHaveBeenCalled();
		expect(store.markPushed).not.toHaveBeenCalled();
	});

	test('reports any other refusal once per reason', async () => {
		const { notifier, respond } = setup();
		respond(async () => ({ status: 400, reason: 'TopicDisallowed' }));
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		notifier.notify('user-2');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
		expect(Sentry.captureMessage).toHaveBeenCalledWith(
			'APNs refused a widget push: 400 TopicDisallowed',
			expect.anything()
		);
	});

	test('keeps going when one delivery throws', async () => {
		const { notifier, requests, respond, store } = setup({
			targets: [target({ id: 'a', pushToken: 'aa01' }), target({ id: 'b', pushToken: 'aa02' })]
		});
		respond(async (request) => {
			if (request.path.endsWith('aa01')) throw new Error('connection reset');
			return { status: 200 };
		});
		notifier.notify('user-1');
		await vi.advanceTimersByTimeAsync(WIDGET_PUSH_BURST_MS);
		expect(requests).toHaveLength(2);
		expect(store.markPushed).toHaveBeenCalledWith('b', expect.any(Date));
		expect(Sentry.captureException).toHaveBeenCalledTimes(1);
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
