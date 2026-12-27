// Preloaded into the TypeScript server under test: sends every outgoing request to
// the fake upstream and moves the clock. The server's own code stays as it is.
import https from 'node:https';
import http from 'node:http';

const upstream = process.env.PARITY_UPSTREAM;
const local = /^(127\.0\.0\.1|localhost|\[::1\])$/;

if (upstream) {
	const realFetch = globalThis.fetch;
	const redirected = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init);
		const url = new URL(request.url);
		if (local.test(url.hostname)) return realFetch(input, init);
		// A pinned request carries the address in the URL and the name in its Host header.
		const host = new Headers(init?.headers).get('host') ?? url.host;
		const headers = new Headers(request.headers);
		headers.delete('host');
		headers.set('x-parity-host', host);
		const body = request.body ? await request.arrayBuffer() : undefined;
		return realFetch(`${upstream}${url.pathname}${url.search}`, {
			method: request.method,
			headers,
			body,
			redirect: init?.redirect,
			signal: init?.signal ?? request.signal
		});
	}) as typeof fetch;
	globalThis.fetch = Object.assign(redirected, realFetch);

	const target = new URL(upstream);
	(https as { request: unknown }).request = (...args: unknown[]) => {
		const [first, second, third] = args;
		const fromUrl = typeof first === 'string' || first instanceof URL;
		const url = fromUrl ? new URL(first as string) : null;
		const options = { ...((fromUrl ? second : first) as http.RequestOptions) };
		const callback = (fromUrl ? third : second) as never;
		const host = url?.host ?? options.hostname ?? options.host ?? '';
		return http.request(
			{
				method: options.method,
				path: url ? url.pathname + url.search : options.path,
				headers: { ...options.headers, 'x-parity-host': host },
				hostname: target.hostname,
				port: target.port
			},
			callback
		);
	};
}

const now = process.env.PARITY_NOW;
if (now) {
	const RealDate = Date;
	const offset = RealDate.parse(now) - RealDate.now();
	const Shifted = class extends RealDate {
		constructor(...args: unknown[]) {
			if (args.length === 0) super(RealDate.now() + offset);
			else super(...(args as [number]));
		}
		static override now() {
			return RealDate.now() + offset;
		}
	};
	globalThis.Date = Shifted as DateConstructor;
}
