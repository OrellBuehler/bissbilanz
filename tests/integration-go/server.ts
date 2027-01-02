import { forward } from '../../backend/parity/existing/forward';

type Options = {
	body?: unknown;
	form?: FormData;
	query?: Record<string, string>;
	headers?: Record<string, string>;
};

/** Sends a request to the Go server, signed in on the web as the user. */
export const request = (
	userId: string | null,
	method: string,
	path: string,
	{ body, form, query, headers = {} }: Options = {}
): Promise<Response> => {
	const url = new URL(path, 'http://localhost');
	for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
	const json: Record<string, string> =
		body === undefined ? {} : { 'content-type': 'application/json' };
	return forward(path, method, {
		url,
		locals: { user: userId ? { id: userId } : null },
		request: new Request(url, {
			method,
			headers: { ...json, ...headers },
			body: form ?? (typeof body === 'string' || body === undefined ? body : JSON.stringify(body))
		})
	});
};
