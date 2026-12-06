import { SCOPE_WIDGETS_READ } from '$lib/server/oauth';

const INSTALLATION_PATH = /^\/api\/widgets\/installations\/[^/]+$/;

/**
 * What a widget extension token (scope widgets:read) may do: read the day's
 * summary, and delete its own installation, which is how the app removes it
 * after a sign-out it could not report at the time.
 */
export function widgetTokenAllows(method: string, pathname: string): boolean {
	return (
		(method === 'GET' && pathname === '/api/widgets/summary') ||
		(method === 'DELETE' && INSTALLATION_PATH.test(pathname))
	);
}

export function isWidgetToken(locals: App.Locals): boolean {
	return !!locals.tokenScopes?.includes(SCOPE_WIDGETS_READ);
}
