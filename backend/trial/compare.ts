/**
 * Compares the two backends on two copies of a real database. Started by trial.sh, inside the
 * network the copies are in.
 *
 *   compare.ts copies   the rows after both servers started, every read, a sample of writes
 *   compare.ts back     the TypeScript server on the database the Go server wrote to
 *
 * What it prints names routes, fields and kinds of values, never a value, a name or an id, so it can
 * be shown to others. With SHOW=1 it prints the values too.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { readArchive } from '../parity/lib/archive';
import { SIDES, type Side } from '../parity/lib/config';
import { Known, Normalizer, describeDiff, loosely, parse, type Row } from '../parity/lib/normalize';

const phase = process.argv[2] === 'back' ? 'back' : 'copies';
const show = process.env.SHOW === '1';
const maxUsers = Number(process.env.USERS || 25);
const maxWrites = 90;

class Stop extends Error {}

const need = (name: string) => {
	const value = process.env[name];
	if (!value) throw new Error(`${name} is missing`);
	return value;
};
const urls: Record<Side, string> = { ts: need('TS_URL'), go: need('GO_URL') };
const connect = (name: string) => postgres(need(name), { max: 4, onnotice: () => {} });
const databases = { ts: connect('TS_DATABASE_URL'), go: connect('GO_DATABASE_URL') };
const host = new URL(process.env.PUBLIC_APP_URL || 'http://localhost:3000').host;

const started = Date.now();
const known = new Known();
const normalizer = new Normalizer([started], 0, known);
const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

type User = { id: string; name: string; admin: boolean; token: string; session: string };
type Call = {
	/** The route with its parameters by name: what a difference is reported under. */
	route: string;
	method?: string;
	path: string;
	body?: unknown;
	raw?: (side: Side) => BodyInit;
	headers?: (side: Side) => Record<string, string>;
	as?: 'token' | 'session';
	/** Compares the bodies instead of the general way. */
	compare?: (ts: Uint8Array, go: Uint8Array) => string[];
};
type Answer = { status: number; headers: Headers; bytes: Uint8Array; ms: number };

const tally = new Map<
	string,
	{ same: number; order: number; different: number; notes: string[] }
>();
const statuses = new Map<number, number>();
const refused = new Map<string, number>();
const times: Record<Side, number[]> = { ts: [], go: [] };
let differences = 0;

const count = (route: string, outcome: 'same' | 'order' | 'different', notes: string[] = []) => {
	const entry = tally.get(route) ?? { same: 0, order: 0, different: 0, notes: [] };
	entry[outcome]++;
	if (outcome === 'different') {
		differences++;
		for (const note of notes) {
			if (entry.notes.length < 6 && !entry.notes.includes(note)) entry.notes.push(note);
		}
	}
	tally.set(route, entry);
};

const kind = (value: unknown) => {
	if (value === undefined) return 'absent';
	if (value === null) return 'null';
	if (Array.isArray(value)) return `a list of ${value.length}`;
	if (typeof value === 'string') return `a text of ${value.length}`;
	return typeof value;
};

/** Names of the API and of columns, the only keys that are safe to print. */
const fields = new Set<string>(
	['openapi.json', 'mcp-tools.json'].flatMap((file) =>
		[
			...readFileSync(join(import.meta.dirname, '../../docs', file), 'utf8').matchAll(
				/"([A-Za-z_]\w*)"\s*:/g
			)
		].map((match) => match[1])
	)
);

/** Where two bodies differ and how, without what they say. */
const outline = (ts: string, go: string): string[] => {
	const out: string[] = [];
	const walk = (a: unknown, b: unknown, path: string) => {
		if (out.length >= 6 || JSON.stringify(a) === JSON.stringify(b)) return;
		if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
			for (let i = 0; i < a.length; i++) walk(a[i], b[i], `${path}[]`);
		} else if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) {
			const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>];
			const before = out.length;
			for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
				// Keys of an object may be days or names of meals.
				const plain = fields.has(key) ? key : '<key>';
				walk(left[key], right[key], path ? `${path}.${plain}` : plain);
			}
			if (out.length === before) out.push(`${path || 'body'}: another order of the keys`);
		} else if (typeof a === 'number' && typeof b === 'number') {
			const off = Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b));
			out.push(`${path}: two numbers, ${off.toExponential(1)} apart`);
		} else if (typeof a === 'string' && typeof b === 'string') {
			const [left, right] = [parse(a), parse(b)];
			if (left && right && typeof left === 'object') return walk(left, right, `${path}(json)`);
			let i = 0;
			while (i < a.length && a[i] === b[i]) i++;
			out.push(`${path}: ts ${kind(a)}, go ${kind(b)}, the same up to character ${i}`);
		} else out.push(`${path || 'body'}: ts ${kind(a)}, go ${kind(b)}`);
	};
	const [a, b] = [parse(ts), parse(go)];
	if (a !== undefined && b !== undefined) walk(a, b, '');
	else walk(ts, go, 'text');
	return out;
};

