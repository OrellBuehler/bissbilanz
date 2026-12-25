/**
 * Fails when docs/openapi.json breaks an app build the server still serves: it is compared with
 * the spec of every release from the lowest MIN_CLIENT_VERSIONS on, and the recorded writes of
 * those builds (tests/fixtures/shipped/writes.json) may only be added to. No label skips this:
 * raise MIN_CLIENT_VERSIONS first, so the affected builds ask for an update instead of failing.
 *
 * Usage: bun scripts/api/check-released.ts [base-ref]   (default: origin/main; needs Docker and tags)
 */
import { appendFileSync, copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { MIN_CLIENT_VERSIONS } from '../../src/lib/server/min-client-versions';
import { lostWrites, oldestServed, servedReleases, type ShippedWrite } from './released';

const SPEC = 'docs/openapi.json';
const WRITES = 'tests/fixtures/shipped/writes.json';
const BREAKING = 3;

type Change = { level: number; operation?: string; path?: string; text: string };

const baseRef = process.argv[2] ?? 'origin/main';
process.chdir((await $`git rev-parse --show-toplevel`.text()).trim());
const image = readFileSync('scripts/api/oasdiff-image.txt', 'utf8').trim();

const oldest = oldestServed(MIN_CLIENT_VERSIONS);
const releases = servedReleases((await $`git tag --list ${'v*'}`.text()).split('\n'), oldest);
if (releases.length === 0) {
	console.error(`No release tags from v${oldest} on. Run: git fetch origin --tags`);
	process.exit(1);
}

const releasesBySpec = Map.groupBy(
	await Promise.all(
		releases.map(async (tag) => ({
			tag,
			blob: (await $`git rev-parse ${`${tag}:${SPEC}`}`.text()).trim()
		}))
	),
	({ blob }) => blob
);

const work = mkdtempSync(join(tmpdir(), 'released-specs-'));
const broken = new Map<string, string[]>();
try {
	copyFileSync(SPEC, join(work, 'head.json'));
	const queue = [...releasesBySpec];
	const compareNext = async (): Promise<void> => {
		const next = queue.shift();
		if (!next) return;
		const [blob, tags] = next;
		await Bun.write(join(work, `${blob}.json`), await $`git cat-file blob ${blob}`.text());
		const changes: Change[] =
			(await $`docker run --rm -v ${work}:/w:ro ${image} breaking /w/${blob}.json /w/head.json --format json`.json()) ??
			[];
		for (const change of changes.filter(({ level }) => level >= BREAKING)) {
			const line = `${change.operation ?? ''} ${change.path ?? ''}: ${change.text}`;
			broken.set(line, [...(broken.get(line) ?? []), ...tags.map(({ tag }) => tag)]);
		}
		return compareNext();
	};
	await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, compareNext));
} finally {
	rmSync(work, { recursive: true });
}

const baseWrites = await $`git show ${`${baseRef}:${WRITES}`}`.quiet().nothrow();
const lost =
	baseWrites.exitCode === 0
		? lostWrites(
				(baseWrites.json() as { cases: ShippedWrite[] }).cases,
				(JSON.parse(readFileSync(WRITES, 'utf8')) as { cases: ShippedWrite[] }).cases,
				MIN_CLIENT_VERSIONS
			)
		: [];

const problems = [
	...[...broken].map(([line, tags]) => {
		const sorted = servedReleases(tags, oldest);
		return `${line} (breaks ${sorted.length} releases, ${sorted[0]} to ${sorted.at(-1)})`;
	}),
	...lost.map(({ name, client }) => `${WRITES}: "${name}" of ${client} was edited or removed`)
];
const summary =
	problems.length === 0
		? `Every release from ${releases[0]} to ${releases.at(-1)} works with this API (${releases.length} releases).`
		: problems.join('\n');
if (process.env.GITHUB_STEP_SUMMARY) {
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Released app builds\n\n${summary}\n`);
}
console.log(summary);
if (problems.length > 0) {
	console.error(`
App builds that are still served would break against this API. Keep the old shape beside the new
one, or raise MIN_CLIENT_VERSIONS (src/lib/server/min-client-versions.ts) for every platform past
the affected releases first, so those builds ask for an update. See docs/api-stability.md.`);
	process.exit(1);
}
