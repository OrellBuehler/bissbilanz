import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SIDES, type Side } from './config';
import type { DatabasePair } from './database';
import { withoutWorkoutSettings } from './go-only';
import { newSalt, sha256 } from './ids';
import { Known, Normalizer, describeDiff, loosely, parse, unordered } from './normalize';
import type { Coverage } from './coverage';
import type { Profile, Server } from './servers';
import type { Upstream, UpstreamCall, UpstreamHandler } from './upstream';

export type Env = {
	db: DatabasePair;
	servers: Record<Side, Server>;
	upstream: Upstream;
	coverage: Coverage;
	profile: Profile;
	/** How far the servers' clocks are ahead of the real one, in milliseconds. */
	shift: number;
	known: Known;
	/** Calls to outside services made while no serial scenario was running. */
	stray: UpstreamCall[];
};

type World = Awaited<ReturnType<DatabasePair['copyWorld']>>;

export type User = {
	id: string;
	/** Named ids of the seeded world (food, recipe, entries …), when it was copied. */
	ids: World;
	/** Bearer token with the app's scopes, and a web session cookie value. */
	token: string;
	session: string;
};

export type RequestOptions = {
	/** JSON body. Undefined keys are dropped, `{{refs}}` are filled in per side. */
	body?: unknown;
	/** Body sent as is (text, bytes or FormData); takes precedence over `body`. */
	raw?: BodyInit | ((side: Side) => BodyInit);
	query?: Record<string, string | number | boolean | undefined>;
	headers?: Record<string, string>;
	/** 'bearer' (default) as the apps, 'session' as the web, 'none' signed out. */
	as?: 'bearer' | 'session' | 'none';
	/** Keys whose string values are random (tokens, cursors): only their length is compared. */
	mask?: string[];
	/** Replacements applied to both answers before they are compared. */
	replace?: [RegExp, string][];
	/** How to compare the body; JSON and text are compared byte by byte. */
	compare?: (ts: Answer, go: Answer) => string[] | Promise<string[]>;
	/** What makes the case worth having; shown with a difference. */
	note?: string;
	redirect?: 'manual' | 'follow';
	/**
	 * The status the TypeScript server is expected to answer with. Left out, any answer
	 * from 400 up counts as a mistake in the scenario (see Definition.refusals).
	 */
	status?: number;
};

export type Answer = {
	status: number;
	headers: Headers;
	text: string;
	bytes: Uint8Array;
	json: any;
};

export type Step = {
	status: number;
	json: any;
	ts: Answer;
	go: Answer;
	/** A placeholder for a value of this answer, filled in with each side's own. */
	ref: (path: string) => string;
};

export type Definition = {
	name: string;
	file: string;
	run: (t: Scenario) => Promise<void>;
	/** Needs the servers for itself: shared state such as admin settings or global limits. */
	serial?: boolean;
	profile?: Profile;
	/** The scenario is about refused requests: answers from 400 to 499 need no `status`. */
	refusals?: boolean;
	/** The requests are random: any status is fine as long as both servers give it. */
	anything?: boolean;
	/** Answers list rows the original asks for without an order. */
	anyOrder?: boolean;
};

const definitions: Definition[] = [];
let currentFile = '';

export const scenario = (
	name: string,
	run: (t: Scenario) => Promise<void>,
	options: Pick<Definition, 'serial' | 'profile' | 'refusals' | 'anyOrder'> = {}
) => {
	definitions.push({ name, file: currentFile, run, ...options });
};

export const loadScenarios = async () => {
	const dir = join(import.meta.dirname, '../scenarios');
	for (const file of readdirSync(dir)
		.filter((f) => f.endsWith('.ts'))
		.sort()) {
		currentFile = file.replace(/\.ts$/, '');
		await import(join(dir, file));
	}
	return definitions;
};

const isPage = (answer: Answer) =>
	answer.headers.get('content-type')?.startsWith('text/html') ?? false;

/**
 * What a page says. What belongs to its scripts is left out: the TypeScript server renders a page
 * for the request, the Go server sends the files of the build.
 */
const shown = (html: string) =>
	new HTMLRewriter()
		.on(
			'script, style, link[rel="modulepreload"], link[rel="stylesheet"], link[rel="preload"], link[rel="manifest"], meta[name="robots"], meta[name^="sentry-"]',
			{ element: (element) => void element.remove() }
		)
		.onDocument({ comments: (comment) => void comment.remove() })
		.transform(html)
		.replace(/\s+/g, ' ');

