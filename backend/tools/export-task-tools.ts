// Writes the tool definitions of an AI task and of a correction to
// backend/internal/tasks, one set per combination, as their functions build them.
// Run from the repository root:
//   backend/tools/bun.sh --preload ./backend/tools/vectors/preload.ts backend/tools/export-task-tools.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '../..');
process.env.DATABASE_URL ??= 'postgres://user:password@127.0.0.1:1/unused';
process.env.SESSION_SECRET ??= 'x'.repeat(64);
process.env.PUBLIC_APP_URL ??= 'http://localhost:5173';

const tasks = join(root, 'src/lib/server/claude/tasks');
const { taskTools } = await import(join(tasks, 'tools.ts'));
const { correctionTools } = await import(join(tasks, 'correction-tools.ts'));

const sets: Record<string, unknown> = {};
for (const database of [false, true]) {
	for (const create of [false, true]) {
		sets[`task:${database}:${create}`] = taskTools(database, create);
		sets[`correction:${database}:${create}`] = correctionTools(database, create);
	}
}
const out = join(root, 'backend/internal/tasks');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'tools.json'), JSON.stringify(sets) + '\n');
process.exit(0);
