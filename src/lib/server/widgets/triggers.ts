import { notifyWidgetChange } from './notify';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * Writes that change what the widgets draw: the day's entries and their
 * macros (food and recipe edits included, whether or not the food was eaten
 * today: finding out would cost a query per edit), goals, activity, weight and
 * meal types (food batch: a forced delete takes its entries along). Sleep,
 * fasting, reminders, new foods and read-only POSTs (package preview, catalog
 * lookups) leave the widgets alone. Preferences push from their route, and
 * only for the settings that adjust the goals (`changesWidgetGoals`).
 */
const WIDGET_WRITE_PATHS = [
	/^\/api\/entries(\/.*)?$/,
	/^\/api\/goals$/,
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

const GOAL_PREFERENCES = ['activityGoalAdjustment', 'activityCreditPercent'];

/** Of the preferences, only the activity adjustment of the goals reaches the widgets. */
export function changesWidgetGoals(update: unknown): boolean {
	if (typeof update !== 'object' || update === null) return false;
	const fields = update as Record<string, unknown>;
	return GOAL_PREFERENCES.some((key) => fields[key] !== undefined);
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
	'update_meal_type',
	'delete_meal_type'
]);

/** Tools that push only for some arguments. */
const WIDGET_TOOL_CONDITIONS: Record<string, (args: unknown) => boolean> = {
	update_preferences: changesWidgetGoals
};

/**
 * Writing tools that leave the widgets alone. Every tool that is not read-only
 * is in WIDGET_TOOLS or here (a test checks), so a new one is a decision.
 * complete_ai_task only links entries log_food already wrote.
 */
export const NON_WIDGET_WRITE_TOOLS = new Set([
	'create_food',
	'create_recipe',
	'create_supplement',
	'update_supplement',
	'delete_supplement',
	'log_sleep',
	'update_sleep',
	'delete_sleep',
	'log_fast',
	'update_fast',
	'delete_fast',
	'create_reminder',
	'update_reminder',
	'delete_reminder',
	'create_meal_type',
	'set_food_labels',
	'set_food_labels_batch',
	'set_recipe_labels',
	'set_recipe_labels_batch',
	'complete_ai_task',
	'dismiss_ai_task',
	'plan_meals',
	'update_planned_meal',
	'delete_planned_meal',
	'create_shopping_list',
	'add_shopping_items',
	'update_shopping_item',
	'delete_shopping_item'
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
						const relevant = WIDGET_TOOL_CONDITIONS[name]?.(args[0]) ?? true;
						if (!result.isError && relevant) notifyWidgetChange(userId);
						return result;
					}
				: callback
		);
	server.registerTool = patched as unknown as ToolRegistrar['registerTool'];
}