const describe = (ts: string, go: string) => (show ? describeDiff(ts, go) : outline(ts, go));

/** What trial.sh writes down about a server: `<second> <MB>` in a file each, and who was killed. */
const watched = (file: string) =>
	existsSync(`/watch/${file}`)
		? readFileSync(`/watch/${file}`, 'utf8')
				.trim()
				.split('\n')
				.map((line) => line.split(' '))
		: [];
const containers = {
	ts: new URL(urls.ts).hostname,
	go: new URL(urls.go).hostname
};
const memorySince = (from: number) => {
	const since = Math.floor(from / 1000);
	const most = SIDES.flatMap((side) => {
		const used = watched(containers[side]).filter(([at]) => Number(at) >= since);
		return used.length > 0 ? [`${side} ${Math.max(...used.map(([, mb]) => Number(mb)))} MB`] : [];
	});
	const ends = SIDES.flatMap((side) => {
		const events = watched('events').filter(
			([at, name]) => Number(at) >= since && name === containers[side]
		);
		if (events.length === 0) return [];
		const full = events.some(([, , action, code]) => action === 'oom' || code === '137');
		const mark = side === 'go' ? '✗' : ' ';
		return [
			`\n  ${mark} ${side} ${full ? 'ran out of memory' : 'ended'} here and was started again`
		];
	});
	return (most.length > 0 ? `, memory up to ${most.join(' and ')}` : '') + ends.join('');
};

const restarts: Record<Side, number> = { ts: 0, go: 0 };
const broken = new Map<string, number>();
/** Waits for a server that Docker starts again; what stopped it from answering, if it does not. */
const waitFor = async (side: Side) => {
	let reason = '';
	for (let i = 0; i < 90; i++) {
		await Bun.sleep(1000);
		try {
			const { ok, status } = await fetch(`${urls[side]}/api/health`);
			if (ok) return '';
			reason = `status ${status}`;
		} catch (error) {
			reason = (error as { code?: string }).code ?? 'no connection';
		}
	}
	return reason;
};

const send = async (side: Side, user: User | null, call: Call): Promise<Answer> => {
	for (let attempt = 1; ; attempt++) {
		try {
			return await request(side, user, call);
		} catch (error) {
			const { code, name } = error as Error & { code?: string };
			const what = `${side} ${code ?? name}`;
			broken.set(what, (broken.get(what) ?? 0) + 1);
			restarts[side]++;
			const reason = await waitFor(side);
			if (reason) throw new Stop(`${side} does not answer any more (${reason})`);
			const reads = (call.method ?? 'GET') === 'GET' || call.path === '/api/mcp';
			// Whether a change was made before the connection broke, nobody knows. The server Go is
			// compared with gets it again all the same: the rows show it if it was made twice.
			if ((side === 'go' && !reads) || attempt === 3) {
				return { status: 0, headers: new Headers(), bytes: new Uint8Array(), ms: 0 };
			}
		}
	}
};

const request = async (side: Side, user: User | null, call: Call): Promise<Answer> => {
	const headers = new Headers({
		host,
		'x-forwarded-for': '192.0.2.1',
		'x-forwarded-proto': 'https'
	});
	if (user && call.as === 'session') {
		headers.set('cookie', `session=${user.session}`);
		headers.set('sec-fetch-site', 'same-origin');
	} else if (user) headers.set('authorization', `Bearer ${user.token}`);
	let body = call.raw?.(side);
	if (call.body !== undefined) {
		body = JSON.stringify(call.body);
		headers.set('content-type', 'application/json');
	}
	for (const [name, value] of Object.entries(call.headers?.(side) ?? {})) headers.set(name, value);
	const from = performance.now();
	const response = await fetch(urls[side] + call.path, {
		method: call.method ?? 'GET',
		headers,
		body,
		redirect: 'manual'
	});
	const bytes = new Uint8Array(await response.arrayBuffer());
	return {
		status: response.status,
		headers: response.headers,
		bytes,
		ms: performance.now() - from
	};
};

