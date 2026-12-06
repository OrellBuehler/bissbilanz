import { test, expect } from '@playwright/test';
import { resetAndSeed, FIXED_DATE } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

const DAY = `/home?date=${FIXED_DATE}`;

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await prepare(page, { fixedClock: true });
	// The server asks Open Food Facts live; whether its hits arrive before a
	// screenshot depends on the network, so the picker gets none.
	await page.route(
		(url) => url.pathname === '/api/openfoodfacts/search',
		(route) => route.fulfill({ json: { results: [] } })
	);
	await gotoReady(page, DAY);
	await page.getByRole('button', { name: 'Add to Lunch' }).click();
	await expect(page.getByPlaceholder('Search foods...')).toBeVisible();
});

test('Log food opens on recent foods for the chosen meal', async ({ page }) => {
	const sheet = page.getByRole('dialog');
	await expect(sheet.getByText('Log to', { exact: true })).toBeVisible();
	await expect(sheet.getByRole('button', { name: 'Choose meal: Lunch' })).toBeVisible();
	await expect(sheet.getByRole('tab', { name: 'Recent' })).toHaveAttribute('aria-selected', 'true');
	await expect(sheet.getByRole('button', { name: /^Chicken Breast/ })).toBeVisible();
});

test('All foods lists the food database', async ({ page }) => {
	await page.getByRole('tab', { name: 'All foods' }).click();
	await expect(page.getByText('Basmati Rice')).toBeVisible();
	await expect(page).toHaveScreenshot('food-picker.png');
});

test('searching narrows the list', async ({ page }) => {
	await page.getByPlaceholder('Search foods...').fill('Apple');
	await expect(page.getByRole('tab', { name: 'All foods' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect(page.getByText('Apple').first()).toBeVisible();
	await expect(page.getByText('Basmati Rice')).toHaveCount(0);
	await expect(page).toHaveScreenshot('food-picker-search.png');
});

test('a search without a match shows the empty state', async ({ page }) => {
	await page.getByPlaceholder('Search foods...').fill('zzzzzz');
	await expect(page.getByText('Basmati Rice')).toHaveCount(0);
	await expect(page.getByText('No foods match “zzzzzz”')).toBeVisible();
	await expect(page).toHaveScreenshot('food-picker-no-results.png');
});

test('tapping a food expands it in place with the amount and Add', async ({ page }) => {
	await page.getByPlaceholder('Search foods...').fill('Apple');
	await page
		.getByRole('button', { name: /^Apple/ })
		.first()
		.click();
	const sheet = page.getByRole('dialog');
	await expect(sheet.getByRole('button', { name: 'Add 100 g' })).toBeVisible();
	await expect(sheet.getByRole('group', { name: 'Servings' })).toBeVisible();
	await expect(page).toHaveScreenshot('food-picker-amount.png');
});
