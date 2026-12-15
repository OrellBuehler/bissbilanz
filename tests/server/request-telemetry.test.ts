import { beforeEach, describe, expect, test, vi } from 'vitest';

const sentry = vi.hoisted(() => ({
	getActiveSpan: vi.fn(),
	getRootSpan: vi.fn()
}));
vi.mock('@sentry/sveltekit', () => sentry);

const { annotateRequestSpan, clientIdentity } =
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

describe('clientIdentity', () => {
	const nothing = {
		hasSession: false,
		hasUser: false,
		sentBearer: false,
		sentSessionCookie: false
	};

	test.each([
		['a signed-out client', nothing, 'signed_out'],
		['a web session', { ...nothing, hasSession: true, hasUser: true }, 'browser'],
		['an accepted token', { ...nothing, hasUser: true, sentBearer: true }, 'api'],
		['a refused token', { ...nothing, sentBearer: true }, 'api_rejected'],
		['a refused session cookie', { ...nothing, sentSessionCookie: true }, 'browser_rejected'],
		[
			'a refused token beside a stale cookie',
			{ ...nothing, sentBearer: true, sentSessionCookie: true },
			'api_rejected'
		]
	])('%s is %s', (_name, request, expected) => {
		expect(clientIdentity(request)).toBe(expected);
		expect(expected).not.toMatch(/auth|token|bearer|session|credential|secret|password/);
	});
});
