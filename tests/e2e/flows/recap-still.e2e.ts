import { expect, test } from '@playwright/test';
import { buildRecap } from '../../../src/lib/recap/build';
import { fullDiary } from '../../helpers/recap-diary';

const HINT = 'Animations are off in your device settings';

test('the web says why the story stands still, as long as it does', async ({ page }) => {
	await page.route('**/api/recaps/2026', (route) =>
		route.fulfill({
			json: {
				year: 2026,
				preview: true,
				finalized: false,
				recap: buildRecap(fullDiary()),
				shareItems: null
			}
		})
	);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/recap/2026');
	await expect(page.locator('[data-slide=cover]')).toBeVisible();
	await expect(page.getByText(HINT)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0);

	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await expect(page.getByText(HINT)).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
	await expect(page.locator('[data-slide=days]')).toBeVisible({ timeout: 15_000 });
});
