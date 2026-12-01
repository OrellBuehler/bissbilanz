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
	await expect(page.getByText('Apple Porridge')).toBeVisible();
	await expect(page.getByText('104 kcal')).toBeVisible();
});
