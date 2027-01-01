import { test, expect } from '@playwright/test';
import { resetAndSeed, FIXED_DATE } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

const pages: { name: string; path: string; serverDateRange?: string }[] = [
	{ name: 'dashboard', path: `/home?date=${FIXED_DATE}` },
	{ name: 'foods', path: '/foods' },
	{ name: 'recipes', path: '/recipes' },
	{ name: 'day-log', path: `/history/${FIXED_DATE}` },
	{ name: 'goals', path: '/goals' },
	{ name: 'settings', path: '/settings' },
	{ name: 'food-detail', path: '/foods/00000000-0000-4000-8000-000000000102' },
	{
		name: 'insights-nutrition',
		path: '/insights?tab=nutrition',
		serverDateRange: '14 Feb – 15 Mar'
	}
];

test.beforeAll(async () => {
	await resetAndSeed();
});

for (const { name, path, serverDateRange } of pages) {
	test(`${name} matches the baseline`, async ({ page }) => {
		await prepare(page, { fixedClock: true });
		await gotoReady(page, path);
		if (serverDateRange) {
			await page.locator('[data-page-header] p').evaluate((element, text) => {
				element.textContent = text;
			}, serverDateRange);
		}
		await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
	});
}