/** A policy without what allows the page's own scripts. */
const policy = (value: string) =>
	value
		.replace(/ '(nonce|sha256)-[^']+'/g, '')
		.split(';')
		.map((directive) => directive.trim())
		.sort()
		.join('; ');

/** Headers only one of the servers sends with a page. */
const PAGE_HEADERS = new Set([
	'etag',
	'link',
	'x-sveltekit-page',
	// The page the browser fills says so itself only once it is filled.
	'x-robots-tag',
	'cache-control',
	'vary',
	'content-encoding',
	'content-length'
]);

/** Set by the HTTP server, not by the backend. */
const IGNORED_HEADERS = new Set(['date', 'connection', 'keep-alive', 'transfer-encoding']);

const at = (value: unknown, path: string) =>
	path
		.split('.')
		.reduce<any>((v, key) => (v === undefined || v === null ? undefined : v[key]), value);

export class Scenario {
	readonly diffs: string[] = [];
	/** The first difference is only the order of rows or a moment, which may lead to others. */
	startsLoosely = false;
	readonly salt = newSalt();
	readonly ip = `10.${[0, 2, 4].map((i) => parseInt(this.salt.slice(i, i + 2), 16)).join('.')}`;
	readonly users: string[] = [];
	private readonly refs: Record<Side, string>[] = [];
	private readonly normalizer: Normalizer;
	private readonly undo: (() => void)[] = [];
	/** When the scenario began and when each of its requests was sent. */
	private readonly moments = [Date.now()];
	private readonly since: number;
	private calls?: UpstreamCall[];
	private steps = 0;

	constructor(
		private readonly env: Env,
		readonly definition: Definition
	) {
		this.since = env.upstream.calls.length;
		this.normalizer = new Normalizer(this.moments, env.shift, env.known);
	}

	get db() {
		return this.env.db;
	}

	url(side: Side) {
		return this.env.servers[side].url;
	}

	/** The time on the servers' clock. */
	now() {
		return Date.now() + this.env.shift;
	}

	get uploads(): Record<Side, string> {
		return { ts: this.env.servers.ts.uploads, go: this.env.servers.go.uploads };
	}

	/** A new user with the seeded world, or with nothing at all. */
	async user(options: { empty?: boolean; admin?: boolean; scopes?: string[] } = {}): Promise<User> {
		const n = this.users.length;
		const salt = `${this.salt}-${n}`;
		let id: string;
		let ids = {} as World;
		if (options.empty) {
			const h = sha256(salt);
			id = `0000000b-${h.slice(0, 4)}-4${h.slice(4, 7)}-8${h.slice(7, 10)}-${h.slice(10, 22)}`;
			await this.db.both(
				`INSERT INTO users (id, infomaniak_sub, created_at, updated_at) VALUES ($1, $2, '2026-02-01T08:00:00Z', '2026-02-01T08:00:00Z')`,
				[id, `parity-empty-${salt}`]
			);
		} else {
			ids = await this.db.copyWorld(salt, this.env.known);
			id = ids.user;
		}
		this.users.push(id);
		this.env.known.add(JSON.stringify([id, ids]));
		if (options.admin) await this.db.both(`UPDATE users SET is_admin = true WHERE id = $1`, [id]);
		const token = `parity-token-${salt}`;
		const session = `parity-session-${salt}`;
		await this.addToken(id, token, options.scopes ?? ['mcp:access', 'account:manage']);
		await this.db.both(
			`INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, confirmed_at)
			 VALUES ($1, $2, $3, $4, $5, $5)`,
			// The same instant on both sides: the admin list shows it as other scenarios' last activity.
			[
				this.id(`session-${n}`),
				id,
				sha256(session),
				this.ahead(7 * 24 * 60),
				new Date().toISOString()
			]
		);
		return { id, ids, token, session };
	}

	async addToken(userId: string, token: string, scopes: string[], clientId = 'bissbilanz-mobile') {
		await this.db.both(
			`INSERT INTO oauth_tokens (id, client_id, user_id, access_token_hash, expires_at, scopes, created_at, family_id)
			 VALUES ($1, $2, $3, $4, $5, $6, now(), $7)`,
			[
				this.id(`token-${token}`),
				clientId,
				userId,
				sha256(token),
				this.ahead(60),
				scopes,
				this.id(`family-${token}`)
			]
		);
	}

