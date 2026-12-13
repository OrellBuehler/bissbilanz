import { beforeEach, describe, expect, test, vi } from 'vitest';

const sentry = vi.hoisted(() => ({
	getActiveSpan: vi.fn(),
	getRootSpan: vi.fn()
}));
vi.mock('@sentry/sveltekit', () => sentry);

const { annotateRequestSpan, requestCredential } =
	await import('../../src/lib/server/request-telemetry');

describe('annotateRequestSpan', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	test('sets the attributes on the root span, not the active child', () => {
		const child = { setAttributes: vi.fn() };
		const root = { setAttributes: vi.fn() };
		sentry.getActiveSpan.mockReturnValue(child);
		sentry.getRootSpan.mockReturnValue(root);

		annotateRequestSpan({ 'client.platform': 'ios' });

		expect(sentry.getRootSpan).toHaveBeenCalledWith(child);
		expect(root.setAttributes).toHaveBeenCalledWith({ 'client.platform': 'ios' });
		expect(child.setAttributes).not.toHaveBeenCalled();
	});

	test('does nothing outside a traced request', () => {
		sentry.getActiveSpan.mockReturnValue(undefined);

		annotateRequestSpan({ 'client.platform': 'ios' });

		expect(sentry.getRootSpan).not.toHaveBeenCalled();
	});
});

describe('requestCredential', () => {
	const nothing = {
		hasSession: false,
		hasUser: false,
		sentBearer: false,
		sentSessionCookie: false
	};

	test.each([
		['a signed-out client', nothing, 'none'],
		['a web session', { ...nothing, hasSession: true, hasUser: true }, 'session'],
		['an accepted token', { ...nothing, hasUser: true, sentBearer: true }, 'bearer'],
		['a refused token', { ...nothing, sentBearer: true }, 'bearer_rejected'],
		['a refused session cookie', { ...nothing, sentSessionCookie: true }, 'session_rejected'],
		[
			'a refused token beside a stale cookie',
			{ ...nothing, sentBearer: true, sentSessionCookie: true },
			'bearer_rejected'
		]
	])('%s is %s', (_name, request, expected) => {
		expect(requestCredential(request)).toBe(expected);
	});
});
