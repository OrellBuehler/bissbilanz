/**
 * Where each TypeScript file of the backend goes in Go.
 *
 *   bun backend/tools/package-map.ts            packages, sizes and what they need
 *   bun backend/tools/package-map.ts <package>  the files of one package
 *
 * It fails when a file has no package or when packages would need each other in a
 * circle, which Go does not allow.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const root = join(import.meta.dir, '../..');
const src = join(root, 'src');

/** The first pattern that matches a path below src decides; '-' is ported elsewhere or not at all. */
const map: [RegExp, string][] = [
	[/^lib\/server\/(schema|types|validation\/|openapi)|^lib\/training\/types/, '-'],
	[/^lib\/paraglide/, 'messages'],
	[/^hooks\.server|^routes\/(sitemap)|^lib\/help/, '-'],
	[/^lib\/server\/(db|db-chunks|db-retry|pg-errors)\.ts/, 'db'],
	[/^lib\/server\/(env|claude\/(model-ids|constants))\.ts/, 'config'],
	[
		/^lib\/sync\/contract\.ts|^lib\/insights\/card-ids\.ts|^lib\/food-package-limits\.ts/,
		'contract'
	],
	[/^lib\/import\//, 'imports'],
	[/^lib\/server\/ai-task-kinds\.ts/, 'contract'],
	[/^lib\/server\/widgets\/summary|^routes\/api\/widgets/, 'widgets/routes'],
	[/^routes\/api\/preferences/, 'preferences/routes'],
	[/^lib\/server\/admin\/audit/, 'audit'],
	[/^lib\/server\/admin\/assignable/, 'claude'],
	[/^lib\/server\/ai-tasks\.ts/, 'aitasks'],
	[/^lib\/server\/swiss-foods\/match/, 'foods/adopt'],
	[/^routes\/api\/ai-tasks/, 'tasks/routes'],
	[/^lib\/server\/claude\/chat\/constants\.ts/, 'config'],
	[/^lib\/server\/(client-ip|client-version|csrf|security|embed|request-telemetry)\.ts/, 'web'],
	[/^lib\/(client-version|embed|i18n|seo|sentry-release)\.ts/, 'web'],
	[/^lib\/utils\/(client-version|sentry-scrub)\.ts/, 'web'],
	[/^lib\/server\/(errors|rate-limit|min-client-versions|sync\/headers)\.ts/, 'api'],
	[/^lib\/server\/sync\//, 'lww'],
	[/^lib\/utils\/(dates)\.ts/, 'dates'],
	[/^lib\/(units|supplement-units)\.ts/, 'nutrition'],
	[
		/^lib\/utils\/(round-nutrition|number|nutrition|barcode|recipe-scaling|macro-calc)\.ts/,
		'nutrition'
	],
	[/^lib\/(labels)\.ts|^lib\/server\/labels\.ts/, 'labels'],
	[/^lib\/nutrients|^lib\/server\/nutrient-columns/, 'nutrients'],
	[/^lib\/utils\/meals\.ts/, 'meals'],
	[/^lib\/utils\/supplement-schedule\.ts/, 'schedule'],
	[
		/^lib\/utils\/(activity-goals|today-hero|widget-order|fasting|day-properties|sleep-times|rating)\.ts/,
		'day'
	],
	[/^lib\/analytics\//, 'analytics'],
	[/^lib\/utils\/(stats|maintenance|sleep-stats)\.ts/, 'analytics'],
	[/^lib\/recap\//, 'recap'],
	[/^lib\/meal-plan\//, 'mealplan'],

	[
		/^lib\/server\/(security|session|token-crypto|oauth|oauth-cimd|oauth-metadata|mobile-client)\.ts/,
		'auth'
	],
	[/^routes\/(api\/oauth|token|authorize|\.well-known)/, 'authroutes'],
	[/^lib\/auth-rules\.ts/, 'auth'],
	[/^lib\/server\/account-merge\.ts/, 'accountmerge'],
	[/^lib\/server\/(auth-|oidc|apple-|mobile-auth|account\.ts|local-auth\/)/, 'signin'],
	[/^routes\/api\/(auth)\//, 'signin/routes'],

	[/^lib\/server\/public-ip\.ts/, 'outbound'],
	[
		/^lib\/server\/(image-download|images|image-cleanup|upload)\.ts|^lib\/utils\/thumbnail/,
		'images'
	],
	[/^routes\/(api\/images|uploads)\//, 'images'],
	[/^lib\/server\/zip-file\.ts/, 'zipfile'],
	[
		/^lib\/server\/(openfoodfacts|openfoodfacts-labels|nutrient-extract)\.ts|^lib\/utils\/additives/,
		'openfoodfacts'
	],
	[/^lib\/server\/fooddata-central\.ts/, 'fooddata'],
	[/^lib\/server\/swiss-foods\/(client|store|mapping|http|index)\.ts/, 'swissfoods'],
	[/^lib\/server\/catalog\//, 'catalog'],

	[/^lib\/server\/preferences/, 'preferences'],
	[/^(lib\/server|routes\/api)\/goals/, 'goals'],
	[/^(lib\/server|routes\/api)\/day-properties/, 'dayproperties'],
	[/^lib\/server\/fasting|^routes\/api\/fasts/, 'fasting'],
	[/^(lib\/server|routes\/api)\/sleep/, 'sleep'],
	[/^(lib\/server|routes\/api)\/weight/, 'weight'],
	[/^(lib\/server|routes\/api)\/meal-types/, 'mealtypes'],
	[/^(lib\/server|routes\/api)\/reminders/, 'reminders'],

	[/^lib\/training\/preferences/, 'preferences'],
	[/^lib\/server\/training|^routes\/api\/training/, 'training'],

	[/^lib\/server\/(ownership|eaten-entries|exclusive)\.ts/, 'ownership'],
	[
		/^lib\/server\/(foods|food-cursor|favorites|usage|food-labels|food-merge|food-duplicates|food-bulk|recipes|recipe-macros|recipe-labels|entries)\.ts/,
		'foods'
	],
	[/^lib\/server\/swiss-foods\/adopt\.ts/, 'foods/adopt'],
	[/^routes\/api\/(foods\/package|foods\/import)/, 'foodpackage'],
	[/^routes\/api\/foods\/(enrichment|\[id\]\/enrich)/, 'enrichment'],
	[
		/^routes\/api\/(foods|recipes|entries|favorites|openfoodfacts|swiss-foods|catalog)\//,
		'foods/routes'
	],
	[/^lib\/server\/food-package\//, 'foodpackage'],
	[/^lib\/server\/food-enrichment\//, 'enrichment'],

	[
		/^lib\/server\/(supplements|supplement-unlog)\.ts|^lib\/utils\/supplement|^routes\/api\/supplements/,
		'supplements'
	],
	[/^lib\/server\/push\/|^routes\/api\/push/, 'push'],
	[/^lib\/server\/widgets\//, 'widgets'],
	[
		/^lib\/server\/(stats|analytics|eating-patterns|nutrient-gaps|nutrient-insights|nutrient-scoring)\.ts|^routes\/api\/(stats|analytics|maintenance)/,
		'stats'
	],
	[/^lib\/server\/recaps\.ts|^routes\/api\/recaps/, 'recaps'],
	[
		/^lib\/server\/(meal-plan|shopping|shopping-list)\.ts|^routes\/api\/(meal-plan|shopping)/,
		'planner'
	],
	[/^lib\/server\/(export|import)\.ts|^routes\/api\/account/, 'account'],

	[/^lib\/server\/claude\/chat\//, 'chat'],
	[/^routes\/api\/chat/, 'chat'],
	[/^lib\/server\/claude\/tasks\//, 'tasks'],
	[/^lib\/utils\/ai-tasks/, 'aitasks'],
	[/^lib\/server\/claude\//, 'claude'],
	[/^lib\/server\/admin\/|^routes\/api\/admin/, 'admin'],
	[/^lib\/server\/mcp\/|^lib\/mcp-connect/, 'mcp'],
	[/^routes\/api\/mcp/, 'mcp/routes'],
	[/^routes\/api\/health/, '.']
];

const transpiler = new Bun.Transpiler({ loader: 'ts' });
const walk = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]
	);
const find = (from: string, spec: string) => {
	const path = spec.startsWith('$lib/')
		? join(src, 'lib', spec.slice(5))
		: spec.startsWith('.')
			? resolve(dirname(from), spec)
			: undefined;
	if (!path) return undefined;
	return [path, `${path}.ts`, join(path, 'index.ts'), path.replace(/\.js$/, '.ts')].find(
		(p) => existsSync(p) && statSync(p).isFile()
	);
};
const needs = new Map<string, string[]>();
const visit = (file: string) => {
	if (needs.has(file)) return;
	needs.set(file, []);
	if (!file.endsWith('.ts')) return;
	const found = transpiler
		.scanImports(readFileSync(file, 'utf8'))
		.flatMap(({ path }) => find(file, path) ?? []);
	needs.set(file, found);
	found.forEach(visit);
};
visit(join(src, 'hooks.server.ts'));
walk(join(src, 'routes'))
	.filter((f) => f.endsWith('+server.ts'))
	.forEach(visit);

const packageOf = (file: string) => {
	const path = relative(src, file);
	const entry = map.find(([pattern]) => pattern.test(path));
	if (!entry) {
		console.error(`no package for ${path}`);
		process.exitCode = 1;
	}
	return entry?.[1] ?? '?';
};
const packages = new Map<
	string,
	{ files: string[]; lines: number; needs: Map<string, string[]> }
>();
for (const [file, imports] of needs) {
	const name = packageOf(file);
	if (name === '-') continue;
	const p = packages.get(name) ?? { files: [], lines: 0, needs: new Map() };
	packages.set(name, p);
	const lines = readFileSync(file, 'utf8').split('\n').length;
	p.files.push(`${relative(src, file)} (${lines})`);
	p.lines += lines;
	for (const other of imports) {
		const to = packageOf(other);
		if (to === name || to === '-') continue;
		p.needs.set(to, [
			...(p.needs.get(to) ?? []),
			`${relative(src, file)} -> ${relative(src, other)}`
		]);
	}
}

const wanted = process.argv[2];
if (wanted) {
	const p = packages.get(wanted);
	console.log(p ? p.files.sort().join('\n') : `no package ${wanted}`);
	if (p) console.log(`needs: ${[...p.needs.keys()].sort().join(' ')}`);
} else {
	for (const [name, p] of [...packages].sort()) {
		console.log(
			`${name.padEnd(16)} ${String(p.lines).padStart(6)}  ${[...p.needs.keys()].sort().join(' ')}`
		);
	}
}

/** Drops what needs nothing that is left, and then what nothing left needs. */
const circle = new Set(packages.keys());
const inside = (name: string) =>
	[...(packages.get(name)?.needs.keys() ?? [])].filter((n) => circle.has(n));
for (let size = -1; size !== circle.size;) {
	size = circle.size;
	for (const name of [...circle]) {
		if (inside(name).length === 0 || ![...circle].some((n) => inside(n).includes(name)))
			circle.delete(name);
	}
}
if (circle.size > 0) {
	process.exitCode = 1;
	console.error('These packages need each other:');
	for (const name of circle) {
		for (const to of inside(name)) {
			console.error(`${name} -> ${to}: ${packages.get(name)!.needs.get(to)!.join(', ')}`);
		}
	}
}
