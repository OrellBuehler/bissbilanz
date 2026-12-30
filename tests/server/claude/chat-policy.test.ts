import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, test, vi } from 'vitest';

vi.mock('$lib/server/claude/config', () => ({
	claudeConfig: () => ({ model: 'claude-opus-5-5', maxWebSearches: 8, maxWebFetches: 5 }),
	claudeApiKey: () => 'key',
	isClaudeConfigured: () => true
}));

const {
	CHAT_TOOL_POLICY,
	DAY_DETAIL_FIELDS,
	FOOD_NUTRITION_FIELDS,
	approvalsFor,
	chatToolPolicy,
	needsConfirmation,
	possibleChanges
} = await import('$lib/server/claude/chat/policy');
const { listMcpTools, chatToolDefinitions, hasToolSchema, parseToolInput } =
	await import('$lib/server/claude/chat/tools');
const { FIELD_PREVIEW_BUILDERS, PREVIEW_BUILDERS, PREVIEW_SCHEMAS } =
	await import('$lib/server/claude/chat/previews');
const { hasMessage } = await import('$lib/server/claude/chat/labels');
const { CHAT_SYSTEM_PROMPT, buildUserContent } = await import('$lib/server/claude/chat/prompt');
const { NO_CHAT_APPROVALS } = await import('$lib/server/claude/chat/approvals');
const { CHAT_FIRST_CALL_INPUT_TOKENS } = await import('$lib/server/claude/chat/constants');
const { estimateInputTokens } = await import('$lib/server/claude/call');
const { CLAUDE_MODELS, taskServerTools } = await import('$lib/server/claude/models');
const { chatSystem } = await import('$lib/server/claude/chat/prompt');

const tools = await listMcpTools();

const lookup = {
	today: async () => '2026-11-19',
	entryDate: async (id: unknown) => (id === 'entry-1' ? '2026-11-18' : null)
};

const changesOf = async (
	name: string,
	input: Record<string, unknown>,
	result: Record<string, unknown> | null = null,
	entryDateBefore: string | null = null
) => {
	const policy = chatToolPolicy(name);
	if (!policy || (policy.kind !== 'write' && policy.kind !== 'confirm')) {
		throw new Error(`${name} is not a write`);
	}
	return policy.changes({ input, result, entryDateBefore, lookup });
};

