import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { sql } from 'drizzle-orm';
import type { getTestDB } from '../../../tests/integration-db/helpers';
import { BASE_ENV, WORK_DIR } from '../lib/config';

type Cookies = {
	get: (name: string) => string | undefined;
	set: (name: string, value: string, options?: object) => void;
	delete: (name: string, options?: object) => void;
};

type Event = {
	request: Request;
	url: URL;
	params?: Record<string, string>;
	locals?: { user?: { id: string } | null; tokenScopes?: string[] };
	cookies?: Cookies;
};

const COOKIES = ['session', 'signin_2fa', 'oidc_state', 'oidc_nonce', 'oidc_verifier'];

const servers = new Map<string, Promise<{ url: string; origin: string }>>();
const children = new Set<ChildProcess>();
process.on('exit', () => {
	for (const child of children) child.kill('SIGKILL');
});

const database = async () => {
	const { getDB } = await import('$lib/server/db');
	return getDB() as unknown as ReturnType<typeof getTestDB>;
};

/** What a test has put in place of the configuration, as the settings that lead to it. */
const settings = async () => {
	const { config } = await import('$lib/server/env');
	const { localAccounts, session, app } = config as {
		localAccounts?: { enabled?: boolean; signup?: boolean };
		session?: { secret?: string };
		app?: { url?: string };
	};
	return {
		SESSION_SECRET: session?.secret ?? BASE_ENV.SESSION_SECRET,
		LOCAL_ACCOUNTS_ENABLED: String(localAccounts?.enabled ?? false),
		LOCAL_SIGNUP_ENABLED: String(localAccounts?.signup ?? false),
		PUBLIC_APP_URL: app?.url ?? 'http://localhost:5173',
		UPLOAD_DIR: process.env.UPLOAD_DIR
	};
};

const start = async (name: string, env: Record<string, string | undefined>) => {
	const url = new URL(process.env.TEST_DATABASE_URL!);
	url.pathname = `/${name}`;
	const probe = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() });
	const { port } = probe;
	probe.stop(true);
	mkdirSync(join(WORK_DIR, 'existing'), { recursive: true });
	const logFile = join(WORK_DIR, 'existing', `${name}.log`);
	const log = openSync(logFile, 'w');
	const binary = join(WORK_DIR, 'bissbilanz-go');
	// Test runners end their workers without a word: the server has to go with them.
	const child = spawn('setpriv', ['--pdeathsig', 'KILL', binary], {
		env: {
			PATH: process.env.PATH,
			HOME: process.env.HOME,
			...BASE_ENV,
			PORT: String(port),
			DATABASE_URL: url.toString(),
			ADDRESS_HEADER: 'x-forwarded-for',
			GOOGLE_CLIENT_ID: 'id',
			GOOGLE_CLIENT_SECRET: 'secret',
			...env,
			ORIGIN: env.PUBLIC_APP_URL
		} as NodeJS.ProcessEnv,
		stdio: ['ignore', log, log]
	});
	children.add(child);
	const base = `http://127.0.0.1:${port}`;
	for (let i = 0; i < 200 && child.exitCode === null; i++) {
		const ready = await Bun.fetch(`${base}/api/health`).then(
			(response) => response.ok,
			() => false
		);
		if (ready) return { url: base, origin: env.PUBLIC_APP_URL! };
		await Bun.sleep(50);
	}
	throw new Error(`the Go server did not start\n${readFileSync(logFile, 'utf8').slice(-4000)}`);
};

const server = async () => {
	const db = await database();
	const [{ name }] = (await db.execute(sql`select current_database() as name`)) as unknown as {
		name: string;
	}[];
	const env = await settings();
	const key = JSON.stringify([name, env]);
	if (!servers.has(key)) servers.set(key, start(name, env));
	return servers.get(key)!;
};

const hash = (text: string) => createHash('sha256').update(text).digest('hex');

/** An address of its own for every request, so that no test meets another's rate limit. */
let requests = 0;
const address = () => `10.${(requests >> 16) & 255}.${(requests >> 8) & 255}.${requests++ & 255}`;

