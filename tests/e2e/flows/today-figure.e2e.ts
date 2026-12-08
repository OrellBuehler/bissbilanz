import { test, expect } from '@playwright/test';
import { resetAndSeed, FIXED_DATE } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

// Real clock: with the fixed one the PATCH would be older than the seeded row and refused.
test('the big number on Today follows the setting', async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
	await gotoReady(page, '/settings');

	const row = page.getByRole('button', { name: /Big number on Today/ });
	await expect(row).toContainText('Calories left');
	await row.click();
	const saved = page.waitForResponse(
		(response) =>
			response.url().endsWith('/api/preferences') && response.request().method() === 'PATCH'
	);
	await page.getByRole('menuitemradio', { name: 'Calories eaten' }).click();
	expect((await saved).status()).toBe(200);
	await expect(row).toContainText('Calories eaten');

	// The seeded day: 527.5 kcal against 2000, so 528 eaten and 1472 left.
	await gotoReady(page, `/home?date=${FIXED_DATE}`);
	await expect(page.getByText('kcal eaten', { exact: true })).toBeVisible();
	await expect(page.getByText('528', { exact: true }).first()).toBeVisible();
	await expect(page.getByText('1472 left', { exact: true })).toBeVisible();
	await expect(page.getByText('2000 goal', { exact: true })).toBeVisible();
	await expect(page.getByText('kcal left', { exact: true })).toHaveCount(0);
});
