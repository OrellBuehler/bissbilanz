import http2, { type ClientHttp2Session, type OutgoingHttpHeaders } from 'node:http2';

export const connect = (authority: string, ...rest: never[]): ClientHttp2Session => {
	const upstream = process.env.PARITY_UPSTREAM_H2;
	if (!upstream) return http2.connect(authority, ...rest);
	const session = http2.connect(upstream);
	const request = session.request.bind(session);
	session.request = ((headers: OutgoingHttpHeaders, ...others: never[]) =>
		request({ ...headers, 'x-parity-host': new URL(authority).host }, ...others)) as never;
	return session;
};
export const constants = http2.constants;
export default { ...http2, connect };
