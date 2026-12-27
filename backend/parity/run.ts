/**
 * Compares the Go server with the TypeScript server it replaces.
 *
 *   bun backend/parity/run.ts [filter …]
 *
 * Both servers run on their own copy of one database. Every scenario sends the same
 * requests to both and compares status, headers and body byte by byte, then every row
 * the scenario's users own. A filter is a regular expression on "file: name".
 *
 *   --coverage[=regex]   list endpoints and documented statuses no scenario covered
 *   --ts-only            run the TypeScript server on both sides (checks the scenarios)
 *   --keep               keep the databases and logs
 *   --jobs=N             scenarios at a time (default 4)
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { SIDES, WORK_DIR, type Side } from './lib/config';
import { Coverage } from './lib/coverage';
import { DatabasePair } from './lib/database';
import { Scenario, loadScenarios, type Definition, type Env } from './lib/scenario';
import { Server, buildGoServer, prepareTsServer, type Profile } from './lib/servers';
import { Upstream } from './lib/upstream';
import { registerDefaults } from './lib/upstream-defaults';

const args = process.argv.slice(2);
const flag = (name: string) => {
	const found = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
	return found === undefined ? undefined : (found.split('=')[1] ?? '');
};
const filters = args.filter((a) => !a.startsWith('--')).map((a) => new RegExp(a, 'i'));
const tsOnly = flag('ts-only') !== undefined;
const keep = flag('keep') !== undefined;
const jobs = Number(flag('jobs') || 4);

const startedAt = Date.now();
const all = await loadScenarios();
const selected = all.filter(
	(d) => filters.length === 0 || filters.some((f) => f.test(`${d.file}: ${d.name}`))
);
if (selected.length === 0) {
	console.error('no scenario matches');
	process.exit(2);
}

prepareTsServer();
if (!tsOnly) buildGoServer();

const run = `${process.pid}_${startedAt.toString(36)}`;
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
const memory: string[] = [];

const attempt = async (env: Env, item: Definition) => {
	const diffs = await new Scenario(env, item).execute();
	if (diffs.length === 0) return;
	// Clock edges (a second or a day rolling over between two requests) are gone the second time.
	const again = await new Scenario(env, item).execute();
	const title = `${item.file}: ${item.name}`;
	if (again.length === 0) {
		flaky.push(`${title}\n  ${diffs[0]}`);
		return;
	}
	failed++;
	console.log(`✗ ${title}`);
	for (const diff of again.slice(0, 15)) console.log(`  ${diff}`);
	if (again.length > 15) console.log(`  … ${again.length - 15} more`);
};

const runGroup = async ({ profile, items }: { profile: Profile; items: Definition[] }) => {
	const db = await DatabasePair.create(`${run}_${profile.name.replace(/\W/g, '_').toLowerCase()}`);
	const upstream = await Upstream.start();
	registerDefaults(upstream);
	const servers = {} as Record<Side, Server>;
	const began = Date.now();
	try {
		const started = await Promise.allSettled(
			SIDES.map(async (side) => {
				servers[side] = await Server.start(
					tsOnly ? 'ts' : side,
					run + (tsOnly ? `-${side}` : ''),
					db.names[side],
					upstream,
					profile
				);
			})
		);
		for (const result of started) if (result.status === 'rejected') throw result.reason;
		const env: Env = { db, servers, upstream, coverage, profile, startedAt: began };
		const queue = items.filter((item) => !item.serial);
		await Promise.all(
			Array.from({ length: jobs }, async () => {
				for (let item = queue.shift(); item; item = queue.shift()) await attempt(env, item);
			})
		);
		for (const item of items.filter((i) => i.serial)) await attempt(env, item);
		memory.push(`${profile.name}: ts ${servers.ts.memory()} MB, go ${servers.go.memory()} MB`);
	} finally {
		for (const side of SIDES) servers[side]?.stop();
		upstream.close();
		if (!keep) await db.close();
	}
};

for (const group of groups.values()) await runGroup(group);

for (const entry of flaky) console.log(`~ passed on the second try: ${entry}`);
if (flag('coverage') !== undefined) {
	const { missing, partial, operations } = coverage.gaps(
		flag('coverage') ? new RegExp(flag('coverage')!) : undefined
	);
	console.log(
		`\ncoverage: ${missing.length} of ${operations} operations without a successful answer`
	);
	for (const line of missing) console.log(`  ${line}`);
	console.log('documented statuses never compared:');
	for (const line of partial) console.log(`  ${line}`);
}
console.log(
	`\n${selected.length - failed} of ${selected.length} scenarios identical, ${((Date.now() - startedAt) / 1000).toFixed(1)} s; memory ${memory.join('; ')}`
);
if (!keep) rmSync(join(WORK_DIR, 'runs', run), { recursive: true, force: true });
else console.log(`kept: databases parity_${run}_*, logs ${join(WORK_DIR, 'runs', run)}`);
process.exit(failed > 0 ? 1 : 0);
