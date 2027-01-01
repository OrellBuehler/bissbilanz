/**
 * Compares the Go server with the TypeScript server it replaces.
 *
 *   bun backend/parity/run.ts [filter …]
 *
 * Both servers run on their own copy of one database. Every scenario sends the same
 * requests to both and compares status, headers and body byte by byte, then every row
 * the scenario's users own. A filter is a part of "file: name"; `^`, `$` and `|` work.
 *
 *   --coverage[=pattern] list endpoints and documented statuses no scenario covered
 *   --lines=pattern      list the lines of the Go packages that neither the scenarios nor
 *                        the packages' unit tests have run
 *   --fuzz[=N]           instead of the scenarios, N random sequences of requests per area
 *                        (default 20); a filter is then matched with "METHOD /api/path"
 *   --seed=N             where the random numbers start; a failure names its seed
 *   --ts-only            run the TypeScript server on both sides (checks the scenarios)
 *   --one-connection     give the Go server a single database connection: code that wants a
 *                        second one inside a transaction then hangs, as it would under load
 *   --keep               keep the databases and logs
 *   --jobs=N             scenarios at a time (default 4)
 */
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { SIDES, WORK_DIR, type Side } from './lib/config';
import { Coverage } from './lib/coverage';
import { DatabasePair, dropAbandoned } from './lib/database';
import { UUID } from './lib/ids';
import { fuzzScenarios } from './lib/fuzz';
import { clearLines, untouchedLines } from './lib/lines';
import { parsePattern } from './lib/pattern';
import { Known, Normalizer } from './lib/normalize';
import { Scenario, loadScenarios, type Definition, type Env } from './lib/scenario';
import { Server, buildGoServer, oneConnection, type Profile } from './lib/servers';
import { tsBuild } from './lib/ts-build';
import { Upstream } from './lib/upstream';
import { registerDefaults } from './lib/upstream-defaults';

const args = process.argv.slice(2);
const flag = (name: string) => {
	const found = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
	return found === undefined ? undefined : (found.split('=')[1] ?? '');
};
const filters = args.filter((a) => !a.startsWith('--')).map(parsePattern);
const tsOnly = flag('ts-only') !== undefined;
const keep = flag('keep') !== undefined;
if (flag('one-connection') !== undefined) oneConnection.add('go');
const jobs = Number(flag('jobs') || 4);

const startedAt = Date.now();
const fuzz = flag('fuzz');
const selected =
	fuzz !== undefined
		? fuzzScenarios(filters[0], Number(fuzz || 20), Number(flag('seed') ?? startedAt % 1_000_000))
		: (await loadScenarios()).filter(
				(d) => filters.length === 0 || filters.some((f) => f.test(`${d.file}: ${d.name}`))
			);
if (selected.length === 0) {
	console.error('no scenario matches');
	process.exit(2);
}

tsBuild();
const lines = flag('lines');
if (lines !== undefined) clearLines();
if (!tsOnly) buildGoServer(lines !== undefined);

await dropAbandoned();
const run = `${keep ? 'kept_' : ''}${process.pid}_${startedAt.toString(36)}`;
const coverage = new Coverage();
const groups = new Map<string, { profile: Profile; items: Definition[] }>();
for (const item of selected) {
	const profile = item.profile ?? { name: 'default' };
	const group = groups.get(profile.name) ?? { profile, items: [] };
	group.items.push(item);
	groups.set(profile.name, group);
}

let failed = 0;
const flaky: string[] = [];
const reordered: string[] = [];
const memory: string[] = [];

/**
 * Queries without an order give the same rows in another one now and then, on either side, and
 * work in the background falls into the time of this request or the next. Rows written within one
 * millisecond are ordered by their random ids, so a list of them can need several tries to match.
 */
const LOOSE_ATTEMPTS = 10;

const attempt = async (env: Env, item: Definition) => {
	const title = `${item.file}: ${item.name}`;
	const first = new Scenario(env, item);
	const diffs = await first.execute();
	if (diffs.length === 0) return;
	const before = [...first.users];
	// A difference that comes and goes is one too; the second run only tells which kind it is.
	let again = new Scenario(env, item);
	await again.execute();
	for (let i = 2; i < LOOSE_ATTEMPTS && first.startsLoosely && again.startsLoosely; i++) {
		before.push(...again.users);
		again = new Scenario(env, item);
		await again.execute();
	}
	if (again.diffs.length === 0) {
		// Their rows would turn up once more when everything is compared at the end.
		for (const table of ['food_entries', 'planned_meals', 'supplements', 'recipes']) {
			await env.db.both(`DELETE FROM ${table} WHERE user_id = ANY($1)`, [before]);
		}
		await env.db.both('DELETE FROM users WHERE id = ANY($1)', [before]);
		if (first.startsLoosely) {
			reordered.push(`${title}\n  ${diffs[0]}`);
		} else {
			flaky.push(`${title}\n  ${diffs[0]}`);
			failed++;
		}
		return;
	}
	failed++;
	console.log(`✗ ${title}`);
	for (const diff of again.diffs.slice(0, 15)) console.log(`  ${diff}`);
	if (again.diffs.length > 15) console.log(`  … ${again.diffs.length - 15} more`);
};

