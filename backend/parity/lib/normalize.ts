import type { Side } from './config';
import { UUID } from './ids';

const INSTANT = /\d{4}-\d{2}-\d{2}([T ])\d{2}:\d{2}:\d{2}(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)/g;

const MAX_AHEAD_MS = 400 * 24 * 3600 * 1000;

/**
 * Replaces what legitimately differs between two servers (ids they generated,
 * times they took) by labels. Labels follow the order of appearance, so the same
 * id has to turn up in the same places on both sides. All else stays as sent.
 */
export class Normalizer {
	private readonly labels: Record<Side, Map<string, string>> = { ts: new Map(), go: new Map() };
	private readonly known = new Set<string>();

	/** `starts` are the moments "now" can mean: the real clock and a moved one. */
	constructor(private readonly starts: number[]) {}

	know(text: string) {
		for (const id of text.match(UUID) ?? []) this.known.add(id.toLowerCase());
	}

	private instant = (match: string, separator: string, fraction: string | undefined) => {
		const at = Date.parse(match.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
		for (const start of this.starts) {
			const elapsed = at - start;
			if (elapsed < -5_000 || elapsed > MAX_AHEAD_MS) continue;
			// Times worked out from now (expiries) keep how far ahead they are.
			const ahead = Math.round(elapsed / 10_000) * 10;
			const precision = (fraction?.length ?? 0) > 3 ? 'us' : 'ms';
			return `<now${ahead ? `+${ahead}s` : ''}${separator === 'T' ? '' : ' '}${precision}>`;
		}
		return match;
	};

	text(side: Side, text: string) {
		const labels = this.labels[side];
		return text.replace(INSTANT, this.instant).replace(UUID, (id) => {
			const key = id.toLowerCase();
			if (this.known.has(key)) return id;
			let label = labels.get(key);
			if (!label) labels.set(key, (label = `<id:${labels.size}>`));
			return label;
		});
	}

	/** Rows in an order that does not depend on generated ids, then labelled. */
	rows(side: Side, rows: { table: string; json: string }[]) {
		const labels = this.labels[side];
		const blind = (json: string) =>
			json
				.replace(INSTANT, this.instant)
				.replace(UUID, (id) =>
					this.known.has(id.toLowerCase()) ? id : (labels.get(id.toLowerCase()) ?? '<id>')
				);
		return rows
			.map((row) => ({ row, key: `${row.table} ${blind(row.json)}` }))
			.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
			.map(({ row }) => `${row.table} ${this.text(side, row.json)}`);
	}
}

/** The parsed text, or undefined when it is not JSON. */
export const parse = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch (err) {
		if (err instanceof SyntaxError) return undefined;
		throw err;
	}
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
