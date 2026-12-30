import { beforeEach, describe, expect, test } from 'vitest';
import { setChatMaxOutputTokens } from '$lib/server/claude/settings';
import { createMockDB } from '../../helpers/mock-db';

const { db, queueResults, reset, getCalls } = createMockDB();
const actor = { userId: 'admin-1', label: 'admin@example.com' };
const argsOf = (method: string) =>
	getCalls()
		.filter((call) => call.method === method)
		.map((call) => call.args[0]);

beforeEach(() => reset());

describe('setChatMaxOutputTokens', () => {
	test.each([
		['the default', 0, 64_000],
		['another value', 32_000, 32_000]
	])('replaces %s and audits before and after', async (_name, stored, before) => {
		queueResults([[], [{ value: stored }]]);
		await setChatMaxOutputTokens(db as never, actor, 128_000);
		expect(argsOf('for')).toEqual(['update']);
		expect(argsOf('set')).toEqual([
			expect.objectContaining({ value: 128_000, updatedBy: 'admin-1' })
		]);
		expect(argsOf('values').at(-1)).toMatchObject({
			action: 'settings.claude_models',
			targetUserId: null,
			before: { chatMaxOutputTokens: before },
			after: { chatMaxOutputTokens: 128_000 }
		});
	});

	test('the same value writes nothing', async () => {
		queueResults([[], [{ value: 32_000 }]]);
		await setChatMaxOutputTokens(db as never, actor, 32_000);
		expect(argsOf('set')).toEqual([]);
		expect(argsOf('values')).toHaveLength(1);
	});
});
