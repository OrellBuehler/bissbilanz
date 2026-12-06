import * as Sentry from '@sentry/sveltekit';
import {
	apnsConfig,
	buildWidgetPush,
	classifyApnsResponse,
	createHttp2Transport,
	createProviderTokens,
	type ApnsConfig,
	type ApnsResponse,
	type ApnsTransport
} from './apns';
import {
	dropWidgetPushToken,
	listWidgetPushTargets,
	markWidgetPushed,
	type WidgetPushTarget
} from './installations';

/** Writes within this window after the first one go out as one push. */
export const WIDGET_PUSH_BURST_MS = 15_000;
/**
 * At most one push per installation in this interval. WidgetKit grants a widget
 * 40 to 70 reloads a day and Apple asks providers to throttle; a change inside
 * the interval is still delivered, as one push at its end.
 */
export const WIDGET_PUSH_INTERVAL_MS = 15 * 60_000;
/**
 * After a refusal that every push would get (wrong key, team, topic or App ID)
 * nothing is sent for this long; the pushes owed meanwhile go out after it.
 */
export const WIDGET_PUSH_CONFIG_PAUSE_MS = 60 * 60_000;
/**
 * A push APNs asked to retry (429, 5xx, an expired provider token, a dropped
 * connection) is owed again after the interval, doubling per attempt up to
 * this; the device gets nothing sooner, however many writes come in between.
 */
export const WIDGET_PUSH_RETRY_MAX_MS = 4 * 60 * 60_000;
/** Retries of one push before it is given up until the next write. */
export const WIDGET_PUSH_MAX_RETRIES = 5;

export type WidgetPushStore = {
	targets: (userId: string, bundleId: string) => Promise<WidgetPushTarget[]>;
	markPushed: (id: string, at: Date) => Promise<void>;
	dropToken: (id: string, pushToken: string) => Promise<void>;
};

type UserState = {
	/** Token families that made the pending changes; null for an unknown origin. */
	origins: Set<string | null>;
	/** Installations whose push was held back by the interval. */
	owed: Set<string>;
	timer: ReturnType<typeof setTimeout> | null;
	timerAt: number;
	flushing: boolean;
};

type ProviderTokens = { get(): Promise<string>; invalidate(): void };

/** What a delivery attempt leaves for the installation. */
type Delivery = 'done' | 'retry' | 'paused';

function errorCode(err: unknown): string {
	if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
		return err.code;
	}
	return err instanceof Error ? err.name : typeof err;
}

