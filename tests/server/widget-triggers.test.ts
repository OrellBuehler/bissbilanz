import { beforeEach, describe, expect, test, vi } from 'vitest';

const notifyWidgetChange = vi.hoisted(() => vi.fn());
vi.mock('../../src/lib/server/widgets/notify', () => ({ notifyWidgetChange }));

const { affectsWidgets, notifyWidgetsAfterTools, WIDGET_TOOLS } =
	await import('../../src/lib/server/widgets/triggers');

const ID = '10000000-0000-4000-8000-000000000001';

describe('affectsWidgets', () => {
	test.each([
		['POST', '/api/entries'],
		['PATCH', `/api/entries/${ID}`],
		['DELETE', `/api/entries/${ID}`],
		['POST', '/api/entries/copy'],
		['PUT', '/api/goals'],
		['PATCH', '/api/preferences'],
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
		['POST', '/api/ai-tasks']
	])('%s %s leaves the widgets alone', (method, path) => {
		expect(affectsWidgets(method, path, 200)).toBe(false);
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

	test('every widget tool exists on the MCP server', async () => {
		const { createMcpServer } = await import('../../src/lib/server/mcp/server');
		const tools = Object.keys(
			(createMcpServer('user-1') as unknown as { _registeredTools: Record<string, unknown> })
				._registeredTools
		);
		expect([...WIDGET_TOOLS].filter((name) => !tools.includes(name))).toEqual([]);
	});
});
