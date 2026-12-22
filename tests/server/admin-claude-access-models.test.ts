import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../helpers/mock-db';

const h = vi.hoisted(() => ({
	emit: vi.fn(),
	loadModelCatalog: vi.fn(async () => {}),
	defaults: undefined as string[] | undefined,
	config: { model: 'claude-sonnet-5-5', defaultUserBudgetUsd: 10, configured: true }
}));

const { db, queueResults, reset, getCalls } = createMockDB();

vi.mock('$lib/server/db', () => ({ getDB: () => db }));
vi.mock('$lib/server/claude/config', () => ({ claudeConfig: () => h.config }));
vi.mock('$lib/server/claude/default-models', () => ({
	getDefaultModels: async () => h.defaults ?? [h.config.model]
}));
vi.mock('$lib/server/claude/events', () => ({ emitClaudeAccessChanged: h.emit }));
vi.mock('$lib/server/claude/catalog', () => ({ loadModelCatalog: h.loadModelCatalog }));

const { updateClaudeAccess } = await import('$lib/server/admin/claude-access');
const cache = await import('$lib/server/claude/catalog-cache');
const { aiModels } = await import('$lib/server/schema');

const FLASH = 'openrouter:google/gemini-2.5-flash';
const actor = { userId: 'admin-1', label: 'admin@example.com' };

const accessRow = (overrides: Record<string, unknown> = {}) => ({
	id: 'access-1',
	userId: 'user-1',
	enabled: true,
	monthlyBudgetUsd: null,
	model: null,
	fallbackModels: [],
	taskModel: null,
	taskFallbackModels: [],
	grantedBy: null,
	grantedAt: new Date('2026-11-01T00:00:00Z'),
	note: null,
	createdAt: new Date('2026-11-01T00:00:00Z'),
	updatedAt: new Date('2026-11-01T00:00:00Z'),
	...overrides
});

const catalogEntry = (enabled = true) => ({
	id: FLASH,
	providerModel: 'google/gemini-2.5-flash',
	label: 'Google: Gemini 2.5 Flash',
	pricing: { input: 0.3, output: 2.5, cacheRead: 0.075, cacheWrite: 0.3833 },
	contextLength: 1_048_576,
	maxOutputTokens: 65_535,
	supportsTools: true,
	supportsImages: true,
	supportsReasoning: true,
	enabled
});

const sets = () => getCalls().filter((call) => call.method === 'set');
const valuesOf = () => getCalls().filter((call) => call.method === 'values');
const modelReads = () =>
	getCalls().filter((call) => call.method === 'from' && call.args[0] === aiModels);

beforeEach(() => {
	reset();
	h.emit.mockReset();
	h.loadModelCatalog.mockClear();
	cache.replaceCatalog([catalogEntry()]);
});

