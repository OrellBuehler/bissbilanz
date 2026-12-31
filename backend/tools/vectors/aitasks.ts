// Run from the repository root, with the PostgreSQL of the comparison runs up
// (or PARITY_DATABASE_URL pointing at one):
//   bun --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/aitasks.ts
//
// The store functions of the AI task queue that no tool and no route of the
// comparison reaches: what they answer and the rows and files they leave behind.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { write } from './lib';

const ADMIN_URL =
	process.env.PARITY_DATABASE_URL ?? 'postgres://parity:parity@localhost:55432/parity';
const DATABASE = `aitasks_vectors_${process.pid}`;
const ROOT = join(import.meta.dir, '../../..');
const UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'aitasks-'));
Object.assign(process.env, {
	DATABASE_URL: ADMIN_URL.replace(/\/[^/]*$/, `/${DATABASE}`),
	SESSION_SECRET: 'vectors-session-secret-0123456789abcdef',
	UPLOAD_DIR
});

const USER = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const NOBODY = '00000000-0000-4000-8000-000000000009';
const photo = (n: number) => `/uploads/aa${n}.webp`;
const PHOTOS = Array.from({ length: 12 }, (_, i) => i);

const SEED = [
	`insert into users (id, email, name) values ('${USER}', 'a@example.com', 'A'), ('${OTHER}', 'b@example.com', 'B')`,
	`insert into custom_meal_types (user_id, name, sort_order) values ('${USER}', 'Zvieri', 1)`,
	`insert into user_preferences (user_id, time_zone) values ('${USER}', 'Pacific/Kiritimati')`,
	`insert into uploads (filename, user_id) values ${PHOTOS.map((n) => `('aa${n}.webp', '${n === 2 ? OTHER : USER}')`).join(', ')}`,
	...[
		['10', 'completed', 31, photo(8)],
		['11', 'dismissed', 31, photo(9)],
		['12', 'completed', 29, photo(10)],
		['13', 'pending', 40, photo(11)],
		['14', 'completed', 40, null],
		['15', 'completed', 40, null]
	].map(
		([n, status, days, url]) =>
			`insert into ai_tasks (id, user_id, status, description, photo_urls, date, created_at, updated_at) values ('00000000-0000-4000-8000-0000000000${n}', '${USER}', '${status}', 'old ${n}', ${url ? `'{${url}}'` : 'null'}, '2026-01-01', now() - interval '${days} days' - interval '${n} seconds', now() - interval '${days} days')`
	),
	`insert into claude_task_messages (task_id, user_id, role, text, created_at) values
		('00000000-0000-4000-8000-000000000014', '${USER}', 'user', 'x', now() - interval '29 days'),
		('00000000-0000-4000-8000-000000000015', '${USER}', 'user', 'x', now() - interval '31 days')`
];

type Step = { op: string; user?: string; args: unknown[] };

// "$n" is the id of the task step n made, "TODAY" the day in the user's zone.
const STEPS: Step[] = [
	{ op: 'create', args: [{ date: 'x', description: 'a' }] },
	{ op: 'create', args: [{ date: '2020-01-01' }] },
	{ op: 'create', args: [{ date: '2020-01-01', photoUrls: [] }] },
	{ op: 'create', args: [{ date: '2020-01-01', description: 'a' }] },
	{ op: 'create', args: [{ date: 'TODAY', description: 'today', mealType: 'breakfast' }] },
	{
		op: 'create',
		args: [
			{
				date: '2020-01-01',
				eatenAt: '2020-01-01T12:00:00.5+02:00',
				photoUrl: photo(1),
				photoUrls: [photo(0), photo(1), photo(2)],
				source: 'ios'
			}
		]
	},
	{ op: 'create', args: [{ date: 'TODAY', description: 'b', mealType: 'Nope' }] },
	{ op: 'create', args: [{ date: 'TODAY', description: 'b', mealType: 'Zvieri', eatenAt: null }] },
	{
		op: 'create',
		args: [{ date: '2020-01-01', photoUrl: photo(3), photoUrls: PHOTOS.slice(2).map(photo) }]
	},
	{
		op: 'create',
		args: [{ date: '2020-01-01', photoUrl: photo(3), photoUrls: null, description: null }]
	},
	{ op: 'update', args: ['$5', { photoUrls: [photo(0), photo(5)] }] },
	{ op: 'update', args: ['$5', { photoUrls: [] }] },
	{ op: 'update', args: ['$5', { description: 'x', mealType: 'Nope' }] },
	{ op: 'update', args: ['$5', { mealType: null, eatenAt: null, acknowledged: true }] },
	{ op: 'update', args: ['$5', { acknowledged: false, eatenAt: '2020-01-02T00:00:00Z' }] },
	{ op: 'update', args: ['$4', { status: 'completed', acknowledged: false }] },
	{ op: 'update', args: ['$9', { status: 'dismissed' }] },
	{ op: 'update', args: ['$9', { status: 'dismissed', processedBy: 'on_device' }] },
	{ op: 'update', args: ['$7', {}] },
	{ op: 'update', args: [NOBODY, { description: 'x' }] },
	{ op: 'update', args: ['nope', { photoUrls: [] }] },
	{ op: 'acknowledge', args: [[]] },
	{ op: 'acknowledge', args: [['$3', NOBODY]] },
	{ op: 'acknowledge', args: [['$3']], user: OTHER },
	{
		op: 'completeBy',
		args: ['$7', { resultSummary: 's', entryIds: ['e1', 'e,2'], processedBy: 'claude' }]
	},
	{ op: 'completeBy', args: ['$7', { resultSummary: 't', entryIds: [], processedBy: 'claude' }] },
	{ op: 'dismiss', args: ['$7', 'late', 'claude', { onlyIfPending: true }] },
	{ op: 'dismiss', args: ['$8', 'why', 'claude', { onlyIfPending: true, createdEntryIds: [] }] },
	{ op: 'dismiss', args: ['$7', 'again', 'on_device', { createdEntryIds: ['e3'] }] },
	{ op: 'update', args: ['$3', { status: 'dismissed', processedBy: 'assistant' }] },
	{ op: 'acknowledge', args: [null] },
	{ op: 'list', args: [{}] },
	{ op: 'list', args: [{ acknowledged: true, limit: 2, offset: 1 }] },
	{ op: 'list', args: [{ acknowledged: false, status: 'pending' }] },
	{ op: 'delete', args: ['$5'], user: OTHER },
	{ op: 'delete', args: ['$5'] },
	{ op: 'delete', args: ['$5'] },
	{ op: 'delete', args: ['$8'] },
	{ op: 'cleanup', args: [] }
];

