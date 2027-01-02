import { beforeEach, describe, expect, test, vi } from 'vitest';

const setSecondFactorCookie = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/local-auth/sign-in', () => ({ setSecondFactorCookie }));

const { pageRedirect } = await import('../../src/lib/server/page-redirects');

const redirectOf = (path: string, { user = false, method = 'GET' } = {}) => {
	const url = new URL(path, 'https://bissbilanz.example');
	const event = {
		url,
		request: new Request(url, { method }),
		locals: user ? { user: {} } : {},
		cookies: 'the cookies'
	};
	return pageRedirect(event as never, url.pathname);
};

describe('pageRedirect', () => {
	beforeEach(() => setSecondFactorCookie.mockClear());

	test('the landing page is for visitors', () => {
		expect(redirectOf('/')).toBeNull();
		expect(redirectOf('/', { user: true })).toEqual({ status: 302, location: '/home' });
		expect(redirectOf('/', { user: true, method: 'POST' })).toBeNull();
	});

	test.each([
		['/app', '/'],
		['/app/foods/1', '/foods/1'],
		['/app//evil.example', '/evil.example'],
		['/app/%2Fevil.example', '/%2Fevil.example']
	])('%s moved to %s', (path, location) => {
		expect(redirectOf(path)).toEqual({ status: 301, location });
	});

	test('an address that only starts like /app is none of them', () => {
		expect(redirectOf('/apple')).toBeNull();
	});

	test('the ticket of an app goes into a cookie and out of the address', () => {
		expect(redirectOf('/login/verify?ticket=abc')).toEqual({
			status: 302,
			location: '/login/verify'
		});
		expect(setSecondFactorCookie).toHaveBeenCalledWith('the cookies', 'abc');
		expect(redirectOf('/login/verify')).toBeNull();
		expect(redirectOf('/login?ticket=abc')).toBeNull();
	});
});
