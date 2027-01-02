import * as Sentry from '@sentry/sveltekit';

/**
 * Runs a page change inside a view transition; undefined where there is none to run. The browser
 * skips the animation when the tab is hidden or another transition starts and rejects `ready` for
 * it (BISSBILANZ-74); the page changes all the same.
 */
export function pageTransition(complete: Promise<unknown>): Promise<void> | undefined {
	if (!document.startViewTransition || document.visibilityState === 'hidden') return;
	return new Promise((resolve) => {
		const transition = document.startViewTransition(async () => {
			resolve();
			await Promise.allSettled([complete]);
		});
		transition.ready.catch((error: unknown) => {
			Sentry.addBreadcrumb({
				category: 'navigation',
				message: 'View transition skipped',
				data: { reason: String(error) }
			});
		});
	});
}
