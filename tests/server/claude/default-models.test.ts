import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../../helpers/mock-db';

const h = vi.hoisted(() => ({ config: { model: 'claude-sonnet-5-5' } }));
const { db, queueResults, reset, getCalls } = createMockDB();

vi.mock('$lib/server/claude/config', () => ({ claudeConfig: () => h.config }));

const { getDefaultModels, setDefaultModels } = await import('$lib/server/claude/default-models');

const GPT = 'openrouter:openai/gpt-5-mini';
const actor = { userId: 'admin-1', label: 'admin@example.com' };
const argsOf = (method: string) =>
	getCalls()
		.filter((call) => call.method === method)
		.map((call) => call.args[0]);

beforeEach(() => reset());

describe('getDefaultModels', () => {
	test.each([
		['nothing stored', []],
		['the empty seed row', [{ value: [] }]],
		['a value that is no list', [{ value: { enabled: true } }]]
	])('is CLAUDE_MODEL with %s', async (_name, rows) => {
		queueResults([rows]);
		expect(await getDefaultModels(db as never)).toEqual(['claude-sonnet-5-5']);
	});

	test('is the stored list in its order, without broken items', async () => {
		queueResults([[{ value: [GPT, '', 7, 'claude-opus-5-6'] }]]);
		expect(await getDefaultModels(db as never)).toEqual([GPT, 'claude-opus-5-6']);
	});
});

describe('setDefaultModels', () => {
	test('stores the list once per model and audits before and after', async () => {
		queueResults([[], [{ value: [] }], [{ enabled: true }]]);
		const result = await setDefaultModels(db as never, actor, ['claude-opus-5-6', GPT, GPT]);
		expect(result).toEqual({ changed: true });
		expect(argsOf('for')).toEqual(['update', 'share']);
		expect(argsOf('set')).toEqual([
			expect.objectContaining({ value: ['claude-opus-5-6', GPT], updatedBy: 'admin-1' })
		]);
		expect(argsOf('values').at(-1)).toMatchObject({
			action: 'settings.claude_models',
			targetUserId: null,
			before: { models: ['claude-sonnet-5-5'] },
			after: { models: ['claude-opus-5-6', GPT] }
		});
	});

	test('the same list writes nothing', async () => {
		queueResults([[], [{ value: [GPT] }]]);
		expect(await setDefaultModels(db as never, actor, [GPT])).toEqual({ changed: false });
		expect(argsOf('set')).toEqual([]);
		expect(argsOf('values')).toHaveLength(1);
	});

	test('refuses a model that is not enabled, but keeps one already in the list', async () => {
		queueResults([[], [{ value: [] }], [{ enabled: false }]]);
		await expect(setDefaultModels(db as never, actor, [GPT])).rejects.toMatchObject({
			status: 400,
			message: 'Unknown model'
		});
		expect(argsOf('set')).toEqual([]);

		reset();
		queueResults([[], [{ value: [GPT] }]]);
		expect(await setDefaultModels(db as never, actor, ['claude-opus-5-6', GPT])).toEqual({
			changed: true
		});
		expect(argsOf('for')).toEqual(['update']);
	});
});