	/** An expiry on the servers' clock. */
	private ahead(minutes: number) {
		const now = Date.now() + this.env.shift;
		return new Date(Math.max(now, Date.now()) + minutes * 60_000).toISOString();
	}

	/** A fixed id of this scenario, the same on both sides. */
	id(name: string) {
		const h = sha256(`${this.salt}:${name}`);
		const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
		this.env.known.add(id);
		return id;
	}

	/** Runs the same SQL on both databases; ids it mentions count as known. */
	async sql(text: string, params: unknown[] = []) {
		this.env.known.add(JSON.stringify([text, params]));
		return this.db.both(text, params);
	}

	/** Fakes an outside service for this scenario; mark the scenario `serial`. */
	mock(host: string | RegExp, handler: UpstreamHandler) {
		this.undo.push(this.env.upstream.on(host, handler));
	}

	private fill(side: Side, text: string) {
		return text.replace(/\{\{ref:(\d+)\}\}/g, (_, n) => this.refs[Number(n)][side]);
	}

	private async send(
		side: Side,
		user: User | null,
		method: string,
		path: string,
		o: RequestOptions
	) {
		const url = new URL(this.env.servers[side].url + this.fill(side, path));
		for (const [key, value] of Object.entries(o.query ?? {})) {
			if (value !== undefined) url.searchParams.set(key, this.fill(side, String(value)));
		}
		const headers = new Headers({ 'x-forwarded-for': this.ip });
		const as = user ? (o.as ?? 'bearer') : 'none';
		if (as === 'bearer') headers.set('authorization', `Bearer ${user!.token}`);
		if (as === 'session') {
			headers.set('cookie', `session=${user!.session}`);
			headers.set('sec-fetch-site', 'same-origin');
		}
		let body: BodyInit | undefined;
		if (o.raw !== undefined) {
			body = typeof o.raw === 'function' ? o.raw(side) : o.raw;
			if (typeof body === 'string') body = this.fill(side, body);
		} else if (o.body !== undefined) {
			body = this.fill(side, JSON.stringify(o.body));
			headers.set('content-type', 'application/json');
		}
		for (const [key, value] of Object.entries(o.headers ?? {})) {
			headers.set(key, this.fill(side, value));
		}
		const response = await fetch(url, { method, headers, body, redirect: o.redirect ?? 'manual' });
		const bytes = new Uint8Array(await response.arrayBuffer());
		const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
		return {
			status: response.status,
			headers: response.headers,
			text,
			bytes,
			json: parse(text)
		} as Answer;
	}

	private clean(side: Side, text: string, o: RequestOptions) {
		let out = side === 'go' ? withoutWorkoutSettings(text) : text;
		for (const key of o.mask ?? []) {
			out = out.replace(
				new RegExp(`("${key}":")((?:[^"\\\\]|\\\\.)*)"`, 'g'),
				(_, start, value) => `${start}<masked:${value.length}>"`
			);
		}
		for (const [pattern, replacement] of o.replace ?? []) out = out.replace(pattern, replacement);
		return this.normalizer.text(side, out);
	}

	private headerLines(side: Side, answer: Answer, o: RequestOptions, sameBody: boolean) {
		const lines: string[] = [];
		answer.headers.forEach((value, name) => {
			if (IGNORED_HEADERS.has(name)) return;
			// A masked or labelled body may differ in length; an equal one may not.
			if (name === 'content-length' && (!sameBody || value === '0')) return;
			if (isPage(answer)) {
				if (PAGE_HEADERS.has(name)) return;
				if (name === 'content-security-policy') value = policy(value);
				if (name === 'content-type') value = 'text/html';
			}
			lines.push(`${name}: ${this.clean(side, value, o)}`);
		});
		return lines.sort();
	}

