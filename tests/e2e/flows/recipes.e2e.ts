import { test, expect } from '@playwright/test';
import { resetAndSeed } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
});

test('create a recipe from existing foods', async ({ page }) => {
	await gotoReady(page, '/recipes');
	await page.getByRole('button', { name: 'New Recipe' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByPlaceholder('Recipe name').fill('Apple Porridge');
	await dialog.getByRole('combobox').first().dispatchEvent('click');
	await page.getByRole('option', { name: /Apple/ }).click();
	await dialog.getByPlaceholder('Qty').fill('200');
	await dialog.getByRole('button', { name: 'Save recipe' }).dispatchEvent('click');
	// The row shows one serving: its macros and the calories (52 kcal/100 g × 200 g),
	// and only once, after the server copy replaced the optimistic one.
	await expect(page.getByRole('link', { name: /^Apple Porridge.*104 kcal$/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /^Apple Porridge/ })).toHaveCount(1);
});
