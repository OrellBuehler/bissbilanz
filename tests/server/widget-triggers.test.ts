import { beforeEach, describe, expect, test, vi } from 'vitest';

const notifyWidgetChange = vi.hoisted(() => vi.fn());
vi.mock('../../src/lib/server/widgets/notify', () => ({ notifyWidgetChange }));

const {
	affectsWidgets,
	changesWidgetGoals,
	notifyWidgetsAfterTools,
	NON_WIDGET_WRITE_TOOLS,
	WIDGET_TOOLS
} = await import('../../src/lib/server/widgets/triggers');
const { createMcpServer } = await import('../../src/lib/server/mcp/server');

const ID = '10000000-0000-4000-8000-000000000001';

describe('affectsWidgets', () => {
	test.each([
		['POST', '/api/entries'],
		['PATCH', `/api/entries/${ID}`],
		['DELETE', `/api/entries/${ID}`],
		['POST', '/api/entries/copy'],
		['PUT', '/api/goals'],
		['PUT', '/api/day-properties'],
		['DELETE', '/api/day-properties/2026-12-06'],
		['POST', '/api/weight'],
		['DELETE', `/api/weight/${ID}`],
		['PATCH', `/api/foods/${ID}`],
		['DELETE', `/api/foods/${ID}`],
		['POST', '/api/foods/merge'],
		['POST', '/api/foods/batch'],
		['PATCH', `/api/recipes/${ID}`],
		['POST', `/api/supplements/${ID}/log`],
		['DELETE', `/api/supplements/${ID}/log/2026-12-06`],
		['POST', `/api/ai-tasks/${ID}/proposal/accept`],
		['POST', '/api/account/import'],
		['PATCH', `/api/meal-types/${ID}`]
	])('%s %s changes the widgets', (method, path) => {
		expect(affectsWidgets(method, path, 200)).toBe(true);
	});

	test.each([
		['GET', '/api/entries'],
		['POST', '/api/foods'],
		['POST', '/api/foods/package/preview'],
		['PUT', `/api/foods/${ID}/labels`],
		['POST', '/api/sleep'],
		['POST', '/api/fasts'],
		['POST', '/api/reminders'],
		['POST', '/api/favorites'],
		['PUT', `/api/widgets/installations/${ID}`],
		['POST', '/api/ai-tasks'],
		['PATCH', '/api/preferences']
	])('%s %s leaves the widgets alone', (method, path) => {
		expect(affectsWidgets(method, path, 200)).toBe(false);
	});

	test('of the preferences only the activity adjustment of the goals counts', () => {
		expect(changesWidgetGoals({ activityGoalAdjustment: true })).toBe(true);
		expect(changesWidgetGoals({ activityCreditPercent: 50, locale: 'de' })).toBe(true);
		expect(changesWidgetGoals({ locale: 'de', mealOrder: [] })).toBe(false);
		expect(changesWidgetGoals({ todayHeroFigure: 'budget' })).toBe(false);
		expect(
			changesWidgetGoals({ nutrientReferenceSet: 'ch', customNutrientReferences: { iron: 15 } })
		).toBe(false);
		expect(changesWidgetGoals({ activityCreditPercent: undefined })).toBe(false);
		expect(changesWidgetGoals(null)).toBe(false);
		expect(changesWidgetGoals('x')).toBe(false);
	});

	test('a failed write changes nothing', () => {
		expect(affectsWidgets('POST', '/api/entries', 400)).toBe(false);
		expect(affectsWidgets('POST', '/api/entries', 500)).toBe(false);
		expect(affectsWidgets('POST', '/api/entries', 201)).toBe(true);
	});
});

describe('notifyWidgetsAfterTools', () => {
	type Callback = (...args: unknown[]) => Promise<{ isError?: boolean }>;
	let registered: Map<string, Callback>;
	let server: { registerTool: (name: string, config: unknown, callback: Callback) => string };

	beforeEach(() => {
		notifyWidgetChange.mockClear();
		registered = new Map();
		server = {
			registerTool(name, _config, callback) {
				registered.set(name, callback);
				return name;
			}
		};
		notifyWidgetsAfterTools(server as never, 'user-1');
	});

	test('notifies after a widget tool succeeds', async () => {
		expect(server.registerTool('log_food', {}, async () => ({}))).toBe('log_food');
		await expect(registered.get('log_food')!({ servings: 1 })).resolves.toEqual({});
		expect(notifyWidgetChange).toHaveBeenCalledWith('user-1');
	});

	test('stays quiet when the tool reports an error', async () => {
		server.registerTool('update_goals', {}, async () => ({ isError: true }));
		await registered.get('update_goals')!();
		expect(notifyWidgetChange).not.toHaveBeenCalled();
	});

	test('passes other tools through untouched', async () => {
		const callback = async () => ({});
		server.registerTool('log_sleep', {}, callback);
		expect(registered.get('log_sleep')).toBe(callback);
	});

	test('preferences push only when they adjust the goals', async () => {
		server.registerTool('update_preferences', {}, async () => ({}));
		await registered.get('update_preferences')!({ locale: 'de' });
		await registered.get('update_preferences')!({ todayHeroFigure: 'eaten' });
		await registered.get('update_preferences')!({ nutrientReferenceSet: 'custom' });
		expect(notifyWidgetChange).not.toHaveBeenCalled();
		await registered.get('update_preferences')!({ activityGoalAdjustment: true });
		expect(notifyWidgetChange).toHaveBeenCalledWith('user-1');
	});

	test('every writing MCP tool is classified, and every widget tool exists', () => {
		const tools = (
			createMcpServer('user-1') as unknown as {
				_registeredTools: Record<string, { annotations?: { readOnlyHint?: boolean } }>;
			}
		)._registeredTools;
		const writing = Object.keys(tools).filter(
			(name) => tools[name].annotations?.readOnlyHint !== true
		);
		expect(
			writing.filter((name) => !WIDGET_TOOLS.has(name) && !NON_WIDGET_WRITE_TOOLS.has(name))
		).toEqual([]);
		expect(
			[...WIDGET_TOOLS, ...NON_WIDGET_WRITE_TOOLS].filter((name) => !writing.includes(name))
		).toEqual([]);
	});
});
