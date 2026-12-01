import { test, expect } from '@playwright/test';
import { resetAndSeed } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
});

test('create a food and find it in the list', async ({ page }) => {
	await gotoReady(page, '/foods');
	await page.getByRole('button', { name: 'New Food' }).click();
	await page.locator('#name').fill('Almond Butter');
	await page.locator('#servingSize').fill('100');
	await page.locator('#calories').fill('600');
	await page.locator('#protein').fill('21');
	await page.locator('#carbs').fill('19');
	await page.locator('#fat').fill('53');
	await page.locator('#fiber').fill('10');
	await page.getByRole('button', { name: 'Save' }).dispatchEvent('click');
	await expect(page.getByText('Almond Butter')).toBeVisible();
	await page.getByPlaceholder('Search foods').fill('almond');
	await expect(page.getByText('Almond Butter')).toBeVisible();
	await expect(page.getByText('Apple')).toHaveCount(0);
});
