import { expect, test } from '@playwright/test';
import {
	assertMobileLayout,
	assertNoElementsOverflowingViewport,
	assertNoHorizontalOverflow
} from './utils/layout-checks';
import { LONG_BRAND_FOOD_NAME, seedLongBrandFood } from './utils/db';

const pages = [
	{ name: 'Dashboard', path: '/' },
	{ name: 'Foods', path: '/foods', shows: LONG_BRAND_FOOD_NAME },
	{ name: 'Recipes', path: '/recipes' },
	{ name: 'History', path: '/history' },
	{ name: 'Goals', path: '/goals' },
	{ name: 'Supplements', path: '/supplements' },
	{ name: 'Supplements History', path: '/supplements/history' },
	{ name: 'Favorites', path: '/favorites' },
	{ name: 'Weight', path: '/weight' },
	{ name: 'Settings', path: '/settings' }
];

test.beforeAll(async () => {
	await seedLongBrandFood();
});

for (const { name, path, shows } of pages) {
	test(`${name} page has no mobile layout issues`, async ({ page }) => {
		await page.goto(path);
		await page.waitForLoadState('networkidle');
		if (shows) await expect(page.getByText(shows)).toBeVisible();
		await assertMobileLayout(page);
	});
}

test('Log food picker does not overflow', async ({ page }) => {
	await page.goto('/');
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Log food' }).click();
	await page.getByRole('tab', { name: 'All foods' }).click();
	await expect(page.getByRole('dialog').getByText(LONG_BRAND_FOOD_NAME)).toBeVisible();
	await assertNoHorizontalOverflow(page);
	await assertNoElementsOverflowingViewport(page);
});