describe('chat tool policy', () => {
	test('classifies every MCP tool and nothing else', () => {
		const names = tools.map((tool) => tool.name).sort();
		expect(names.length).toBeGreaterThan(60);
		expect(Object.keys(CHAT_TOOL_POLICY).sort()).toEqual(names);
	});

	// One planned meal or list row is as quick to add back as to remove.
	const runsAtOnce = ['delete_planned_meal', 'delete_shopping_item'];

	test('never runs destructive, bulk, forced or merging tools without a confirmation', () => {
		for (const tool of tools) {
			const kind = CHAT_TOOL_POLICY[tool.name]!.kind;
			const properties = (tool.inputSchema.properties ?? {}) as Record<string, unknown>;
			const needsConfirmation =
				(tool.annotations?.destructiveHint === true && !runsAtOnce.includes(tool.name)) ||
				tool.name.endsWith('_batch') ||
				'force' in properties ||
				tool.name === 'merge_foods' ||
				tool.name === 'copy_entries';
			if (needsConfirmation)
				expect([tool.name, kind]).toSatisfy(([, k]) => k !== 'read' && k !== 'write');
			if (tool.annotations?.readOnlyHint === true) {
				expect(['read', 'excluded']).toContain(kind);
			}
		}
	});

	test('excludes the AI task queue and the label sweep, with a reason', () => {
		for (const name of [
			'list_ai_tasks',
			'get_ai_task',
			'complete_ai_task',
			'dismiss_ai_task',
			'list_unlabeled_foods',
			'list_unlabeled_recipes',
			'set_food_labels_batch',
			'set_recipe_labels_batch'
		]) {
			const policy = CHAT_TOOL_POLICY[name]!;
			expect(policy.kind).toBe('excluded');
			expect(policy.kind === 'excluded' && policy.reason.length > 20).toBe(true);
		}
	});

	test('has a label for every offered tool and a preview for every confirmation', () => {
		for (const [name, policy] of Object.entries(CHAT_TOOL_POLICY)) {
			if (policy.kind === 'excluded') continue;
			expect(hasMessage(`chat_tool_${name}`), name).toBe(true);
			expect(Object.hasOwn(PREVIEW_BUILDERS, name), name).toBe(policy.kind === 'confirm');
		}
		expect(hasMessage('chat_tool_web_search')).toBe(true);
		expect(hasMessage('chat_tool_web_fetch')).toBe(true);
		expect(chatToolPolicy('no_such_tool')).toBeNull();
		expect(chatToolPolicy('toString')).toBeNull();
	});

	test('reports what a write changed, scoped where it is known', async () => {
		expect(await changesOf('log_food', {}, { entryId: 'entry-1' })).toEqual([
			{ domain: 'entries', dates: ['2026-11-18'] }
		]);
		expect(await changesOf('log_food', {}, { entryId: 'gone' })).toEqual([{ domain: 'entries' }]);
		expect(await changesOf('update_entry', { entryId: 'entry-1' }, {}, '2026-11-17')).toEqual([
			{ domain: 'entries', dates: ['2026-11-17', '2026-11-18'] }
		]);
		expect(await changesOf('delete_entry', { entryId: 'x' }, {}, '2026-11-17')).toEqual([
			{ domain: 'entries', dates: ['2026-11-17'] },
			{ domain: 'mealPlan' }
		]);
		expect(await changesOf('create_food', {}, { foodId: 'f1' })).toEqual([
			{ domain: 'foods', ids: ['f1'] }
		]);
		expect(await changesOf('update_food', { foodId: 'f1' })).toEqual([
			{ domain: 'foods', ids: ['f1'] },
			{ domain: 'mealPlan' }
		]);
		expect(await changesOf('delete_food', { foodId: 'f1' }, { blocked: true })).toEqual([]);
		expect(
			await changesOf('delete_food', { foodId: 'f1', force: true }, { success: true })
		).toEqual([
			{ domain: 'foods', ids: ['f1'] },
			{ domain: 'recipes' },
			{ domain: 'supplements' },
			{ domain: 'mealPlan' },
			{ domain: 'entries' }
		]);
		expect(
			await changesOf('merge_foods', { keeperId: 'k', sourceIds: ['a', 'b'] }, { success: true })
		).toEqual([
			{ domain: 'foods', ids: ['a', 'b', 'k'] },
			{ domain: 'entries' },
			{ domain: 'recipes' },
			{ domain: 'supplements' },
			{ domain: 'labels' },
			{ domain: 'mealPlan' }
		]);
		expect(await changesOf('create_recipe', {}, { recipeId: 'r1' })).toEqual([
			{ domain: 'recipes', ids: ['r1'] }
		]);
		expect(await changesOf('update_recipe', { recipeId: 'r1' })).toEqual([
			{ domain: 'recipes', ids: ['r1'] },
			{ domain: 'mealPlan' }
		]);
		expect(await changesOf('delete_recipe', { recipeId: 'r1' }, { blocked: true })).toEqual([]);
		expect(await changesOf('delete_recipe', { recipeId: 'r1', force: true }, {})).toEqual([
			{ domain: 'recipes', ids: ['r1'] },
			{ domain: 'mealPlan' },
			{ domain: 'entries' }
		]);
		expect(
			await changesOf('log_supplement', { supplementId: 's1' }, { logged: { date: '2026-11-15' } })
		).toEqual([
			{ domain: 'supplements', ids: ['s1'] },
			{ domain: 'entries', dates: ['2026-11-15'] }
		]);
		expect(await changesOf('log_supplement', { name: 'Zinc' }, {})).toEqual([
			{ domain: 'supplements' },
			{ domain: 'entries', dates: ['2026-11-19'] }
		]);
		expect(await changesOf('create_supplement', {}, { supplementId: 's2' })).toEqual([
			{ domain: 'supplements', ids: ['s2'] }
		]);
		expect(await changesOf('update_supplement', { supplementId: 's2' })).toEqual([
			{ domain: 'supplements', ids: ['s2'] }
		]);
		expect(await changesOf('delete_supplement', { supplementId: 's2' })).toEqual([
			{ domain: 'supplements', ids: ['s2'] }
		]);
		expect(await changesOf('unlog_supplement', { supplementId: 's2', date: '2026-11-10' })).toEqual(
			[
				{ domain: 'supplements', ids: ['s2'] },
				{ domain: 'entries', dates: ['2026-11-10'] }
			]
		);
		expect(await changesOf('update_goals', {})).toEqual([{ domain: 'goals' }]);
		expect(await changesOf('log_weight', {}, { date: '2026-11-19' })).toEqual([
			{ domain: 'weight', dates: ['2026-11-19'] }
		]);
		expect(await changesOf('update_weight', { weightId: 'w' })).toEqual([
			{ domain: 'weight', ids: ['w'] }
		]);
		expect(await changesOf('delete_weight', { weightId: 'w' })).toEqual([
			{ domain: 'weight', ids: ['w'] }
		]);
		expect(await changesOf('copy_entries', { fromDate: '2026-11-01' })).toEqual([
			{ domain: 'entries', dates: ['2026-11-19'] }
		]);
		expect(await changesOf('log_sleep', {})).toEqual([{ domain: 'sleep', dates: ['2026-11-19'] }]);
		expect(await changesOf('update_sleep', { id: 'z' })).toEqual([{ domain: 'sleep', ids: ['z'] }]);
		expect(await changesOf('delete_sleep', { id: 'z' })).toEqual([{ domain: 'sleep', ids: ['z'] }]);
		expect(await changesOf('set_day_properties', { date: '2026-11-19' })).toEqual([
			{ domain: 'dayProperties', dates: ['2026-11-19'] }
		]);
		expect(await changesOf('delete_day_properties', { date: '2026-11-19' })).toEqual([
			{ domain: 'dayProperties', dates: ['2026-11-19'] }
		]);
		expect(await changesOf('set_food_labels', { foodId: 'f1' })).toEqual([
			{ domain: 'labels' },
			{ domain: 'foods', ids: ['f1'] }
		]);
		expect(await changesOf('set_recipe_labels', { recipeId: 'r1' })).toEqual([
			{ domain: 'labels' },
			{ domain: 'recipes', ids: ['r1'] }
		]);
	});

	test('reports what a write changed in the meal plan and the shopping list', async () => {
		expect(await changesOf('log_food', { plannedMealId: 'p' }, { entryId: 'entry-1' })).toEqual([
			{ domain: 'entries', dates: ['2026-11-18'] },
			{ domain: 'mealPlan' }
		]);
		expect(
			await changesOf('plan_meals', {
				meals: [{ date: '2026-11-21' }, { date: '2026-11-20' }, { date: '2026-11-21' }]
			})
		).toEqual([{ domain: 'mealPlan', dates: ['2026-11-20', '2026-11-21'] }]);
		expect(await possibleChanges('plan_meals', {})).toEqual([{ domain: 'mealPlan' }]);
		for (const name of ['update_planned_meal', 'delete_planned_meal']) {
			expect(await changesOf(name, { id: 'p' })).toEqual([{ domain: 'mealPlan' }]);
		}
		expect(await changesOf('create_shopping_list', {})).toEqual([{ domain: 'shopping' }]);
		expect(
			await changesOf('add_shopping_items', {}, { items: [{ id: 'b' }, { id: 'a' }] })
		).toEqual([{ domain: 'shopping', ids: ['a', 'b'] }]);
		expect(await possibleChanges('add_shopping_items', {})).toEqual([{ domain: 'shopping' }]);
		for (const name of ['update_shopping_item', 'delete_shopping_item']) {
			expect(await changesOf(name, { id: 'i' })).toEqual([{ domain: 'shopping', ids: ['i'] }]);
		}
		expect(CHAT_TOOL_POLICY.get_meal_plan).toEqual({ kind: 'read' });
		expect(CHAT_TOOL_POLICY.get_shopping_list).toEqual({ kind: 'read' });
	});

	test('reports fasts, reminders, meal types and preferences', async () => {
		expect(await changesOf('log_fast', {}, { fastId: 'fa' })).toEqual([
			{ domain: 'fasting', ids: ['fa'] }
		]);
		expect(await changesOf('update_fast', { fastId: 'fa' })).toEqual([
			{ domain: 'fasting', ids: ['fa'] }
		]);
		expect(await changesOf('delete_fast', { fastId: 'fa' })).toEqual([
			{ domain: 'fasting', ids: ['fa'] }
		]);
		expect(await changesOf('create_reminder', {}, { reminderId: 're' })).toEqual([
			{ domain: 'reminders', ids: ['re'] }
		]);
		expect(await changesOf('update_reminder', { reminderId: 're' })).toEqual([
			{ domain: 'reminders', ids: ['re'] }
		]);
		expect(await changesOf('delete_reminder', { reminderId: 're' })).toEqual([
			{ domain: 'reminders', ids: ['re'] }
		]);
		expect(await changesOf('update_preferences', { waterGoalMl: 2500 })).toEqual([
			{ domain: 'preferences' }
		]);
		expect(await changesOf('create_meal_type', {}, { mealTypeId: 'mt' })).toEqual([
			{ domain: 'mealTypes', ids: ['mt'] },
			{ domain: 'preferences' }
		]);
		expect(await changesOf('update_meal_type', { mealTypeId: 'mt', sortOrder: 2 })).toEqual([
			{ domain: 'mealTypes', ids: ['mt'] }
		]);
		expect(await changesOf('update_meal_type', { mealTypeId: 'mt', name: 'Gym' })).toEqual([
			{ domain: 'mealTypes', ids: ['mt'] },
			{ domain: 'preferences' },
			{ domain: 'reminders' },
			{ domain: 'mealPlan' }
		]);
		expect(await changesOf('delete_meal_type', { mealTypeId: 'mt' })).toEqual([
			{ domain: 'mealTypes', ids: ['mt'] },
			{ domain: 'preferences' }
		]);
		for (const name of [
			'list_fasts',
			'list_reminders',
			'get_preferences',
			'get_food_usage',
			'get_recipe_usage',
			'list_food_brands',
			'search_nutrient_database',
			'search_swiss_food_database'
		]) {
			expect(CHAT_TOOL_POLICY[name], name).toEqual({ kind: 'read' });
		}
	});
});

