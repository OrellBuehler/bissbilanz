import { afterEach, describe, expect, test, vi } from 'vitest';
import { pageTransition } from '../../src/lib/utils/page-transition';

const sentry = vi.hoisted(() => ({ addBreadcrumb: vi.fn() }));
vi.mock('@sentry/sveltekit', () => sentry);

const skipped = () => new DOMException('View transition was skipped', 'InvalidStateError');

function stubDocument(visibilityState: 'visible' | 'hidden', ready: () => Promise<void>) {
	const updates: Promise<void>[] = [];
	const startViewTransition = vi.fn((update: () => Promise<void>) => {
		updates.push(update());
		return { ready: ready() };
	});
	vi.stubGlobal('document', { visibilityState, startViewTransition });
	return { startViewTransition, updates };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('pageTransition', () => {
	test('changes the page inside a transition and waits for the navigation to end', async () => {
		const { updates } = stubDocument('visible', () => Promise.resolve());
		let complete!: () => void;
		await pageTransition(new Promise<void>((resolve) => (complete = resolve)));
		const ended = vi.fn();
		void updates[0]!.then(ended);
		await Promise.resolve();
		expect(ended).not.toHaveBeenCalled();
		complete();
		await updates[0];
	});

	test('leaves no rejection behind when the browser skips it or the navigation fails', async () => {
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		try {
			const { updates } = stubDocument('visible', () => Promise.reject(skipped()));
			await pageTransition(Promise.reject(new Error('navigation aborted')));
			await expect(updates[0]).resolves.toBeUndefined();
			await new Promise((resolve) => setTimeout(resolve, 10));
			expect(unhandled).not.toHaveBeenCalled();
			expect(sentry.addBreadcrumb).toHaveBeenCalledTimes(1);
		} finally {
			process.off('unhandledRejection', unhandled);
		}
	});

	test('runs none in a hidden tab or where the browser has none', () => {
		const { startViewTransition } = stubDocument('hidden', () => Promise.reject(skipped()));
		expect(pageTransition(Promise.resolve())).toBeUndefined();
		expect(startViewTransition).not.toHaveBeenCalled();
		vi.stubGlobal('document', { visibilityState: 'visible' });
		expect(pageTransition(Promise.resolve())).toBeUndefined();
	});
});