export function createWidgetNotifier(deps: {
	config: () => ApnsConfig | null;
	transport: () => ApnsTransport;
	store: WidgetPushStore;
	providerTokens?: (config: ApnsConfig) => ProviderTokens;
	now?: () => number;
}) {
	const now = deps.now ?? Date.now;
	const users = new Map<string, UserState>();
	const reported = new Set<string>();
	/** Installations APNs asked to retry: how often, and not before when. */
	const retries = new Map<string, { attempts: number; notBefore: number }>();
	let pausedUntil = 0;
	let tokens: { key: string; source: ProviderTokens } | null = null;

	// Apple refuses a provider token refreshed more often than every 20 minutes,
	// so the signer lives as long as the key material does.
	const providerTokens =
		deps.providerTokens ??
		((config: ApnsConfig) => {
			const key = `${config.teamId}:${config.keyId}:${config.privateKey}`;
			if (tokens?.key !== key) tokens = { key, source: createProviderTokens(config, now) };
			return tokens.source;
		});

	// One report per problem and process, keyed by error code or APNs reason (a
	// bounded set): a misconfigured key would otherwise raise an event per push.
	const reportOnce = (key: string, report: () => void) => {
		if (reported.has(key)) return;
		reported.add(key);
		report();
	};

	const schedule = (userId: string, state: UserState, delayMs: number) => {
		const at = now() + delayMs;
		if (state.timer && state.timerAt <= at) return;
		if (state.timer) clearTimeout(state.timer);
		state.timerAt = at;
		state.timer = setTimeout(() => {
			state.timer = null;
			void run(userId, state);
		}, delayMs);
		state.timer.unref?.();
	};

	const run = async (userId: string, state: UserState) => {
		if (state.flushing) {
			schedule(userId, state, WIDGET_PUSH_BURST_MS);
			return;
		}
		state.flushing = true;
		try {
			await flush(userId, state);
		} catch (err) {
			console.error('[widget-push] Flush failed:', err);
			Sentry.captureException(err, { level: 'warning', tags: { job: 'widget-push' } });
		} finally {
			state.flushing = false;
			if (!state.timer && state.origins.size === 0 && state.owed.size === 0) {
				users.delete(userId);
			}
		}
	};

	const warnOnce = (key: string, message: string) =>
		reportOnce(key, () =>
			Sentry.captureMessage(message, { level: 'warning', tags: { job: 'widget-push' } })
		);

	/** Stops all sending for a while: the configuration, not the device, is wrong. */
	const pause = (): Delivery => {
		pausedUntil = now() + WIDGET_PUSH_CONFIG_PAUSE_MS;
		return 'paused';
	};

	const deliver = async (config: ApnsConfig, target: WidgetPushTarget): Promise<Delivery> => {
		const source = providerTokens(config);
		let providerToken: string;
		try {
			providerToken = await source.get();
		} catch (err) {
			console.error('[widget-push] Signing the provider token failed:', err);
			reportOnce(`sign:${errorCode(err)}`, () =>
				Sentry.captureException(err, { level: 'warning', tags: { job: 'widget-push' } })
			);
			return pause();
		}
		const at = now();
		const request = buildWidgetPush(
			config,
			target.environment,
			target.pushToken,
			providerToken,
			at
		);
		let response: ApnsResponse;
		try {
			response = await deps.transport()(request);
		} catch (err) {
			console.error('[widget-push] Delivery failed:', err);
			reportOnce(`transport:${errorCode(err)}`, () =>
				Sentry.captureException(err, { level: 'warning', tags: { job: 'widget-push' } })
			);
			return 'retry';
		}
		const reason = response.reason ?? '';
		switch (classifyApnsResponse(response)) {
			case 'delivered':
				await deps.store.markPushed(target.id, new Date(at));
				return 'done';
			case 'unregistered':
				await deps.store.dropToken(target.id, target.pushToken);
				return 'done';
			case 'bad-device-token':
				// The token is not one of this environment's: a Release build run from Xcode
				// registers a sandbox token as production. The app registers it again daily.
				warnOnce(
					'apns:BadDeviceToken',
					'APNs refused a widget push token as BadDeviceToken (wrong environment?)'
				);
				await deps.store.dropToken(target.id, target.pushToken);
				return 'done';
			case 'expired-provider-token':
				source.invalidate();
				Sentry.addBreadcrumb({
					category: 'widget-push',
					message: 'APNs called the provider token expired',
					data: { status: response.status, reason }
				});
				return 'retry';
			case 'misconfigured':
				warnOnce(
					`apns:${response.status}:${reason}`,
					`APNs refuses every widget push: ${response.status} ${reason}. Check APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID and Push Notifications on the App IDs.`
				);
				return pause();
			case 'later':
				Sentry.addBreadcrumb({
					category: 'widget-push',
					message: 'APNs deferred a widget push',
					data: { status: response.status, reason }
				});
				return 'retry';
			case 'failed':
				warnOnce(
					`apns:${response.status}:${reason}`,
					`APNs refused a widget push: ${response.status} ${reason}`.trim()
				);
				return 'done';
		}
	};

	/** When the installation may be tried again, or null once its retries are spent. */
	const backOff = (id: string): number | null => {
		const attempts = (retries.get(id)?.attempts ?? 0) + 1;
		const notBefore =
			now() + Math.min(WIDGET_PUSH_INTERVAL_MS * 2 ** (attempts - 1), WIDGET_PUSH_RETRY_MAX_MS);
		retries.set(id, { attempts, notBefore });
		if (attempts <= WIDGET_PUSH_MAX_RETRIES) return notBefore;
		Sentry.addBreadcrumb({
			category: 'widget-push',
			message: 'Gave up a widget push until the next change',
			data: { attempts }
		});
		return null;
	};

	const forgetOldRetries = () => {
		for (const [id, retry] of retries) {
			if (retry.notBefore + WIDGET_PUSH_RETRY_MAX_MS < now()) retries.delete(id);
		}
	};

	const flush = async (userId: string, state: UserState) => {
		const origins = state.origins;
		const owed = state.owed;
		state.origins = new Set();
		state.owed = new Set();
		const config = deps.config();
		if (!config) return;
		forgetOldRetries();

		const targets = await deps.store.targets(userId, config.bundleId);
		let nextDue: number | null = null;
		const owe = (id: string, at: number) => {
			state.owed.add(id);
			nextDue = Math.min(nextDue ?? at, at);
		};
		for (const target of targets) {
			const wanted =
				owed.has(target.id) ||
				[...origins].some((origin) => origin === null || origin !== target.originFamilyId);
			if (!wanted) continue;

			const dueAt = Math.max(
				pausedUntil,
				target.lastPushedAt ? target.lastPushedAt.getTime() + WIDGET_PUSH_INTERVAL_MS : 0,
				retries.get(target.id)?.notBefore ?? 0
			);
			if (dueAt > now()) {
				owe(target.id, dueAt);
				continue;
			}
			let delivery: Delivery;
			try {
				delivery = await deliver(config, target);
			} catch (err) {
				// Recording the outcome failed; the push itself was sent or refused.
				console.error('[widget-push] Recording a push failed:', err);
				reportOnce(`store:${errorCode(err)}`, () =>
					Sentry.captureException(err, { level: 'warning', tags: { job: 'widget-push' } })
				);
				delivery = 'done';
			}
			if (delivery === 'done') {
				retries.delete(target.id);
			} else if (delivery === 'paused') {
				owe(target.id, pausedUntil);
			} else {
				const retryAt = backOff(target.id);
				if (retryAt !== null) owe(target.id, retryAt);
			}
		}
		if (nextDue !== null) schedule(userId, state, nextDue - now());
	};

	return {
		/**
		 * Records that a user's widget data changed. Never throws and never waits:
		 * the push goes out from a timer, after the request that caused it.
		 * `originFamilyId` is the token family of the device that made the change;
		 * that device's own widgets are already current and are skipped.
		 */
		notify(userId: string, originFamilyId: string | null = null) {
			if (!deps.config()) return;
			let state = users.get(userId);
			if (!state) {
				state = { origins: new Set(), owed: new Set(), timer: null, timerAt: 0, flushing: false };
				users.set(userId, state);
			}
			state.origins.add(originFamilyId);
			schedule(userId, state, WIDGET_PUSH_BURST_MS);
		},
		pendingUsers: () => users.size
	};
}

let transport: ApnsTransport | null = null;

const widgetNotifier = createWidgetNotifier({
	config: apnsConfig,
	transport: () => (transport ??= createHttp2Transport()),
	store: {
		targets: listWidgetPushTargets,
		markPushed: markWidgetPushed,
		dropToken: dropWidgetPushToken
	}
});

export const notifyWidgetChange = (userId: string, originFamilyId: string | null = null) =>
	widgetNotifier.notify(userId, originFamilyId);
