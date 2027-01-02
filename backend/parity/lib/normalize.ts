import type { Side } from './config';
import { UUID } from './ids';

const INSTANT = /\d{4}-\d{2}-\d{2}([T ])\d{2}:\d{2}:\d{2}(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)/g;

const MAX_AHEAD_MS = 400 * 24 * 3600 * 1000;

const epoch = (instant: string) =>
	Date.parse(instant.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));

/** Columns whose values each server draws at random: only their length has to agree. */
const RANDOM_COLUMNS = new Set(
	`sessions.refresh_token sessions.token_hash totp_credentials.secret recovery_codes.code_hash
	oauth_clients.client_secret_hash oauth_tokens.access_token_hash oauth_tokens.refresh_token_hash
	oauth_authorization_codes.code`.split(/\s+/)
);

/** Ids and times both servers were given, by a request or by the seeded rows; they stay as sent. */
export class Known {
	readonly ids = new Set<string>();
	readonly instants = new Set<number>();

	add(text: string) {
		for (const id of text.match(UUID) ?? []) this.ids.add(id.toLowerCase());
		for (const instant of text.match(INSTANT) ?? []) this.instants.add(epoch(instant));
	}
}

const HOUR_MS = 3_600_000;

/**
 * Replaces what legitimately differs between two servers (ids they generated,
 * times they took) by labels. An id is labelled by its order of appearance, so the
 * same one has to turn up in the same places on both sides. The label of a time says
 * how it is written and during which request it was taken ("@2"), or how far ahead of
 * the scenario's start it is. All else stays as sent.
 */
export class Normalizer {
	private readonly labels: Record<Side, Map<string, string>> = { ts: new Map(), go: new Map() };

	/** `moments` is when the scenario began and when it sent each request since. */
	constructor(
		private readonly moments: readonly number[],
		private readonly shift: number,
		private readonly known: Known
	) {}

	private when(at: number, blind: boolean) {
		const [start] = this.moments;
		// The database's clock is never moved, so a time can be on either.
		for (const real of new Set([at, at - this.shift])) {
			if (real < start || real > start + MAX_AHEAD_MS) continue;
			if (real > Date.now()) {
				// Rows no scenario owns date from any point of the run: a lifetime of hours
				// or days must not flip between two ten-second steps.
				// A lifetime of an hour must not flip either when a scenario takes seconds.
				const coarse = real - start >= HOUR_MS;
				const step = !coarse ? 10_000 : blind ? HOUR_MS : 60_000;
				return `+${(Math.round((real - start) / step) * step) / 1000}s`;
			}
			return `@${this.moments.findLastIndex((moment) => moment <= real)}`;
		}
		return undefined;
	}

	/** The chat tells the model the minute, which can turn between the two sides. */
	private minutes(text: string) {
		return text.replace(
			/((?:Now|Arrived): (\d{4}-\d\d-\d\d) \(\w+\), )(\d\d:\d\d)(, time zone ([\w/+-]+))/g,
			(match, head: string, date: string, time: string, tail: string, zone: string) => {
				const wall = new Intl.DateTimeFormat('sv-SE', {
					timeZone: zone,
					dateStyle: 'short',
					timeStyle: 'short'
				});
				const ago = [0, this.shift].map(
					(shift) =>
						Date.parse(`${wall.format(Date.now() - shift).replace(' ', 'T')}Z`) -
						Date.parse(`${date}T${time}Z`)
				);
				return ago.some((ms) => ms >= 0 && ms < HOUR_MS / 2) ? `${head}<now>${tail}` : match;
			}
		);
	}

	private times(text: string, requests = true) {
		return this.minutes(text).replace(
			INSTANT,
			(match, separator: string, fraction: string | undefined, zone: string) => {
				const at = epoch(match);
				// Requests carry milliseconds; the database's own clock has more digits. Among all rows of
				// a run a server also takes such a time by chance, on one side only.
				if (requests && this.known.instants.has(at) && !Number(fraction?.slice(3))) return match;
				const when = this.when(at, !requests);
				if (when === undefined) return match;
				// PostgreSQL's own form leaves out zeros at the end: its length says nothing.
				const form = zone === 'Z' ? `.${fraction?.length ?? 0}` : '';
				const label = requests || when.startsWith('+') ? when : '';
				return `<now${label}${separator === 'T' ? '' : ' '}${form}${zone}>`;
			}
		);
	}

	text(side: Side, text: string) {
		const labels = this.labels[side];
		return this.times(text).replace(UUID, (id) => {
			const key = id.toLowerCase();
			if (this.known.ids.has(key)) return id;
			let label = labels.get(key);
			if (!label) labels.set(key, (label = `id:${labels.size}`));
			return id === key ? `<${label}>` : `<${label} in capitals>`;
		});
	}

	/** Rows in an order that does not depend on generated ids, then labelled. */
	rows(side: Side, rows: Row[]) {
		const labels = this.labels[side];
		return rows
			.map((row) => {
				const { table, json } = withoutRandom(row);
				const blind = this.times(json).replace(UUID, (id) => {
					const key = id.toLowerCase();
					return this.known.ids.has(key) ? id : (labels.get(key) ?? '<id>');
				});
				return { table, json, key: `${table} ${blind}` };
			})
			.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
			.map(({ table, json }) => `${table} ${this.text(side, json)}`);
	}