const IGNORED = new Set([
	'date',
	'connection',
	'keep-alive',
	'transfer-encoding',
	'content-length'
]);
const headerLines = (side: Side, answer: Answer, page: boolean) => {
	const lines: string[] = [];
	answer.headers.forEach((value, name) => {
		if (IGNORED.has(name) || (page && /^(etag|content-security-policy|link)$/.test(name))) return;
		if (name === 'mcp-session-id') value = 'set';
		lines.push(`${name}: ${normalizer.text(side, value)}`);
	});
	return lines.sort();
};

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** Sends a request to both servers and counts whether the answers are the same. */
const ask = async (user: User | null, call: Call) => {
	const route = `${call.method ?? 'GET'} ${call.route}`;
	const before = restarts.ts + restarts.go;
	const [ts, go] = await Promise.all(SIDES.map((side) => send(side, user, call)));
	times.ts.push(ts.ms);
	times.go.push(go.ms);
	statuses.set(ts.status, (statuses.get(ts.status) ?? 0) + 1);
	if (ts.status >= 400) {
		const what = `${ts.status} ${route}`;
		refused.set(what, (refused.get(what) ?? 0) + 1);
	}
	if (ts.status !== go.status || ts.status === 0) {
		// A server that was started again knows no MCP session: readTools asks again.
		const answered = ts.status !== 0 && go.status !== 0;
		if (call.path === '/api/mcp' && answered && restarts.ts + restarts.go > before) {
			return { ts, go };
		}
		const said = ({ status }: Answer) => (status === 0 ? 'no answer' : status);
		count(route, 'different', [`status: ts ${said(ts)}, go ${said(go)}`]);
		return { ts, go };
	}
	const page = (ts.headers.get('content-type') ?? '').startsWith('text/html');
	const notes: string[] = [];
	const [left, right] = [headerLines('ts', ts, page), headerLines('go', go, page)];
	const name = (line: string) => (show ? line : line.slice(0, line.indexOf(':')));
	for (const line of left) if (!right.includes(line)) notes.push(`header of ts: ${name(line)}`);
	for (const line of right) if (!left.includes(line)) notes.push(`header of go: ${name(line)}`);
	if (Buffer.compare(ts.bytes, go.bytes) !== 0) {
		if (call.compare) notes.push(...call.compare(ts.bytes, go.bytes));
		else {
			const clean = (side: Side, bytes: Uint8Array) =>
				normalizer.text(side, text(bytes)).replace(/nonce(="|-)[\w+/]{22}==/g, 'nonce$1');
			const [a, b] = [clean('ts', ts.bytes), clean('go', go.bytes)];
			if (a !== b && loosely(a) === loosely(b) && notes.length === 0) {
				count(route, 'order');
				return { ts, go };
			}
			if (a !== b) notes.push(...describe(a, b));
		}
	}
	count(route, notes.length > 0 ? 'different' : 'same', notes);
	return { ts, go };
};

const inParallel = async <T>(items: T[], jobs: number, run: (item: T) => Promise<unknown>) => {
	const waiting = [...items];
	await Promise.all(
		Array.from({ length: jobs }, async () => {
			for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await run(item);
		})
	);
};

/** Both archives unpacked: the same files with the same contents. */
const sameArchive = (ts: Uint8Array, go: Uint8Array) => {
	const [a, b] = [readArchive(ts), readArchive(go)];
	const out: string[] = [];
	const names = (entries: typeof a) => entries.map((e) => e.name.replace(/^images\/.*/, 'images/'));
	if (names(a).join() !== names(b).join()) out.push(`files: ts ${a.length}, go ${b.length}`);
	for (const left of a) {
		const right = b.find((e) => e.name === left.name);
		const file = left.name.startsWith('images/') ? 'an image' : left.name;
		if (!right) out.push(`${file}: only in ts`);
		else if (!left.data.equals(right.data)) {
			const [x, y] = [
				normalizer.text('ts', left.data.toString()),
				normalizer.text('go', right.data.toString())
			];
			if (x !== y) out.push(...describe(x, y).map((line) => `${file}: ${line}`));
		}
	}
	return out;
};

const rowsOf = async <T = Record<string, any>>(query: string, params: unknown[] = []) =>
	(await databases.ts.unsafe(query, params as never)) as unknown as T[];

const DAY = 86_400_000;
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

/** Every read the apps and the web can make for this person. */
const reads = async (user: User, short: boolean): Promise<Call[]> => {
	const calls: Call[] = [];
	const add = (route: string, path = route, more: Partial<Call> = {}) =>
		calls.push({ route, path: path.startsWith('?') ? route + path : path, ...more });

	for (const path of `/api/account /api/auth/providers /api/goals /api/foods /api/foods/recent
		/api/foods/ids /api/foods/brands /api/foods/enrichment /api/foods/duplicates /api/foods/labels
		/api/recipes /api/supplements /api/supplements/today /api/reminders
		/api/weight /api/weight/latest /api/shopping /api/fasts /api/stats/weekly /api/stats/monthly
		/api/stats/top-foods /api/stats/streaks /api/recaps /api/preferences
		/api/meal-types /api/favorites /api/widgets/summary /api/ai-tasks /api/mcp/status /api/sleep
		/api/analytics/nutrient-gaps /api/chat/conversations`.split(/\s+/)) {
		add(path);
	}
	add('/api/supplements', '?all=true');
	add('/api/foods', '?limit=500&offset=0');
	add('/api/foods', '?unlabeled=true');
	add('/api/recipes', '?limit=200');
	add('/api/foods/labels', '?kind=food');
	for (const type of ['food', 'recipe']) add('/api/favorites', `?type=${type}`);
	for (const sort of ['count', 'calories', 'protein', 'carbs', 'fat', 'fiber']) {
		for (const days of [7, 30, 365])
			add('/api/stats/top-foods', `?days=${days}&limit=50&sort=${sort}`);
	}
	add('/api/ai-tasks', '?limit=100&status=completed');
	for (const path of [
		'/',
		'/home',
		'/foods',
		'/recipes',
		'/insights',
		'/meal-plan',
		'/shopping',
		'/settings'
	]) {
		add(`page ${path}`, path, { as: 'session' });
	}
	add('/api/account', undefined, { as: 'session' });

	const ids = (table: string) =>
		rowsOf<{ id: string }>(`select id from ${table} where user_id = $1 order by id`, [user.id]);
	const each = async (table: string, routes: string[], limit = short ? 40 : 2000) => {
		for (const { id } of (await ids(table)).slice(0, limit)) {
			for (const route of routes) add(route, route.replace('{id}', id));
		}
	};
	await each('foods', ['/api/foods/{id}', '/api/foods/{id}/usage', '/api/foods/{id}/labels']);
	await each('recipes', [
		'/api/recipes/{id}',
		'/api/recipes/{id}/usage',
		'/api/recipes/{id}/labels'
	]);
	await each('supplements', ['/api/supplements/{id}']);
	await each('reminders', ['/api/reminders/{id}']);
	await each('chat_conversations', [
		'/api/chat/conversations/{id}',
		'/api/chat/conversations/{id}/events'
	]);

	const dates = (
		await rowsOf<{ date: string }>(
			`select distinct date::text from (
				select date from food_entries where user_id = $1
				union all select entry_date from weight_entries where user_id = $1
				union all select entry_date from sleep_entries where user_id = $1
				union all select date from day_properties where user_id = $1
			) days order by 1`,
			[user.id]
		)
	).map(({ date }) => date);
	for (const date of short ? dates.slice(-45) : dates) {
		add('/api/entries', `?date=${date}`);
		add('/api/stats/meal-breakdown', `?date=${date}`);
		add('/api/day-properties', `?date=${date}`);
		add('/api/widgets/summary', `?date=${date}`);
		add('/api/supplements/{date}/checklist', `/api/supplements/${date}/checklist`);
	}
	for (const month of new Set(dates.map((date) => date.slice(0, 7)))) {
		add('/api/stats/calendar', `?month=${month}`);
	}
	for (const year of new Set(dates.map((date) => date.slice(0, 4)))) {
		add('/api/recaps/{year}', `/api/recaps/${year}`);
	}
	const ranges: [string, string][] = [];
	const last = dates.length > 0 ? Date.parse(dates[dates.length - 1]) : started;
	const first = dates.length > 0 ? Date.parse(dates[0]) : started;
	for (let to = last; to >= first && ranges.length < (short ? 2 : 60); to -= 28 * DAY) {
		ranges.push([dayOf(to - 27 * DAY), dayOf(to)]);
	}
	for (const days of [7, 90, 365]) ranges.push([dayOf(last - (days - 1) * DAY), dayOf(last)]);
	for (const [from, to] of ranges) {
		for (const path of `entries/range stats/daily stats/meal-breakdown day-properties maintenance
			analytics/food-diversity analytics/meal-timing analytics/nutrients-daily
			analytics/nutrients-extended analytics/weight-food analytics/sleep-food
			analytics/nutrient-gaps`.split(/\s+/)) {
			add(`/api/${path}`, `?startDate=${from}&endDate=${to}`);
		}
		for (const path of ['supplements/history', 'weight', 'sleep', 'fasts', 'meal-plan']) {
			add(`/api/${path}`, `?from=${from}&to=${to}`);
		}
	}
	const words = await rowsOf<{ word: string }>(
		`select distinct split_part(name, ' ', 1) as word from foods where user_id = $1 order by 1 limit 40`,
		[user.id]
	);
	for (const { word } of words) {
		for (const q of [word, word.slice(0, 3).toLowerCase()]) {
			add('/api/foods', `?q=${encodeURIComponent(q)}`);
			add('/api/recipes', `?q=${encodeURIComponent(q)}`);
		}
		add('/api/catalog/search', `?q=${encodeURIComponent(word)}`);
	}
	const codes = await rowsOf<{ barcode: string }>(
		`select barcode from foods where user_id = $1 and barcode is not null order by 1 limit 40`,
		[user.id]
	);
	for (const { barcode } of codes) {
		add('/api/foods', `?barcode=${encodeURIComponent(barcode)}`);
		add('/api/catalog/barcode/{code}', `/api/catalog/barcode/${encodeURIComponent(barcode)}`);
	}
	const files = await rowsOf<{ filename: string }>(
		`select filename from uploads where user_id = $1 order by 1 limit 200`,
		[user.id]
	);
	for (const { filename } of files) add('/uploads/{file}', `/uploads/${filename}`);
	if (user.admin) {
		for (const path of ['/api/admin/users', '/api/admin/claude', '/api/admin/ai-models']) add(path);
		for (const { id } of await rowsOf('select id from users order by id limit 50')) {
			add('/api/admin/users/{id}', `/api/admin/users/${id}`);
		}
	}
	if (!short) add('/api/account/export', undefined, { compare: sameArchive });
	return calls;
};

/** The tools of the MCP server that only read. */
const readTools = async (user: User) => {
	const session = { ts: '', go: '' };
	const headers = (side: Side): Record<string, string> => ({
		accept: 'application/json, text/event-stream',
		'content-type': 'application/json',
		...(session[side] && {
			'mcp-session-id': session[side],
			'mcp-protocol-version': '2025-11-25'
		})
	});
	let last = 0;
	const rpc = (route: string, method: string, params: unknown) => {
		const body = JSON.stringify({ jsonrpc: '2.0', id: ++last, method, params });
		return ask(user, {
			route: `/api/mcp ${route}`,
			method: 'POST',
			path: '/api/mcp',
			raw: () => body,
			headers
		});
	};
	let from = 0;
	const open = async () => {
		session.ts = session.go = '';
		from = restarts.ts + restarts.go;
		const opened = await rpc('initialize', 'initialize', {
			protocolVersion: '2025-11-25',
			capabilities: {},
			clientInfo: { name: 'trial', version: '1' }
		});
		for (const side of SIDES) session[side] = opened[side].headers.get('mcp-session-id') ?? '';
		return opened.ts.status === 200;
	};
	if (!(await open())) return;
	const spec = JSON.parse(
		readFileSync(join(import.meta.dirname, '../../docs/mcp-tools.json'), 'utf8')
	);
	const pick = async (table: string) =>
		(await rowsOf(`select id from ${table} where user_id = $1 order by id limit 1`, [user.id]))[0]
			?.id;
	const [today, monthAgo] = [dayOf(started), dayOf(started - 29 * DAY)];
	const values: Record<string, unknown> = {
		startDate: monthAgo,
		endDate: today,
		from: monthAgo,
		to: today,
		date: today,
		month: today.slice(0, 7),
		foodId: await pick('foods'),
		recipeId: await pick('recipes'),
		id: await pick('ai_tasks'),
		query: 'a',
		barcode: '7610000000017',
		nutrients: ['iron', 'vitaminC']
	};
	const outside = /^search_(nutrient|openfoodfacts|swiss)/;
	for (const [path, tool] of Object.entries<any>(spec.paths)) {
		const name = path.replace('/tools/', '');
		if (!/^(get|list|find|search)_/.test(name) || outside.test(name)) continue;
		const schema = tool.post.requestBody?.content['application/json'].schema ?? {};
		const required: string[] = schema.required ?? [];
		const optional = Object.keys(schema.properties ?? {}).filter((key) => key in values);
		for (const keys of new Set([required, optional].map((list) => list.join(' ')))) {
			const args = Object.fromEntries(
				keys
					.split(' ')
					.filter(Boolean)
					.map((key) => [key, values[key]])
			);
			if (Object.values(args).includes(undefined)) continue;
			await rpc(name, 'tools/call', { name, arguments: args });
			if (restarts.ts + restarts.go === from) continue;
			if (!(await open())) return;
			await rpc(name, 'tools/call', { name, arguments: args });
		}
	}
};

const sample = <T>(items: T[], size: number) => {
	const step = Math.max(1, Math.floor(items.length / size));
	return items.filter((_, i) => i % step === 0).slice(0, size);
};

/** Changes like the ones the apps make, on the rows of this person. */
const writes = async (user: User) => {
	let sent = 0;
	const write = (method: string, route: string, body?: unknown, path = route) => {
		if (++sent > maxWrites) return Promise.resolve(undefined);
		return ask(user, { method, route, path, body });
	};
	const load = async (path: string) => {
		const answer = await send('ts', user, { route: path, path });
		return answer.status === 200 ? JSON.parse(text(answer.bytes)) : {};
	};
	const today = dayOf(started);
	const foods: any[] = (await load('/api/foods?limit=500')).foods ?? [];
	const recipes: any[] = (await load('/api/recipes?limit=200')).recipes ?? [];
	const supplements: any[] = (await load('/api/supplements?all=true')).supplements ?? [];

	// Saving a food or a recipe again as it is, the way the forms do.
	for (const food of sample(foods, 12)) {
		await write('PATCH', '/api/foods/{id}', food, `/api/foods/${food.id}`);
	}
	for (const { id } of sample(recipes, 5)) {
		const { recipe } = await load(`/api/recipes/${id}`);
		if (recipe) await write('PATCH', '/api/recipes/{id}', recipe, `/api/recipes/${id}`);
	}
	for (const { id, ingredients = [], ...supplement } of sample(supplements, 4)) {
		const body = {
			...supplement,
			ingredients: ingredients.map(({ food: _food, ...ingredient }: any) => ingredient)
		};
		await write('PATCH', '/api/supplements/{id}', body, `/api/supplements/${id}`);
	}
	for (const food of sample(foods, 10)) {
		const body = { foodId: food.id, date: today, mealType: 'Lunch', servings: 1.25 };
		await write('POST', '/api/entries', body);
	}
	for (const recipe of sample(recipes, 5)) {
		const body = { recipeId: recipe.id, date: today, mealType: 'Dinner', servings: 0.5 };
		await write('POST', '/api/entries', body);
	}
	await write('POST', '/api/entries', {
		date: today,
		mealType: 'Snacks',
		servings: 1,
		quickName: 'Trial',
		quickCalories: 123.4
	});
	const entries = await rowsOf(
		`select id, date::text from food_entries where user_id = $1 and date < $2 order by id`,
		[user.id, today]
	);
	for (const { id } of sample(entries, 8)) {
		await write(
			'PATCH',
			'/api/entries/{id}',
			{ servings: 1.7, notes: 'Trial' },
			`/api/entries/${id}`
		);
	}
	for (const { id } of sample(entries.slice(1), 5)) {
		await write('DELETE', '/api/entries/{id}', undefined, `/api/entries/${id}`);
	}
	const [earlier] = entries.slice(-1);
	if (earlier) {
		const query = `?fromDate=${earlier.date}&toDate=${today}`;
		await write('POST', '/api/entries/copy', undefined, `/api/entries/copy${query}`);
	}
	await write('POST', '/api/weight', { weightKg: 71.3, entryDate: today });
	await write('POST', '/api/sleep', { entryDate: today, durationMinutes: 431, quality: 7 });
	await write('PUT', '/api/day-properties', { date: today, isFastingDay: false, waterMl: 750 });
	const goals = (await load('/api/goals')).goals;
	if (goals) await write('POST', '/api/goals', goals);
	const { preferences } = await load('/api/preferences');
	if (preferences) await write('PATCH', '/api/preferences', { locale: preferences.locale });
	for (const { id } of sample(supplements, 3)) {
		await write('POST', '/api/supplements/{id}/log', { date: today }, `/api/supplements/${id}/log`);
	}
	if (supplements[0]) {
		const path = `/api/supplements/${supplements[0].id}/log/${today}`;
		await write('DELETE', '/api/supplements/{id}/log/{date}', undefined, path);
	}
	for (const food of sample(foods.slice(2), 3)) {
		await write('DELETE', '/api/foods/{id}', undefined, `/api/foods/${food.id}`);
	}
	if (foods.length > 6) {
		await write('POST', '/api/foods/merge', { keeperId: foods[0].id, sourceIds: [foods[5].id] });
	}
};

/** A person's export, read into a new account; each server gets the other's file. */
const restore = async (user: User) => {
	const call: Call = { route: '/api/account/export', path: '/api/account/export' };
	const [ts, go] = await Promise.all(SIDES.map((side) => send(side, user, call)));
	if (ts.status !== 200 || go.status !== 200) return;
	const other = { ts: go.bytes, go: ts.bytes };
	const fresh = await addUser(`${user.name}, restored`);
	for (const mode of ['preview', 'commit', 'commit']) {
		await ask(fresh, {
			route: `/api/account/import ${mode}`,
			method: 'POST',
			path: '/api/account/import',
			raw: (side) => {
				const form = new FormData();
				form.set('file', new File([other[side] as BlobPart], 'export.zip'));
				form.set('mode', mode);
				return form;
			}
		});
	}
};

const both = (query: string, params: unknown[]) =>
	Promise.all(SIDES.map((side) => databases[side].unsafe(query, params as never)));

const signIn = async (id: string, name: string, admin: boolean): Promise<User> => {
	const user = { id, name, admin, token: randomUUID(), session: randomUUID() };
	const now = new Date().toISOString();
	const end = new Date(Date.now() + 6 * 3_600_000).toISOString();
	const [token, family, session] = [randomUUID(), randomUUID(), randomUUID()];
	for (const made of [token, family, session]) known.ids.add(made);
	const sides = phase === 'back' ? [databases.go] : [databases.ts, databases.go];
	for (const sql of sides) {
		await sql`insert into oauth_tokens (id, client_id, user_id, access_token_hash, expires_at, scopes, created_at, family_id)
			values (${token}, 'bissbilanz-mobile', ${id}, ${sha256(user.token)}, ${end}, ${['mcp:access', 'account:manage']}, ${now}, ${family})`;
		await sql`insert into sessions (id, user_id, token_hash, expires_at, created_at, confirmed_at)
			values (${session}, ${id}, ${sha256(user.session)}, ${end}, ${now}, ${now})`;
	}
	return user;
};

const addUser = async (name: string) => {
	const id = randomUUID();
	known.ids.add(id);
	await both(
		`insert into users (id, infomaniak_sub, created_at, updated_at) values ($1, $2, '2026-01-01', '2026-01-01')`,
		[id, `trial-${id}`]
	);
	return signIn(id, name, false);
};

const tables = async () =>
	(
		await rowsOf<{ name: string }>(
			`select c.relname as name from pg_class c where c.relkind = 'r'
			 and c.relnamespace = 'public'::regnamespace order by 1`
		)
	).map(({ name }) => name);

/** Every table of both databases, row by row, but for ids and times the servers made. */
const compareRows = async (when: string) => {
	let rows = 0;
	const left: Record<Side, Row[]> = { ts: [], go: [] };
	for (const table of await tables()) {
		const hashes = await Promise.all(
			SIDES.map((side) => databases[side].unsafe(`select md5(t::text) as hash from "${table}" t`))
		);
		rows += hashes[0].length;
		const counts = new Map<string, number>();
		for (const { hash } of hashes[0]) counts.set(hash, (counts.get(hash) ?? 0) + 1);
		for (const { hash } of hashes[1]) counts.set(hash, (counts.get(hash) ?? 0) - 1);
		const wanted = {
			ts: [...counts].filter(([, n]) => n > 0).map(([hash]) => hash),
			go: [...counts].filter(([, n]) => n < 0).map(([hash]) => hash)
		};
		for (const side of SIDES) {
			for (let i = 0; i < wanted[side].length; i += 1000) {
				const part = await databases[side].unsafe(
					`select row_to_json(t)::text as json from "${table}" t where md5(t::text) = any($1)`,
					[wanted[side].slice(i, i + 1000)] as never
				);
				for (const { json } of part) left[side].push({ table, json });
			}
		}
	}
	const [ts, go] = SIDES.map((side) => normalizer.blindRows(left[side]));
	const only = (a: string[], b: string[]) => {
		const rest = new Map<string, number>();
		for (const row of b) rest.set(row, (rest.get(row) ?? 0) + 1);
		return a.filter((row) => {
			const n = rest.get(row) ?? 0;
			rest.set(row, n - 1);
			return n <= 0;
		});
	};
	const [a, b] = [only(ts, go), only(go, ts)];
	const tableOf = (row: string) => row.slice(0, row.indexOf(' '));
	for (const table of new Set([...a, ...b].map(tableOf))) {
		const [x, y] = [a, b].map((list) => list.filter((row) => tableOf(row) === table));
		const notes = [`rows that differ: ts ${x.length}, go ${y.length}`];
		if (x[0] && y[0]) {
			notes.push(...describe(x[0].slice(table.length + 1), y[0].slice(table.length + 1)));
		}
		count(`rows ${when}: ${table}`, 'different', notes);
	}
	console.log(
		`${a.length + b.length === 0 ? '✓' : '✗'} rows ${when}: ${rows} compared, ${a.length + b.length} different`
	);
};

const total = (outcome: 'same' | 'order' | 'different') =>
	[...tally.values()].reduce((sum, entry) => sum + entry[outcome], 0);

const step = async (name: string, run: () => Promise<unknown>) => {
	const [same, order, different] = [total('same'), total('order'), total('different')];
	const from = Date.now();
	await run();
	const bad = total('different') - different;
	const reordered = total('order') - order;
	console.log(
		`${bad === 0 ? '✓' : '✗'} ${name}: ${total('same') - same} answers the same, ${bad} different` +
			(reordered > 0 ? `, ${reordered} the same in another order` : '') +
			`, ${((Date.now() - from) / 1000).toFixed(0)} s` +
			memorySince(from)
	);
};

const main = async () => {
	for (const { table, column, type } of await rowsOf(
		`select table_name as table, column_name as column, data_type as type
		 from information_schema.columns where table_schema = 'public'`
	)) {
		fields.add(column);
		if (type !== 'uuid') continue;
		for (const { id } of await rowsOf(`select distinct "${column}"::text as id from "${table}"`)) {
			if (id) known.ids.add(id);
		}
	}
	const people = await rowsOf(
		`select u.id, u.is_admin as admin, count(e.id) as entries from users u
		 left join food_entries e on e.user_id = u.id group by u.id order by entries desc, u.id`
	);
	console.log(`${people.length} accounts, ${Math.min(people.length, maxUsers)} of them compared`);
	if (phase === 'copies') await compareRows('after the start');

	const users: User[] = [];
	for (const [i, { id, admin }] of people.slice(0, maxUsers).entries()) {
		users.push(await signIn(id, `account ${i + 1}`, admin));
	}
	// Two servers that both refuse everything would look the same.
	if (users.length === 0) throw new Stop('no account to compare');
	for (const user of users) {
		for (const as of ['token', 'session'] as const) {
			const call = { route: '/api/account', path: '/api/account', as };
			const { status } = await send('ts', user, call);
			if (status !== 200) throw new Stop(`${user.name} cannot sign in by ${as}: status ${status}`);
		}
	}
	await step('what everybody can read', () =>
		inParallel(
			[
				'/api/health',
				'/api/auth/providers',
				'/login',
				'/api/foods',
				'/.well-known/oauth-authorization-server'
			],
			1,
			(path) => ask(null, { route: `${path} without a sign-in`, path })
		)
	);
	for (const user of users) {
		await step(`reads of ${user.name}`, async () => {
			await inParallel(await reads(user, phase === 'back'), 6, (call) => ask(user, call));
			await readTools(user);
		});
	}
	if (phase === 'copies') {
		await compareRows('after the reads');
		await step('exports read into new accounts', () => inParallel(users, 1, restore));
		await step('writes', () => inParallel(users, 4, writes));
		await compareRows('after the writes');
	}

	for (const [route, entry] of [...tally].sort()) {
		if (entry.different === 0) continue;
		console.log(`\n✗ ${route}: ${entry.different} different, ${entry.same} the same`);
		for (const note of entry.notes) console.log(`    ${note}`);
	}
	const reordered = [...tally].filter(([, entry]) => entry.order > 0);
	if (reordered.length > 0) {
		console.log('\nThe same rows in another order, where the query names none:');
		for (const [route, entry] of reordered) console.log(`    ${route}: ${entry.order}`);
	}
	const answers = [...statuses].sort(([a], [b]) => a - b).map(([status, n]) => `${status}: ${n}`);
	const at = (side: Side, part: number) => {
		const sorted = times[side].sort((x, y) => x - y);
		return (sorted[Math.floor(sorted.length * part)] ?? 0).toFixed(1);
	};
	console.log(`\nstatuses: ${answers.join(', ')}`);
	console.log(
		`answer times, both asked at once: ts ${at('ts', 0.5)} ms (95 %: ${at('ts', 0.95)}), go ${at('go', 0.5)} ms (95 %: ${at('go', 0.95)})`
	);
	if (broken.size > 0) {
		console.log('\nConnections that broke, tried again when the server was back:');
		for (const [what, n] of [...broken].sort()) console.log(`    ${what}: ${n}`);
	}
	if (refused.size > 0) {
		console.log('\nRefused by both, which is part of the comparison:');
		for (const [what, n] of [...refused].sort()) console.log(`    ${what}: ${n}`);
	}
	console.log(differences === 0 ? '\nNo differences.' : `\n${differences} differences.`);
	await Promise.all(SIDES.map((side) => databases[side].end()));
	process.exit(differences === 0 ? 0 : 1);
};

try {
	await main();
} catch (error) {
	// Errors carry what was sent and read; only their kind belongs in the report.
	const { name, code, message, stack } = error as Error & { code?: string };
	const at = stack?.split('\n').find((line) => /^\s+at .*compare\.ts/.test(line));
	console.log(
		`\n✗ the comparison stopped: ${error instanceof Stop || show ? message : `${name} ${code ?? ''}`}`
	);
	if (at) console.log(at);
	process.exit(1);
}
