// Run from the repository root:
//   backend/tools/bun.sh --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/mealtypes.ts
import { mock } from 'bun:test';
import { write } from './lib';

// renameMealType has no route yet: what its schema lets through is what it writes first.
let written: unknown;
const rows = { where: async () => [{ name: 'Old' }] };
const tx = {
	select: () => ({ from: () => rows }),
	update: () => ({
		set: (data: unknown) => {
			written ??= data;
			return { where: () => Object.assign(Promise.resolve([]), { returning: async () => [{}] }) };
		}
	})
};
mock.module('../../../src/lib/server/db.ts', () => ({
	getDB: () => ({ transaction: (run: (t: unknown) => unknown) => run(tx) })
}));
const { renameMealType } = await import('../../../src/lib/server/meal-types');

const payloads = [
	null,
	[],
	'x',
	1,
	{},
	{ other: 1 },
	{ sortOrder: 0 },
	{ sortOrder: -1 },
	{ sortOrder: 1.5 },
	{ sortOrder: '1' },
	{ sortOrder: null },
	{ name: null },
	{ name: 5 },
	{ name: '' },
	{ name: 'x'.repeat(51) },
	{ name: 'x'.repeat(50) },
	{ name: '🥨'.repeat(26) },
	{ name: ' ' },
	{ name: 'Brunch' },
	{ name: 'Brunch', sortOrder: 3 },
	{ sortOrder: 3, name: 'Brunch', userId: 'someone' },
	{ name: '', sortOrder: -1 },
	{ name: 'x', sortOrder: '1' },
	{ name: 'x', sortOrder: null }
];

const rename = [];
for (const payload of payloads) {
	written = undefined;
	const answer: any = await renameMealType('user', 'id', payload);
	rename.push({
		args: [payload],
		result: answer.success ? { data: written } : { issues: answer.error.format() }
	});
}
write('mealtypes', { rename });
