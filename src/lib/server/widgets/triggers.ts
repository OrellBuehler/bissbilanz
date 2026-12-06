import { notifyWidgetChange } from './notify';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * Writes that change what the widgets draw: the day's entries and their
 * macros (food and recipe edits included), goals and the settings that adjust
 * them, activity, weight and meal types (food batch: a forced delete takes its
 * entries along). Sleep, fasting, reminders, new foods and read-only POSTs
 * (package preview, catalog lookups) leave the widgets alone.
 */
const WIDGET_WRITE_PATHS = [
	/^\/api\/entries(\/.*)?$/,
	/^\/api\/goals$/,
	/^\/api\/preferences$/,
	/^\/api\/day-properties(\/[^/]+)?$/,
	/^\/api\/weight(\/[^/]+)?$/,
	new RegExp(`^/api/foods/${UUID}$`, 'i'),
	/^\/api\/foods\/(merge|batch)$/,
	new RegExp(`^/api/recipes/${UUID}$`, 'i'),
	/^\/api\/supplements\/[^/]+\/log(\/[^/]+)?$/,
	/^\/api\/ai-tasks\/[^/]+\/proposal\/accept$/,
	/^\/api\/account\/import$/,
	/^\/api\/meal-types(\/[^/]+)?$/
];

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function affectsWidgets(method: string, pathname: string, status: number): boolean {
	return (
		status < 400 &&
		WRITE_METHODS.has(method) &&
		WIDGET_WRITE_PATHS.some((pattern) => pattern.test(pathname))
	);
}

/** MCP and chat tools whose writes change what the widgets draw (see WIDGET_WRITE_PATHS). */
export const WIDGET_TOOLS = new Set([
	'log_food',
	'update_entry',
	'delete_entry',
	'copy_entries',
	'update_goals',
	'update_preferences',
	'set_day_properties',
	'delete_day_properties',
	'log_weight',
	'update_weight',
	'delete_weight',
	'update_food',
	'delete_food',
	'merge_foods',
	'update_recipe',
	'delete_recipe',
	'log_supplement',
	'unlog_supplement',
	'complete_ai_task',
	'update_meal_type',
	'delete_meal_type'
]);

type ToolCallback = (...args: never[]) => Promise<{ isError?: boolean }>;
type ToolRegistrar = { registerTool: (name: string, config: never, callback: never) => unknown };

/**
 * Wraps every widget tool an MCP server registers from here on, so a call that
 * succeeds schedules a widget push for the user. The MCP endpoint and the chat
 * assistant both build their tools through this server.
 */
export function notifyWidgetsAfterTools(server: ToolRegistrar, userId: string): void {
	const register = server.registerTool.bind(server) as (
		name: string,
		config: unknown,
		callback: ToolCallback
	) => unknown;
	const patched = (name: string, config: unknown, callback: ToolCallback) =>
		register(
			name,
			config,
			WIDGET_TOOLS.has(name)
				? async (...args) => {
						const result = await callback(...args);
						if (!result.isError) notifyWidgetChange(userId);
						return result;
					}
				: callback
		);
	server.registerTool = patched as unknown as ToolRegistrar['registerTool'];
}