const addToken = async (user: string, token: string, scopes: string[]) => {
	const db = await database();
	await db.execute(sql`
		insert into oauth_clients (client_id, token_endpoint_auth_method)
		values ('bissbilanz-mobile', 'none') on conflict do nothing`);
	await db.execute(sql`
		insert into oauth_tokens (client_id, user_id, access_token_hash, expires_at, scopes, created_at)
		values ('bissbilanz-mobile', ${user}, ${hash(token)}, now() + interval '1 day',
			${`{${scopes.join(',')}}`}, now())`);
	return () => db.execute(sql`delete from oauth_tokens where access_token_hash = ${hash(token)}`);
};

/** Sends what a test hands to a route handler to the Go server, signed in as the test says. */
export const forward = async (file: string, method: string, event: Event) => {
	const { url, origin } = await server();
	const db = await database();
	const route = /\/src\/routes\/(.*)\/\+server\.ts$/.exec(file)![1];
	const path = route.replace(/\[(\w+)\]/g, (_, name) => encodeURIComponent(event.params![name]));
	const headers = new Headers(event.request?.headers);
	const cookies = COOKIES.flatMap((name) => {
		const value = event.cookies?.get(name);
		return value ? [`${name}=${value}`] : [];
	});
	const user = event.locals?.user?.id;
	const session = randomUUID();
	const token = `existing-${session}`;
	let signOut: (() => Promise<unknown>) | undefined;
	if (user && event.locals?.tokenScopes) {
		signOut = await addToken(user, token, event.locals.tokenScopes);
		headers.set('authorization', `Bearer ${token}`);
	} else if (user && !event.cookies?.get('session')) {
		await db.execute(sql`
			insert into sessions (id, user_id, token_hash, expires_at, created_at, confirmed_at)
			values (${session}, ${user}, ${hash(token)}, now() + interval '1 day', now(), now())`);
		signOut = () => db.execute(sql`delete from sessions where id = ${session}`);
		cookies.push(`session=${token}`);
	}
	if (cookies.length > 0) headers.set('cookie', cookies.join('; '));
	headers.set('origin', origin);
	headers.set('x-forwarded-for', address());
	const body = event.request?.body ? await event.request.arrayBuffer() : undefined;
	try {
		const response = await Bun.fetch(`${url}/${path}${event.url?.search ?? ''}`, {
			method,
			headers,
			body,
			redirect: 'manual'
		});
		const bytes = await response.arrayBuffer();
		for (const line of response.headers.getSetCookie()) {
			const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
			if (/max-age=0/i.test(line)) event.cookies?.delete(name);
			else event.cookies?.set(name, decodeURIComponent(value));
		}
		const text = new TextDecoder().decode(bytes);
		// What a handler throws with error() or redirect() only becomes an answer behind it.
		const location = response.headers.get('location');
		if (location) throw { status: response.status, location };
		if (response.status >= 400 && !text.startsWith('{"error"')) {
			throw Object.assign(new Error(text), { status: response.status });
		}
		const plain = new Headers(response.headers);
		plain.delete('content-encoding');
		plain.delete('content-length');
		const empty = [204, 205, 304].includes(response.status);
		return new Response(empty ? null : bytes, { status: response.status, headers: plain });
	} finally {
		await signOut?.();
	}
};

/** An MCP server that asks the Go server, over the transport a test connects. */
export const createMcpServer = (user: string) => {
	let transport: Transport | undefined;
	let signOut: (() => Promise<unknown>) | undefined;
	const token = `existing-${randomUUID()}`;
	return {
		async connect(to: Transport) {
			transport = to;
			const { url } = await server();
			signOut = await addToken(user, token, ['mcp:access']);
			const session: Record<string, string> = {};
			to.onmessage = async (message) => {
				const response = await Bun.fetch(`${url}/api/mcp`, {
					method: 'POST',
					headers: {
						authorization: `Bearer ${token}`,
						'content-type': 'application/json',
						accept: 'application/json, text/event-stream',
						'x-forwarded-for': address(),
						...session
					},
					body: JSON.stringify(message)
				});
				const id = response.headers.get('mcp-session-id');
				if (id) session['mcp-session-id'] = id;
				const text = await response.text();
				if (!('id' in message)) return;
				const data = /^data: (.*)$/m.exec(text)?.[1] ?? text;
				await to.send(JSON.parse(data));
			};
			await to.start();
		},
		async close() {
			await transport?.close();
			await signOut?.();
		}
	};
};