describe('updateClaudeAccess with catalog models', () => {
	test('assigns an enabled OpenRouter model after checking it under a lock', async () => {
		const updated = accessRow({ model: FLASH });
		queueResults([[{ id: 'user-1' }], [], [accessRow()], [{ enabled: true }], [updated], []]);
		const view = await updateClaudeAccess(db as never, actor, 'user-1', { model: FLASH });
		expect(modelReads()).toHaveLength(1);
		expect(getCalls().some((call) => call.method === 'for' && call.args[0] === 'share')).toBe(true);
		expect(sets()[0]!.args[0]).toMatchObject({ model: FLASH, taskModel: null });
		const audit = valuesOf().at(-1)!.args[0];
		expect(audit).toMatchObject({
			action: 'claude_access.update',
			before: { enabled: true, monthlyBudgetUsd: null, note: null, model: null },
			after: { enabled: true, monthlyBudgetUsd: null, note: null, model: FLASH }
		});
		expect(audit.after).not.toHaveProperty('taskModel');
		expect(view).toMatchObject({
			model: FLASH,
			effectiveModel: FLASH,
			taskModel: null,
			effectiveTaskModel: FLASH
		});
		expect(h.loadModelCatalog).toHaveBeenCalled();
		expect(h.emit).toHaveBeenCalledWith({ userId: 'user-1' });
	});

	test('refuses an OpenRouter model that is not in the catalog or disabled', async () => {
		queueResults([[{ id: 'user-1' }], [], [accessRow()], []]);
		await expect(
			updateClaudeAccess(db as never, actor, 'user-1', { model: FLASH })
		).rejects.toMatchObject({ status: 400, message: 'Unknown model' });
		queueResults([[{ id: 'user-1' }], [], [accessRow()], [{ enabled: false }]]);
		await expect(
			updateClaudeAccess(db as never, actor, 'user-1', { taskModel: FLASH })
		).rejects.toMatchObject({ status: 400 });
		expect(sets()).toHaveLength(0);
		expect(h.emit).not.toHaveBeenCalled();
	});

	test('sets and clears the task model and records it in the audit', async () => {
		queueResults([
			[{ id: 'user-1' }],
			[],
			[accessRow({ model: 'claude-opus-5-5' })],
			[{ enabled: true }],
			[accessRow({ model: 'claude-opus-5-5', taskModel: FLASH })],
			[]
		]);
		const view = await updateClaudeAccess(db as never, actor, 'user-1', { taskModel: FLASH });
		expect(view).toMatchObject({
			model: 'claude-opus-5-5',
			effectiveModel: 'claude-opus-5-5',
			taskModel: FLASH,
			effectiveTaskModel: FLASH
		});
		expect(valuesOf().at(-1)!.args[0].after).toMatchObject({ taskModel: FLASH });

		reset();
		queueResults([
			[{ id: 'user-1' }],
			[],
			[accessRow({ model: 'claude-opus-5-5', taskModel: FLASH })],
			[accessRow({ model: 'claude-opus-5-5' })],
			[]
		]);
		const cleared = await updateClaudeAccess(db as never, actor, 'user-1', { taskModel: null });
		expect(modelReads()).toHaveLength(0);
		expect(cleared).toMatchObject({ taskModel: null, effectiveTaskModel: 'claude-opus-5-5' });
		const audit = valuesOf().at(-1)!.args[0];
		expect(audit.before).toMatchObject({ taskModel: FLASH });
		expect(audit.after).not.toHaveProperty('taskModel');
	});

	test('an Anthropic model needs no catalog check, and an unchanged patch writes nothing', async () => {
		queueResults([
			[{ id: 'user-1' }],
			[],
			[accessRow()],
			[accessRow({ model: 'claude-haiku-5-5' })],
			[]
		]);
		await updateClaudeAccess(db as never, actor, 'user-1', { model: 'claude-haiku-5-5' });
		expect(modelReads()).toHaveLength(0);
		expect(h.loadModelCatalog).not.toHaveBeenCalled();

		reset();
		queueResults([[{ id: 'user-1' }], [], [accessRow({ taskModel: FLASH })]]);
		const view = await updateClaudeAccess(db as never, actor, 'user-1', { taskModel: FLASH });
		expect(sets()).toHaveLength(0);
		expect(view.taskModel).toBe(FLASH);
	});

	test('a disabled task model stays the task model: nothing outside its list runs', async () => {
		cache.replaceCatalog([catalogEntry(false)]);
		queueResults([
			[{ id: 'user-1' }],
			[],
			[accessRow({ model: 'claude-opus-5-5', taskModel: FLASH })]
		]);
		const view = await updateClaudeAccess(db as never, actor, 'user-1', { taskModel: FLASH });
		expect(view.effectiveTaskModel).toBe(FLASH);
	});

	describe('fallback models', () => {
		const patched = async (
			current: Record<string, unknown>,
			patch: Parameters<typeof updateClaudeAccess>[3],
			modelRows: unknown[][] = []
		) => {
			reset();
			queueResults([[{ id: 'user-1' }], [], [accessRow(current)], ...modelRows, [accessRow()], []]);
			await updateClaudeAccess(db as never, actor, 'user-1', patch);
			return { set: sets()[0]?.args[0], audit: valuesOf().at(-1)?.args[0] };
		};

		test('stores the order, without repeats and without the first model', async () => {
			const { set, audit } = await patched(
				{},
				{
					model: 'claude-opus-5-5',
					fallbackModels: [FLASH, 'claude-opus-5-5', FLASH, 'claude-haiku-5-5']
				},
				[[{ enabled: true }]]
			);
			expect(set).toMatchObject({
				model: 'claude-opus-5-5',
				fallbackModels: [FLASH, 'claude-haiku-5-5'],
				taskModel: null,
				taskFallbackModels: []
			});
			expect(audit.before).not.toHaveProperty('fallbackModels');
			expect(audit.after).toMatchObject({ fallbackModels: [FLASH, 'claude-haiku-5-5'] });
			expect(modelReads()).toHaveLength(1);
		});

		test('a new order alone is a change', async () => {
			const { set } = await patched(
				{ model: 'claude-opus-5-5', fallbackModels: [FLASH, 'claude-haiku-5-5'] },
				{ fallbackModels: ['claude-haiku-5-5', FLASH] }
			);
			expect(set.fallbackModels).toEqual(['claude-haiku-5-5', FLASH]);
			expect(modelReads()).toHaveLength(0);
		});

		test('keeps the fallbacks when only the first model changes, minus the new first', async () => {
			const { set } = await patched(
				{ model: 'claude-opus-5-5', fallbackModels: [FLASH, 'claude-haiku-5-5'] },
				{ model: 'claude-haiku-5-5' }
			);
			expect(set).toMatchObject({ model: 'claude-haiku-5-5', fallbackModels: [FLASH] });
		});

		test('clearing the first model clears its fallbacks only', async () => {
			const { set } = await patched(
				{
					model: 'claude-opus-5-5',
					fallbackModels: [FLASH],
					taskModel: 'claude-haiku-5-5',
					taskFallbackModels: [FLASH]
				},
				{ model: null }
			);
			expect(set).toMatchObject({
				model: null,
				fallbackModels: [],
				taskModel: 'claude-haiku-5-5',
				taskFallbackModels: [FLASH]
			});
		});

		test('needs a first model, and every new fallback has to be in the catalog', async () => {
			await expect(patched({}, { taskFallbackModels: [FLASH] })).rejects.toMatchObject({
				status: 400,
				message: 'Fallback models need a first model'
			});
			await expect(
				patched({ model: 'claude-opus-5-5' }, { fallbackModels: [FLASH] }, [[{ enabled: false }]])
			).rejects.toMatchObject({ status: 400, message: 'Unknown model' });
			expect(sets()).toHaveLength(0);
		});
	});
});