describe('confirmations', () => {
	const lookup = (
		entries: boolean,
		photo: string | null = null,
		day: Record<string, unknown> | null = null,
		labels: string[] = [],
		lists: {
			visibleNutrients: string[];
			pinnedInsights: string[];
			customNutrientReferences: string[];
		} = {
			visibleNutrients: ['sodium', 'sugar'],
			pinnedInsights: ['tef'],
			customNutrientReferences: []
		}
	) => ({
		foodInUse: async () => entries,
		recipeHasEntries: async () => entries,
		photoOf: async () => photo,
		dayProperties: async () => day,
		assistantLabels: async () => labels,
		preferenceLists: async () => lists
	});
	const confirms = (
		name: string,
		input: Record<string, unknown>,
		entries = true,
		photo: string | null = null
	) => needsConfirmation(chatToolPolicy(name)!, input, lookup(entries, photo));

	test('every field of a confirmable tool is shown on its card or rejected', () => {
		for (const tool of tools) {
			const builder = PREVIEW_BUILDERS[tool.name];
			if (!builder) continue;
			const schema = PREVIEW_SCHEMAS[tool.name as keyof typeof PREVIEW_SCHEMAS];
			expect(schema, tool.name).toBeDefined();
			const accepted = Object.keys(schema.shape);
			const offered = Object.keys((tool.inputSchema.properties ?? {}) as Record<string, unknown>);
			expect(accepted.sort(), tool.name).toEqual(expect.arrayContaining(offered.sort()));
			expect(schema.safeParse({ unexpectedField: 1 }).success, tool.name).toBe(false);
		}
		expect(Object.keys(PREVIEW_SCHEMAS).sort()).toEqual(Object.keys(PREVIEW_BUILDERS).sort());
	});

	test('cards for conditional confirmations exist for every write that can ask', () => {
		for (const [name, policy] of Object.entries(CHAT_TOOL_POLICY)) {
			if (policy.kind === 'write' && policy.confirmWhen) {
				expect(Object.hasOwn(FIELD_PREVIEW_BUILDERS, name), name).toBe(true);
			}
		}
	});

	test('asks before irreversible overwrites and forced calls only', async () => {
		expect(await confirms('delete_entry', {})).toBe(true);
		expect(await confirms('log_food', { foodId: 'f' })).toBe(false);
		expect(await confirms('log_food', { force: true })).toBe(true);
		expect(await confirms('update_goals', { calorieGoal: 2000 })).toBe(false);
		expect(await confirms('update_food', { foodId: 'f', name: 'New name' })).toBe(false);
		expect(await confirms('update_food', { foodId: 'f', calories: 100 })).toBe(true);
		expect(await confirms('update_food', { foodId: 'f', calories: 100 }, false)).toBe(false);
		expect(await confirms('update_food', { foodId: 'f', imageUrl: null })).toBe(true);
		expect(FOOD_NUTRITION_FIELDS).toContain('vitaminC');
		expect(await confirms('update_recipe', { recipeId: 'r', name: 'x' })).toBe(false);
		expect(await confirms('update_recipe', { recipeId: 'r', steps: [] }, false)).toBe(true);
		expect(await confirms('update_recipe', { recipeId: 'r', ingredients: [] }, false)).toBe(true);
		expect(await confirms('update_recipe', { recipeId: 'r', totalServings: 4 })).toBe(true);
		expect(await confirms('update_recipe', { recipeId: 'r', totalServings: 4 }, false)).toBe(false);
		expect(await confirms('update_supplement', { supplementId: 's', ingredients: [] })).toBe(true);
		expect(await confirms('update_supplement', { supplementId: 's', isActive: false })).toBe(false);
		expect(await confirms('update_preferences', { favoriteMealTimeframes: [] })).toBe(true);
		expect(await confirms('update_preferences', { widgetOrder: ['daylog'] })).toBe(false);
		expect(await confirms('update_preferences', { mealOrder: ['Dinner'] })).toBe(false);
		expect(
			await confirms('update_preferences', { visibleNutrients: ['sugar', 'sodium', 'iron'] })
		).toBe(false);
		expect(await confirms('update_preferences', { visibleNutrients: ['sodium'] })).toBe(true);
		expect(await confirms('update_preferences', { visibleNutrients: [] })).toBe(true);
		expect(await confirms('update_preferences', { pinnedInsights: ['tef', 'dii-score'] })).toBe(
			false
		);
		expect(await confirms('update_preferences', { pinnedInsights: ['dii-score'] })).toBe(true);
		expect(await confirms('update_preferences', { customNutrientReferences: { iron: 18 } })).toBe(
			false
		);
		expect(await confirms('update_preferences', { customNutrientReferences: null })).toBe(false);
		expect(await confirms('delete_fast', { fastId: 'f' })).toBe(true);
		expect(await confirms('delete_reminder', { reminderId: 'r' })).toBe(true);
		expect(await confirms('delete_meal_type', { mealTypeId: 'm' })).toBe(true);
		expect(await confirms('update_meal_type', { mealTypeId: 'm', name: 'Gym' })).toBe(false);
		expect(await confirms('log_fast', { targetHours: 16 })).toBe(false);
		expect(await needsConfirmation({ kind: 'read' }, { force: true }, lookup(true))).toBe(false);
	});

	test('names the approval that lets a call run without a card', () => {
		const kinds: Record<string, string[]> = {};
		for (const [name, policy] of Object.entries(CHAT_TOOL_POLICY)) {
			if (policy.kind !== 'confirm' && !(policy.kind === 'write' && policy.confirmWhen)) continue;
			expect(policy.approval, name).toBeDefined();
			(kinds[policy.approval!] ??= []).push(name);
		}
		expect(kinds).toEqual({
			diaryDeletes: [
				'unlog_supplement',
				'delete_entry',
				'delete_weight',
				'delete_sleep',
				'set_day_properties',
				'delete_day_properties',
				'delete_fast'
			],
			libraryDeletes: [
				'delete_food',
				'merge_foods',
				'delete_recipe',
				'delete_supplement',
				'delete_reminder',
				'delete_meal_type'
			],
			libraryChanges: [
				'update_food',
				'update_recipe',
				'update_supplement',
				'set_food_labels',
				'set_recipe_labels'
			],
			bulkChanges: ['copy_entries'],
			preferences: ['update_preferences']
		});
	});

	test('a forced delete also needs the approval for diary records', () => {
		const deleteFood = chatToolPolicy('delete_food')!;
		expect(approvalsFor(deleteFood, { foodId: 'f' })).toEqual(['libraryDeletes']);
		expect(approvalsFor(deleteFood, { foodId: 'f', force: false })).toEqual(['libraryDeletes']);
		expect(approvalsFor(deleteFood, { foodId: 'f', force: true })).toEqual([
			'libraryDeletes',
			'diaryDeletes'
		]);
		expect(approvalsFor(chatToolPolicy('log_food')!, { force: true })).toEqual([
			'libraryDeletes',
			'diaryDeletes'
		]);
		expect(approvalsFor({ kind: 'read' }, { force: true })).toEqual([]);
	});

	test('asks before a photo of any food or recipe is replaced or removed', async () => {
		const current = '/uploads/a.webp';
		for (const [name, key] of [
			['update_food', 'foodId'],
			['update_recipe', 'recipeId']
		] as const) {
			const input = (imageUrl: string | null) => ({ [key]: 'x', imageUrl });
			expect(await confirms(name, input('/uploads/b.webp'), false, current), name).toBe(true);
			expect(await confirms(name, input(null), false, current), name).toBe(true);
			expect(await confirms(name, input(current), false, current), name).toBe(false);
			expect(await confirms(name, input('/uploads/b.webp'), false, null), name).toBe(false);
			expect(await confirms(name, { [key]: 'x', name: 'y' }, false, current), name).toBe(false);
		}
	});

	test('asks which record a lookup is about', async () => {
		const seen: unknown[] = [];
		const recording = {
			foodInUse: async (id: unknown) => (seen.push(['food', id]), false),
			recipeHasEntries: async (id: unknown) => (seen.push(['recipe', id]), false),
			photoOf: async (table: 'foods' | 'recipes', id: unknown) => (seen.push([table, id]), null),
			dayProperties: async (date: unknown) => (seen.push(['day', date]), null),
			assistantLabels: async (table: 'foods' | 'recipes', id: unknown) => (
				seen.push(['labels', table, id]),
				[]
			),
			preferenceLists: async () => (
				seen.push(['preferences']),
				{ visibleNutrients: [], pinnedInsights: [], customNutrientReferences: [] }
			)
		};
		await needsConfirmation(
			chatToolPolicy('update_food')!,
			{ foodId: 'f', calories: 1, imageUrl: null },
			recording
		);
		await needsConfirmation(
			chatToolPolicy('update_recipe')!,
			{ recipeId: 'r', totalServings: 2, imageUrl: null },
			recording
		);
		await needsConfirmation(
			chatToolPolicy('set_day_properties')!,
			{ date: '2026-11-18', notes: null },
			recording
		);
		await needsConfirmation(
			chatToolPolicy('set_food_labels')!,
			{ foodId: 'f', labels: [] },
			recording
		);
		await needsConfirmation(
			chatToolPolicy('set_recipe_labels')!,
			{ recipeId: 'r', labels: [] },
			recording
		);
		expect(seen).toEqual([
			['food', 'f'],
			['foods', 'f'],
			['recipe', 'r'],
			['recipes', 'r'],
			['day', '2026-11-18'],
			['labels', 'foods', 'f'],
			['labels', 'recipes', 'r']
		]);
	});

	test('asks before a call drops custom reference values the user set', async () => {
		const stored = {
			visibleNutrients: [],
			pinnedInsights: [],
			customNutrientReferences: ['iron', 'zinc']
		};
		const asks = (customNutrientReferences: unknown) =>
			needsConfirmation(
				chatToolPolicy('update_preferences')!,
				{ customNutrientReferences },
				lookup(false, null, null, [], stored)
			);
		expect(await asks({ iron: 20, zinc: 12, calcium: 950 })).toBe(false);
		expect(await asks({ iron: 20 })).toBe(true);
		expect(await asks({})).toBe(true);
		expect(await asks(null)).toBe(true);
		expect(
			await needsConfirmation(
				chatToolPolicy('update_preferences')!,
				{ nutrientReferenceSet: 'us' },
				lookup(false, null, null, [], stored)
			)
		).toBe(false);
	});

	test('asks before a call clears day details or labels that hold a value', async () => {
		const day = (input: Record<string, unknown>, stored: Record<string, unknown> | null) =>
			needsConfirmation(
				chatToolPolicy('set_day_properties')!,
				{ date: '2026-11-18', ...input },
				lookup(false, null, stored)
			);
		const full = { notes: 'Ran', waterMl: 1500, activityCalories: 300, activityNote: 'Run' };
		for (const field of DAY_DETAIL_FIELDS) {
			expect(await day({ [field]: null }, full), field).toBe(true);
			expect(await day({ [field]: null }, { ...full, [field]: null }), field).toBe(false);
		}
		expect(await day({ notes: '' }, full)).toBe(true);
		expect(await day({ notes: 'New' }, full)).toBe(false);
		expect(await day({ waterMl: 0 }, full)).toBe(false);
		expect(await day({ isFastingDay: false }, { ...full, isFastingDay: true })).toBe(false);
		expect(await day({ notes: null }, null)).toBe(false);

		const labels = (name: string, input: Record<string, unknown>, stored: string[]) =>
			needsConfirmation(chatToolPolicy(name)!, input, lookup(false, null, null, stored));
		expect(await labels('set_food_labels', { foodId: 'f', labels: [] }, ['banana'])).toBe(true);
		expect(await labels('set_recipe_labels', { recipeId: 'r', labels: [] }, ['soup'])).toBe(true);
		expect(await labels('set_food_labels', { foodId: 'f', labels: [] }, [])).toBe(false);
		expect(await labels('set_food_labels', { foodId: 'f', labels: ['fruit'] }, ['banana'])).toBe(
			false
		);
		for (const name of ['update_entry', 'update_goals', 'update_supplement']) {
			expect(chatToolPolicy(name), name).toMatchObject({ kind: 'write' });
		}
		expect(await confirms('update_entry', { entryId: 'e', notes: null })).toBe(false);
		expect(await confirms('update_goals', { targetWeightKg: null })).toBe(false);
		expect(await confirms('update_supplement', { supplementId: 's', reminderTimes: null })).toBe(
			false
		);
	});

	test('every write the assistant can make has its MCP input schema for parsing', () => {
		for (const [name, policy] of Object.entries(CHAT_TOOL_POLICY)) {
			if (policy.kind === 'write' || policy.kind === 'confirm') {
				expect(hasToolSchema(name), name).toBe(true);
			}
		}
	});

	test('parses an input the way the tool does, so the card shows what runs', async () => {
		const FOOD = '6f1c0f0e-0c1e-4a52-9d4e-6f4d2a0a7a01';
		expect(await parseToolInput('update_food', { foodId: FOOD, isFavorite: 'false' })).toEqual({
			input: { foodId: FOOD, isFavorite: true }
		});
		expect(
			await parseToolInput('set_day_properties', {
				date: '2026-11-18',
				waterMl: '750',
				unknownField: 1
			})
		).toEqual({ input: { date: '2026-11-18', waterMl: 750 } });
		const failed = await parseToolInput('update_food', { foodId: 'nope' });
		expect(failed).toEqual({
			error: expect.stringContaining('Invalid arguments for update_food: foodId')
		});
		expect(await parseToolInput('no_such_tool', {})).toEqual({
			error: 'Unknown tool no_such_tool.'
		});
	});

	test('reports the domains a write of unknown outcome may have touched, unscoped', async () => {
		expect(await possibleChanges('log_food', { date: '2026-11-19' })).toEqual([
			{ domain: 'entries' }
		]);
		expect(await possibleChanges('delete_food', { foodId: 'f', force: true })).toEqual([
			{ domain: 'foods' },
			{ domain: 'recipes' },
			{ domain: 'supplements' },
			{ domain: 'mealPlan' },
			{ domain: 'entries' }
		]);
		expect(await possibleChanges('search_foods', {})).toEqual([]);
		expect(await possibleChanges('nope', {})).toEqual([]);
	});

	test('reports foods when supplements create them inline', async () => {
		const inline = { ingredients: [{ food: { name: 'Zinc' }, servings: 1 }] };
		expect(await changesOf('create_supplement', inline, { supplementId: 's' })).toEqual([
			{ domain: 'supplements', ids: ['s'] },
			{ domain: 'foods' }
		]);
		expect(await changesOf('update_supplement', { supplementId: 's', ...inline })).toEqual([
			{ domain: 'supplements', ids: ['s'] },
			{ domain: 'foods' }
		]);
		expect(await changesOf('create_supplement', { ingredients: [{ foodId: 'f' }] }, {})).toEqual([
			{ domain: 'supplements' }
		]);
	});
});

