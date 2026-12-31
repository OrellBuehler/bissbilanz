import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './config';
import type { Pattern } from './pattern';

type Route = { pattern: string; regex: RegExp; methods: string[] };

const specificity = (pattern: string) =>
	pattern
		.split('/')
		.map((s) => (s.startsWith('[') ? 1 : 0))
		.join('');

/** Every endpoint of the TypeScript server, read from the route files. */
export const readRoutes = (): Route[] => {
	const routes: Route[] = [];
	const walk = (dir: string, path: string) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (entry.isDirectory()) walk(join(dir, entry.name), `${path}/${entry.name}`);
			else if (entry.name === '+server.ts') {
				const code = readFileSync(join(dir, entry.name), 'utf8');
				const methods = [
					...code.matchAll(
						/export (?:const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g
					)
				].map((m) => m[1]);
				routes.push({
					pattern: path,
					regex: new RegExp(
						`^${path.replace(/[\\.*+?^${}()|]/g, '\\$&').replace(/\[[^\]]+\]/g, '[^/]+')}$`
					),
					methods
				});
			}
		}
	};
	walk(join(ROOT, 'src/routes'), '');
	return routes.sort((a, b) => (specificity(a.pattern) < specificity(b.pattern) ? -1 : 1));
};

type Spec = { paths: Record<string, Record<string, { responses?: Record<string, unknown> }>> };

/** Which documented answers the scenarios have actually compared. */
export class Coverage {
	private readonly routes = readRoutes();
	private readonly hits = new Map<string, Set<number>>();
	private readonly spec: Spec = JSON.parse(readFileSync(join(ROOT, 'docs/openapi.json'), 'utf8'));

	/** Answers of random requests that only differed in the order of rows with generated ids. */
	readonly orders = new Map<string, number>();

	private key(method: string, path: string) {
		const pathname = path.split('?')[0];
		return `${method} ${this.routes.find((r) => r.regex.test(pathname))?.pattern ?? pathname}`;
	}

	reordered(method: string, path: string) {
		const key = this.key(method, path);
		this.orders.set(key, (this.orders.get(key) ?? 0) + 1);
	}

	hit(method: string, path: string, status: number) {
		const key = this.key(method, path);
		this.hits.set(key, (this.hits.get(key) ?? new Set()).add(status));
	}

	/** Operations without any answer below 400, and documented statuses never seen. */
	gaps(filter?: Pattern) {
		const missing: string[] = [];
		const partial: string[] = [];
		for (const route of this.routes) {
			for (const method of route.methods) {
				const key = `${method} ${route.pattern}`;
				if (filter && !filter.test(key)) continue;
				const seen = this.hits.get(key) ?? new Set();
				const documented = Object.keys(
					this.spec.paths[route.pattern.replace(/\[([^\]]+)\]/g, '{$1}')]?.[method.toLowerCase()]
						?.responses ?? {}
				).map(Number);
				if (![...seen].some((status) => status < 400)) missing.push(key);
				const unseen = documented.filter((status) => !seen.has(status));
				if (unseen.length > 0) partial.push(`${key}: ${unseen.join(', ')}`);
			}
		}
		return { missing, partial, operations: this.routes.reduce((n, r) => n + r.methods.length, 0) };
	}
}