const admin = postgres(ADMIN_URL, { onnotice: () => {} });
await admin.unsafe(`CREATE DATABASE "${DATABASE}"`);
const sql = postgres(process.env.DATABASE_URL!, { onnotice: () => {}, max: 1 });
await migrate(drizzle(sql), { migrationsFolder: join(ROOT, 'drizzle') });
for (const statement of SEED) await sql.unsafe(statement);
mkdirSync(UPLOAD_DIR, { recursive: true });
for (const n of PHOTOS) writeFileSync(join(UPLOAD_DIR, `aa${n}.webp`), 'x');

const store = await import('../../../src/lib/server/ai-tasks');
const { todayInTimeZone } = await import('../../../src/lib/utils/dates');
const today = todayInTimeZone('Pacific/Kiritimati');

const ids: string[] = [];
const resolve = (value: unknown): any =>
	JSON.parse(
		JSON.stringify(value).replace(/"\$(\d+)"|"TODAY"/g, (_, n) =>
			JSON.stringify(n === undefined ? today : (ids[Number(n)] ?? NOBODY))
		)
	);

// Made ids and times of the run would change with every recording.
const made = new Map<string, string>();
const stable = (value: unknown) =>
	JSON.parse(
		JSON.stringify(value ?? null)
			.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (id) => {
				if (id.startsWith('00000000-')) return id;
				if (!made.has(id)) made.set(id, `<id${made.size}>`);
				return made.get(id)!;
			})
			.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|\+00:00)/g, (at) => {
				const age = Date.now() - Date.parse(at);
				const days = Math.round(age / 86_400_000);
				return days < 1000 && Math.abs(age - days * 86_400_000) < 600_000
					? `<${days} days ago>`
					: at;
			})
			.replaceAll(`"${today}"`, '"TODAY"')
	);

const failure = (error: Error & { status?: number; issues?: unknown }) =>
	error.issues ? 'invalid' : error.status ? error.message : 'failed';

const run = async ({ op, args, user = USER }: Step): Promise<unknown> => {
	const [a, b, c, d] = resolve(args);
	const written = (r: any) =>
		r.success ? (r.data ? store.serializeAiTask(r.data) : null) : failure(r.error);
	switch (op) {
		case 'create':
			return written(await store.createAiTask(user, a));
		case 'update':
			return written(await store.updateAiTask(user, a, b));
		case 'dismiss':
			return written(await store.dismissAiTaskByAgent(user, a, b, c, d));
		case 'completeBy': {
			const { getDB } = await import('../../../src/lib/server/db');
			const task = await store.completeAiTaskBy(getDB(), user, a, b);
			return task ? store.serializeAiTask(task) : null;
		}
		case 'acknowledge':
			return store.acknowledgeAiTasks(user, a ?? undefined);
		case 'list': {
			const { tasks, total } = await store.listAiTasks(user, a);
			return { ids: tasks.map((t) => t.id), total };
		}
		case 'delete':
			return store.deleteAiTask(user, a);
		default:
			await store.cleanupAiTasks();
			return null;
	}
};

const steps = [];
for (const step of STEPS) {
	const result = await run(step);
	ids.push((result as { id?: string } | null)?.id ?? NOBODY);
	const [{ rows }] = await sql`select json_agg(t order by created_at) as rows from ai_tasks t`;
	steps.push({
		...step,
		result: stable(result),
		rows: stable(rows),
		files: readdirSync(UPLOAD_DIR).sort()
	});
}
write('aitasks', { steps: [{ seed: SEED, steps }] });

await sql.end();
await (await import('../../../src/lib/server/db')).closeDB?.();
await admin.unsafe(`DROP DATABASE "${DATABASE}" WITH (FORCE)`);
await admin.end();
rmSync(UPLOAD_DIR, { recursive: true, force: true });
process.exit(0);
