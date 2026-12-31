import { describe, test, expect, vi } from 'vitest';
import { POST } from '../../src/routes/token/+server';

const FIELDS = { grant_type: 'refresh_token', client_id: 'none', refresh_token: 'a b&c=é' };

const multipart = () => {
	const form = new FormData();
	for (const [name, value] of Object.entries(FIELDS)) form.set(name, value);
	return form;
};

const forward = async (body: BodyInit) => {
	const request = new Request('http://localhost:5173/token', {
		method: 'POST',
		headers: { accept: 'application/json', authorization: 'Bearer abc', 'x-client': 'test' },
		body
	});
	const contentType = request.headers.get('content-type');
	const answer = new Response('{}', { status: 401 });
	const fetch = vi.fn(async (_path: string, _init: RequestInit) => answer);
	const response = await POST({ request, fetch } as never);
	expect(response).toBe(answer);
	expect(fetch).toHaveBeenCalledOnce();
	const [path, init] = fetch.mock.calls[0];
	expect(path).toBe('/api/oauth/token');
	return { contentType, forwarded: new Request(new URL(path, request.url), init) };
};

describe('POST /token', () => {
	test.each([
		['an urlencoded', () => new URLSearchParams(FIELDS)],
		['a multipart', multipart]
	])('forwards %s form that can be read, with its headers', async (_name, body) => {
		const { contentType, forwarded } = await forward(body());

		expect(forwarded.method).toBe('POST');
		expect(forwarded.headers.get('content-type')).toBe(contentType);
		expect(forwarded.headers.get('accept')).toBe('application/json');
		expect(forwarded.headers.get('authorization')).toBe('Bearer abc');
		expect(forwarded.headers.get('x-client')).toBe('test');
		expect(Object.fromEntries(await forwarded.formData())).toEqual(FIELDS);
	});
});