/** What no scenario looks at: other people's rows, tables without an owner, files, stray calls. */
const compareWhole = async (env: Env, group: string) => {
	const found: string[] = [];
	const compare = (what: string, ts: string[], go: string[]) => {
		const count = (list: string[]) => {
			const counts = new Map<string, number>();
			for (const item of list) counts.set(item, (counts.get(item) ?? 0) + 1);
			return counts;
		};
		const [left, right] = [count(ts), count(go)];
		for (const key of new Set([...left.keys(), ...right.keys()])) {
			const [a, b] = [left.get(key) ?? 0, right.get(key) ?? 0];
			if (a !== b) found.push(`${what}: ts ${a} times, go ${b} times: ${key.slice(0, 500)}`);
		}
	};
	const rows = await Promise.all(SIDES.map((side) => env.db.everyRow(side)));
	const normalizer = new Normalizer([startedAt], env.shift, env.known);
	compare('row', normalizer.blindRows(rows[0]), normalizer.blindRows(rows[1]));
	const files = SIDES.map((side) =>
		readdirSync(env.servers[side].uploads).map((name) => name.replace(UUID, '<id>'))
	);
	compare('upload', files[0], files[1]);
	const calls = SIDES.map((side) =>
		env.stray.filter((c) => c.side === side).map((c) => `${c.method} ${c.host}${c.path}`)
	);
	compare('call outside a serial scenario', calls[0], calls[1]);
	if (found.length === 0) return;
	failed++;
	console.log(`✗ after all scenarios of the group "${group}"`);
	for (const diff of found.slice(0, 15)) console.log(`  ${diff}`);
	if (found.length > 15) console.log(`  … ${found.length - 15} more`);
};

const runGroup = async ({ profile, items }: { profile: Profile; items: Definition[] }) => {
	const db = await DatabasePair.create(`${run}_${profile.name.replace(/\W/g, '_').toLowerCase()}`);
	const upstream = await Upstream.start();
	registerDefaults(upstream);
	const servers = {} as Record<Side, Server>;
	const shift = profile.now ? Date.parse(profile.now) - Date.now() : 0;
	try {
		const started = await Promise.allSettled(
			SIDES.map(async (side) => {
				servers[side] = await Server.start(
					tsOnly ? 'ts' : side,
					run + (tsOnly ? `-${side}` : ''),
					db.names[side],
					upstream,
					profile,
					shift
				);
			})
		);
		for (const result of started) if (result.status === 'rejected') throw result.reason;
		const known = new Known();
		const env: Env = {
			db,
			servers,
			upstream,
			coverage,
			profile,
			shift,
			known,
			stray: []
		};
		const queue = items.filter((item) => !item.serial);
		await Promise.all(
			Array.from({ length: jobs }, async () => {
				for (let item = queue.shift(); item; item = queue.shift()) await attempt(env, item);
			})
		);
		env.stray.push(...upstream.calls);
		for (const item of items.filter((i) => i.serial)) await attempt(env, item);
		await compareWhole(env, profile.name);
		memory.push(`${profile.name}: ts ${servers.ts.memory()} MB, go ${servers.go.memory()} MB`);
	} finally {
		await Promise.all(SIDES.map((side) => servers[side]?.stop()));
		upstream.close();
		await db.close(keep);
	}
};

const waiting = [...groups.values()];
await Promise.all(
	Array.from({ length: 3 }, async () => {
		for (let group = waiting.shift(); group; group = waiting.shift()) await runGroup(group);
	})
);

for (const entry of flaky) console.log(`✗ sometimes different: ${entry}`);
for (const entry of reordered)
	console.log(`~ the same rows in another order or a moment later, once: ${entry}`);
if (coverage.orders.size > 0) {
	console.log('the same rows in another order (fine only where ids or times decide the order):');
	for (const [key, count] of coverage.orders) console.log(`  ${key}: ${count}`);
}
if (flag('coverage') !== undefined) {
	const { missing, partial, operations } = coverage.gaps(
		flag('coverage') ? parsePattern(flag('coverage')!) : undefined
	);
	console.log(
		`\ncoverage: ${missing.length} of ${operations} operations without a successful answer`
	);
	for (const line of missing) console.log(`  ${line}`);
	console.log('documented statuses never compared:');
	for (const line of partial) console.log(`  ${line}`);
}
if (lines !== undefined) {
	console.log('\nlines run:');
	for (const line of untouchedLines(parsePattern(lines))) console.log(`  ${line}`);
}
console.log(
	`\n${selected.length - failed} of ${selected.length} scenarios identical, ${((Date.now() - startedAt) / 1000).toFixed(1)} s; memory ${memory.join('; ')}`
);
if (!keep) rmSync(join(WORK_DIR, 'runs', run), { recursive: true, force: true });
else console.log(`kept: databases parity_${run}_*, logs ${join(WORK_DIR, 'runs', run)}`);
process.exit(failed > 0 ? 1 : 0);
