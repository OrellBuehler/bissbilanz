import http2 from 'node:http2';
import type { Side } from './config';

export type UpstreamCall = {
	side: Side;
	host: string;
	method: string;
	path: string;
	headers: Record<string, string>;
	body: string;
};
export type UpstreamReply = {
	status?: number;
	headers?: Record<string, string>;
	json?: unknown;
	body?: string | Uint8Array;
	/** Wait this long before answering. */
	delayMs?: number;
	/** Close the connection without an answer. */
	drop?: boolean;
	/** Break the connection after the body; without one, before the headers are complete. */
	cut?: boolean;
};
export type UpstreamHandler = (call: UpstreamCall) => UpstreamReply | Promise<UpstreamReply>;

/** Headers that belong to the HTTP library, not to the backend. */
const LIBRARY_HEADERS = new Set([
	'x-parity-host',
	'host',
	'connection',
	'content-length',
	'transfer-encoding',
	'accept-encoding',
	':method',
	':path',
	':scheme',
	':authority'
]);

/** What the official SDK says about itself; the Go client speaks to these hosts without one. */
const SDK_HOSTS = new Set(['api.anthropic.com', 'openrouter.ai']);
const isSdkHeader = (name: string) => name === 'user-agent' || name.startsWith('x-stainless-');

const headersOf = (host: string, path: string, entries: [string, string][]) => {
	const sdk = SDK_HOSTS.has(host) && path.endsWith('/v1/messages');
	return Object.fromEntries(
		entries.filter(([name]) => !LIBRARY_HEADERS.has(name) && !(sdk && isSdkHeader(name)))
	);
};

const brokenOff = (body: string | Uint8Array = '') =>
	new ReadableStream<Uint8Array>({
		async start(controller) {
			if (body.length > 0) controller.enqueue(new Uint8Array(Buffer.from(body as string)));
			await Bun.sleep(20);
			controller.error(new Error('cut'));
		}
	});

/**
 * Stands in for every service the backend calls. Each side has its own port, so a
 * call is known to come from the TypeScript or the Go server; the host it was meant
 * for travels in x-parity-host. An unknown host answers 503.
 */
export class Upstream {
	private readonly handlers: { host: string | RegExp; handler: UpstreamHandler }[] = [];
	private readonly closers: (() => void)[] = [];
	readonly calls: UpstreamCall[] = [];
	readonly url: Record<Side, string>;
	readonly h2: Record<Side, string>;

	private constructor(url: Record<Side, string>, h2: Record<Side, string>) {
		this.url = url;
		this.h2 = h2;
	}

	static async start() {
		const url = {} as Record<Side, string>;
		const h2 = {} as Record<Side, string>;
		const upstream = new Upstream(url, h2);
		for (const side of ['ts', 'go'] as const) {
			const server = Bun.serve({
				port: 0,
				hostname: '127.0.0.1',
				development: false,
				idleTimeout: 60,
				fetch: async (request) => {
					const target = new URL(request.url);
					const host = request.headers.get('x-parity-host') ?? target.host;
					const reply = await upstream.answer({
						side,
						host,
						method: request.method,
						path: target.pathname + target.search,
						headers: headersOf(host, target.pathname, [...request.headers]),
						body: Buffer.from(await request.arrayBuffer()).toString('latin1')
					});
					if (reply.drop) return new Response(null, { status: 599 });
					return new Response(
						(reply.cut ? brokenOff(reply.body) : (reply.body ?? '')) as BodyInit,
						{
							status: reply.status ?? 200,
							headers: reply.headers
						}
					);
				}
			});
			url[side] = `http://127.0.0.1:${server.port}`;
			upstream.closers.push(() => void server.stop(true));

			const h2server = http2.createServer();
			h2server.on('stream', (stream, headers) => {
				const chunks: Buffer[] = [];
				stream.on('data', (chunk: Buffer) => chunks.push(chunk));
				stream.on('end', async () => {
					const host = String(headers['x-parity-host'] ?? '');
					const reply = await upstream.answer({
						side,
						host,
						method: String(headers[':method']),
						path: String(headers[':path']),
						headers: headersOf(
							host,
							String(headers[':path']),
							Object.entries(headers).map(([name, value]) => [name, String(value)])
						),
						body: Buffer.concat(chunks).toString('latin1')
					});
					stream.respond({ ':status': reply.status ?? 200, ...reply.headers });
					stream.end(reply.body ?? '');
				});
			});
			await new Promise<void>((done) => h2server.listen(0, '127.0.0.1', done));
			h2[side] = `http://127.0.0.1:${(h2server.address() as { port: number }).port}`;
			upstream.closers.push(() => void h2server.close());
		}
		return upstream;
	}

	/** Later handlers win, so a scenario can override the defaults. Returns how to undo it. */
	on(host: string | RegExp, handler: UpstreamHandler) {
		const entry = { host, handler };
		this.handlers.unshift(entry);
		return () => void this.handlers.splice(this.handlers.indexOf(entry), 1);
	}

	private async answer(call: UpstreamCall): Promise<UpstreamReply> {
		this.calls.push(call);
		const found = this.handlers.find(({ host }) =>
			typeof host === 'string' ? host === call.host : host.test(call.host)
		);
		if (!found) return { status: 503, body: `no fake for ${call.host}` };
		const reply = await found.handler(call);
		if (reply.delayMs) await Bun.sleep(reply.delayMs);
		if (reply.json === undefined) return reply;
		return {
			...reply,
			body: JSON.stringify(reply.json),
			headers: { 'content-type': 'application/json', ...reply.headers }
		};
	}

	close() {
		for (const close of this.closers) close();
	}
}