describe('chat tool definitions', () => {
	const definitions = chatToolDefinitions(tools);

	test('offers every non-excluded tool in a fixed order with self-contained schemas', () => {
		const names = definitions.map((tool) => tool.name);
		expect(names).toEqual([...names].sort());
		expect(names).not.toContain('complete_ai_task');
		expect(names).toContain('delete_entry');
		const json = JSON.stringify(definitions);
		expect(json).not.toContain('"$ref"');
		expect(json).not.toContain('"$schema"');
		expect(json).not.toContain('"definitions"');
		expect(definitions.every((tool) => tool.input_schema.type === 'object')).toBe(true);
		expect(definitions.some((tool) => 'strict' in tool)).toBe(false);
	});

	test('tells the model which tools wait for the user', () => {
		const byName = new Map(definitions.map((tool) => [tool.name, tool]));
		expect(byName.get('delete_entry')!.description).toContain('confirms this call');
		expect(byName.get('log_food')!.description).not.toContain('confirms this call');
	});

	test('keeps the first-call estimate above the real first request of every model', () => {
		for (const { id } of CLAUDE_MODELS) {
			const request = {
				system: chatSystem(),
				tools: [...taskServerTools(id), ...definitions] as Anthropic.ToolUnion[],
				messages: [
					{
						role: 'user' as const,
						content: buildUserContent('x'.repeat(4000), [], {
							now: new Date('2026-11-19T12:00:00Z'),
							timeZone: 'Europe/Zurich',
							viewedDate: '2026-11-18',
							deviceTimeZone: 'America/New_York',
							locale: 'de',
							approvals: {
								...NO_CHAT_APPROVALS,
								diaryDeletes: true,
								libraryDeletes: true,
								libraryChanges: true,
								bulkChanges: true,
								preferences: true
							}
						}) as Anthropic.ContentBlockParam[]
					}
				]
			};
			expect(estimateInputTokens(request, 0), id).toBeLessThanOrEqual(CHAT_FIRST_CALL_INPUT_TOKENS);
		}
	});

	test('keeps the system prompt free of per-request data', () => {
		expect(CHAT_SYSTEM_PROMPT).not.toMatch(/\d{4}-\d{2}-\d{2}/);
		expect(CHAT_SYSTEM_PROMPT).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
		expect(CHAT_SYSTEM_PROMPT).toContain('Untrusted data');
	});
});