	/** Rows whose generated ids are all alike, for tables compared as a whole. */
	blindRows(rows: Row[]) {
		return rows
			.map(withoutRandom)
			.map(({ table, json }) => {
				const text = this.times(json, false).replace(UUID, (id) =>
					this.known.ids.has(id.toLowerCase()) ? id : '<id>'
				);
				return `${table} ${text}`;
			})
			.sort();
	}
}

export type Row = { table: string; json: string };

const withoutRandom = ({ table, json }: Row): Row => {
	const columns = [...RANDOM_COLUMNS].filter((c) => c.startsWith(`${table}.`));
	if (table === 'local_credentials') {
		return { table, json: json.replace(/(\$argon2id\$[^$]*\$[^$]*\$)[^"]*/, '$1<random>') };
	}
	if (table === 'idempotency_keys') {
		return {
			table,
			json: json.replace(
				/(\\"\w*token\\":\\")([\w-]+)/g,
				(_, key, value) => `${key}<random:${value.length}>`
			)
		};
	}
	if (columns.length === 0) return { table, json };
	const value = JSON.parse(json);
	for (const column of columns) {
		const key = column.slice(table.length + 1);
		if (value[key]) value[key] = `<random:${value[key].length}>`;
	}
	// The client of an account gets a random id; the others bring their own.
	if (table === 'oauth_clients' && value.user_id) value.client_id = '<random>';
	return { table, json: JSON.stringify(value) };
};

/** The parsed text, or undefined when it is not JSON. */
export const parse = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch (err) {
		if (err instanceof SyntaxError) return undefined;
		throw err;
	}
};

/** Applies `change` to a JSON text, or to the JSON in an event stream; other text stays. */
const inJson = (text: string, change: (value: unknown) => unknown): string => {
	const value = parse(text);
	if (value !== undefined) return JSON.stringify(change(value));
	return text
		.split('\n')
		.map((line) => (line.startsWith('data: {') ? inJson(line.slice(6), change) : line))
		.join('\n');
};

const alike = (text: string) => text.replace(/<id:\d+>/g, '<id>');

/**
 * The text with every list and every object of days in a fixed order, also in JSON that is a
 * string itself, and all generated ids alike.
 */
export const unordered = (text: string): string => {
	const sort = (value: unknown): unknown => {
		if (typeof value === 'string') return /^[{[]/.test(value) ? unordered(value) : value;
		if (Array.isArray(value)) {
			return value
				.map((item) => JSON.stringify(sort(item)))
				.sort()
				.map((item) => JSON.parse(item));
		}
		if (!value || typeof value !== 'object') return value;
		const entries = Object.entries(value).map(([key, item]) => [key, sort(item)] as const);
		if (entries.every(([key]) => /^\d{4}-\d\d-\d\d$/.test(key))) entries.sort();
		return Object.fromEntries(entries);
	};
	return inJson(alike(text), sort);
};

/**
 * What stays the same when the database hands out the same rows in another order, or when work in
 * the background is done a moment later: lists and keys sorted, also in JSON that is a string
 * itself, the last digits of sums rounded away, and no word on when a time was taken.
 */
export const loosely = (text: string): string => {
	const sort = (item: unknown): unknown => {
		if (typeof item === 'number') return Number(item.toPrecision(12));
		if (typeof item === 'string') return /^[{[]/.test(item) ? loosely(item) : item;
		if (Array.isArray(item)) return item.map((entry) => JSON.stringify(sort(entry))).sort();
		if (!item || typeof item !== 'object') return item;
		return Object.entries(item)
			.map(([key, entry]) => JSON.stringify([key, sort(entry)]))
			.sort();
	};
	return inJson(alike(text).replace(/<now[@+]\d+s?/g, '<now'), sort);
};

const short = (value: unknown) => {
	const text = value === undefined ? 'absent' : JSON.stringify(value);
	return text.length > 160 ? `${text.slice(0, 160)}…` : text;
};

/** Where two JSON values differ, key order included; plain text shows its first difference. */
export const describeDiff = (ts: string, go: string): string[] => {
	const out: string[] = [];
	const walk = (a: unknown, b: unknown, path: string) => {
		if (out.length >= 12 || JSON.stringify(a) === JSON.stringify(b)) return;
		if (Array.isArray(a) && Array.isArray(b)) {
			if (a.length !== b.length) out.push(`${path}: length ts=${a.length} go=${b.length}`);
			for (let i = 0; i < Math.min(a.length, b.length); i++) walk(a[i], b[i], `${path}[${i}]`);
			return;
		}
		if (
			a &&
			b &&
			typeof a === 'object' &&
			typeof b === 'object' &&
			!Array.isArray(a) &&
			!Array.isArray(b)
		) {
			const left = a as Record<string, unknown>;
			const right = b as Record<string, unknown>;
			const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])];
			const before = out.length;
			for (const key of keys) walk(left[key], right[key], path ? `${path}.${key}` : key);
			if (out.length === before) {
				out.push(`${path || '(root)'}: key order ts=${Object.keys(left)} go=${Object.keys(right)}`);
			}
			return;
		}
		out.push(`${path || '(root)'}: ts=${short(a)} go=${short(b)}`);
	};
	const [a, b] = [parse(ts), parse(go)];
	if (a !== undefined && b !== undefined) walk(a, b, '');
	if (out.length === 0) {
		let i = 0;
		while (i < ts.length && ts[i] === go[i]) i++;
		const from = Math.max(0, i - 60);
		out.push(
			`text at ${i}: ts=${JSON.stringify(ts.slice(from, i + 100))} go=${JSON.stringify(go.slice(from, i + 100))}`
		);
	}
	return out;
};