	/** Sends the request to both servers and records every difference in their answers. */
	async req(
		user: User | null,
		method: string,
		path: string,
		options: RequestOptions = {}
	): Promise<Step> {
		this.steps++;
		this.env.known.add(JSON.stringify([path, options.body, options.query, options.headers]));
		// What came before is then older by the clock's millisecond, too.
		await Bun.sleep(1);
		this.moments.push(Date.now());
		const [ts, go] = await Promise.all(
			SIDES.map((side) => this.send(side, user, method, path, options))
		);
		const label = `#${this.steps} ${method} ${path}${options.note ? ` (${options.note})` : ''}`;
		const report = (what: string) => this.diffs.push(`${label}\n    ${what}`);
		if (options.status === undefined) {
			const limit = this.definition.anything ? 600 : this.definition.refusals ? 500 : 400;
			const fine = ts.status < limit;
			if (!fine)
				report(`unexpected ${ts.status} from the TypeScript server: ${ts.text.slice(0, 300)}`);
		} else if (ts.status !== options.status) {
			report(
				`expected ${options.status}, but the TypeScript server answers ${ts.status}: ${ts.text.slice(0, 300)}`
			);
		}
		this.env.coverage.hit(method, path.replace(/\{\{ref:\d+\}\}/g, 'x'), ts.status);
		if (ts.status !== go.status) {
			report(
				`status: ts=${ts.status} go=${go.status}\n    ts body: ${ts.text.slice(0, 300)}\n    go body: ${go.text.slice(0, 300)}`
			);
		} else if (options.compare) {
			for (const line of await options.compare(ts, go)) report(line);
		} else if (!isText(ts.bytes) || !isText(go.bytes)) {
			if (Buffer.compare(ts.bytes, go.bytes) !== 0) {
				report(`bytes differ: ts has ${ts.bytes.length}, go ${go.bytes.length}`);
			}
		} else {
			const [a, b] = (['ts', 'go'] as const).map((side) => {
				const answer = side === 'ts' ? ts : go;
				return this.clean(side, isPage(answer) ? shown(answer.text) : answer.text, options);
			});
			if (a === b) {
				// The same.
			} else if (this.definition.anything && unordered(a) === unordered(b)) {
				this.env.coverage.reordered(method, path);
			} else if (this.definition.anyOrder && loosely(a) === loosely(b)) {
				this.env.coverage.reordered(method, path);
			} else {
				if (this.diffs.length === 0) this.startsLoosely = loosely(a) === loosely(b);
				for (const line of describeDiff(a, b)) report(line);
			}
		}
		if (ts.status === go.status) {
			const sameBody = !options.compare && ts.bytes.length === go.bytes.length;
			const waits = [ts, go].map(({ headers }) => Number(headers.get('retry-after')));
			// The next second may begin between the two answers.
			const sameWait = Math.abs(waits[0] - waits[1]) <= 1 && waits.every((wait) => wait > 0);
			const told = (line: string) => !(sameWait && line.startsWith('retry-after: '));
			const left = this.headerLines('ts', ts, options, sameBody).filter(told);
			const right = this.headerLines('go', go, options, sameBody).filter(told);
			for (const line of left) if (!right.includes(line)) report(`header only in ts: ${line}`);
			for (const line of right) if (!left.includes(line)) report(`header only in go: ${line}`);
		}
		return {
			status: ts.status,
			json: ts.json,
			ts,
			go,
			ref: (path) => {
				const values = { ts: String(at(ts.json, path)), go: String(at(go.json, path)) };
				return `{{ref:${this.refs.push(values) - 1}}}`;
			}
		};
	}

	/** Records a difference between two values the scenario worked out itself. */
	same(what: string, ts: unknown, go: unknown) {
		const [a, b] = [
			this.normalizer.text('ts', JSON.stringify(ts) ?? 'undefined'),
			this.normalizer.text('go', JSON.stringify(go) ?? 'undefined')
		];
		if (a === b) return;
		if (this.diffs.length === 0) this.startsLoosely = loosely(a) === loosely(b);
		for (const line of describeDiff(a, b)) this.diffs.push(`${what}\n    ${line}`);
	}

	/** A value per side, to be used in later requests like Step.ref. */
	refOf(values: Record<Side, string>) {
		return `{{ref:${this.refs.push(values) - 1}}}`;
	}

	/**
	 * Compares the calls both servers made to outside services since the last comparison,
	 * for a scenario that is `serial`. Every serial scenario ends with one anyway; call it to
	 * insist on the order, to leave calls out, or to look at them.
	 */
	upstreamCalls(
		filter: (call: UpstreamCall) => boolean = () => true,
		options: { unordered?: boolean } = {}
	) {
		if (!this.definition.serial) throw new Error('mark the scenario serial to see its calls');
		const calls = (this.calls ??= this.env.upstream.calls.slice(this.since)).filter(filter);
		const of = (side: Side) => {
			const lines = calls
				.filter((call) => call.side === side)
				.map(({ side: _, ...call }) =>
					JSON.stringify({ ...call, headers: Object.entries(call.headers).sort() })
				);
			return options.unordered ? lines.sort() : lines;
		};
		const [ts, go] = [of('ts'), of('go')];
		if (ts.length !== go.length) this.diffs.push(`upstream calls: ts=${ts.length} go=${go.length}`);
		for (let i = 0; i < Math.min(ts.length, go.length); i++) {
			this.same(`upstream call ${i + 1}`, JSON.parse(ts[i]), JSON.parse(go[i]));
		}
		return calls.filter((call) => call.side === 'ts');
	}

	/** Waits until the condition holds on both databases, for work done in the background. */
	async until(what: string, text: string, params: unknown[] = [], timeoutMs = 10_000) {
		const deadline = Date.now() + timeoutMs;
		for (;;) {
			const { ts, go } = await this.db.both(text, params);
			if (ts.length > 0 && go.length > 0) return;
			if (Date.now() > deadline) {
				this.diffs.push(`${what}: still waiting (ts=${ts.length > 0} go=${go.length > 0})`);
				return;
			}
			await Bun.sleep(50);
		}
	}

	/** Compares every row the scenario's users own, and the global tables asked for. */
	async compareRows(globals: string[] = []) {
		const [ts, go] = await Promise.all(
			SIDES.map(async (side) => {
				const rows = await this.db.rowsOf(side, this.users);
				if (globals.length > 0) rows.push(...(await this.db.globalRows(side, globals)));
				return this.normalizer.rows(side, rows);
			})
		);
		const right = new Set(go);
		const left = new Set(ts);
		const onlyTs = ts.filter((row) => !right.has(row));
		const onlyGo = go.filter((row) => !left.has(row));
		if (this.diffs.length === 0) {
			const loose = (rows: string[]) => rows.map((row) => loosely(rowJson(row))).sort();
			this.startsLoosely = JSON.stringify(loose(onlyTs)) === JSON.stringify(loose(onlyGo));
		}
		for (let i = 0; i < Math.max(onlyTs.length, onlyGo.length) && i < 10; i++) {
			const [a, b] = [onlyTs[i], onlyGo[i]];
			const table = (row: string) => row.slice(0, row.indexOf(' '));
			if (a && b && table(a) === table(b)) {
				this.diffs.push(
					`row in ${table(a)}\n    ${describeDiff(rowJson(a), rowJson(b)).join('\n    ')}`
				);
			} else {
				if (a) this.diffs.push(`row only in ts: ${a.slice(0, 400)}`);
				if (b) this.diffs.push(`row only in go: ${b.slice(0, 400)}`);
			}
		}
		if (ts.length !== go.length) this.diffs.push(`row count: ts=${ts.length} go=${go.length}`);
	}

	async execute() {
		try {
			await this.definition.run(this);
			await this.compareRows();
			if (this.definition.serial && !this.calls) this.upstreamCalls(undefined, { unordered: true });
		} catch (error) {
			this.diffs.push(`scenario stopped: ${error instanceof Error ? error.stack : String(error)}`);
		} finally {
			for (const undo of this.undo) undo();
			await this.leaveNothingToSweep();
		}
		return this.diffs;
	}

	/** The sweep comes on each side at its own time: what waits for it would run in a later scenario. */
	private async leaveNothingToSweep() {
		await this.db.both(
			`UPDATE user_preferences SET ai_task_processor = 'assistant'
			 WHERE ai_task_processor = 'claude' AND user_id = ANY($1)`,
			[this.users]
		);
		await this.db.both(
			`UPDATE claude_task_corrections SET next_attempt_at = next_attempt_at + interval '1 year'
			 WHERE state = 'retry_wait' AND user_id = ANY($1)`,
			[this.users]
		);
	}
}

const rowJson = (row: string) => row.slice(row.indexOf(' ') + 1);

const isText = (bytes: Uint8Array) => {
	try {
		new TextDecoder('utf-8', { fatal: true }).decode(bytes);
		return true;
	} catch (err) {
		if (err instanceof TypeError) return false;
		throw err;
	}
};

export const fixture = (path: string) =>
	readFileSync(join(import.meta.dirname, '../../../tests/fixtures', path));
