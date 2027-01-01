import { test, expect, type Page } from '@playwright/test';
import { resetAndSeed, FIXED_DATE } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

const DAY = `/home?date=${FIXED_DATE}`;

const entryRow = (page: Page, name: RegExp) => page.getByRole('button', { name });

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
});

test('dashboard shows seeded entries and calories left', async ({ page }) => {
	await gotoReady(page, DAY);
	await expect(entryRow(page, /^Rolled Oats\s*50\s*g/)).toBeVisible();
	await expect(entryRow(page, /^Greek Yogurt\s*150\s*g/)).toBeVisible();
	await expect(entryRow(page, /^Chicken Breast\s*150\s*g/)).toBeVisible();
	// 528 eaten of the 2000 goal: the headline is what is left.
	await expect(page.getByText('528').first()).toBeVisible();
	await expect(page.getByText('1472')).toBeVisible();
	await expect(page.getByText('kcal left')).toBeVisible();
});

test('log a food to a meal and see totals update', async ({ page }) => {
	await gotoReady(page, DAY);
	await page.getByRole('button', { name: 'Add to Lunch' }).click();
	await page.getByPlaceholder('Search foods...').fill('Apple');
	await page
		.getByRole('button', { name: /^Apple/ })
		.first()
		.click();
	await page.getByRole('dialog').getByRole('button', { name: 'Add 100 g' }).click();
	await expect(page.getByText('Apple added to Lunch')).toBeVisible();
	// The sheet stays open for the next food; close it to see the day.
	await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
	await expect(entryRow(page, /^Apple\s*100\s*g/)).toBeVisible();
	await expect(page.getByText('580').first()).toBeVisible();
});

test('the + on a row logs one serving without leaving the list', async ({ page }) => {
	await gotoReady(page, DAY);
	await page.getByRole('button', { name: 'Add to Dinner' }).click();
	await page.getByPlaceholder('Search foods...').fill('Apple');
	await page.getByRole('button', { name: 'Add one serving of Apple' }).click();
	await expect(page.getByText('Apple added to Dinner')).toBeVisible();
	await expect(page.getByPlaceholder('Search foods...')).toBeVisible();
	await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
	await expect(entryRow(page, /^Apple\s*100\s*g/)).toBeVisible();
});

test('edit an entry changes its servings and totals', async ({ page }) => {
	await gotoReady(page, DAY);
	await entryRow(page, /^Chicken Breast\s*150\s*g/).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog).toBeVisible();
	// The servings stepper sits beside Save in the sheet's bottom bar.
	await dialog.getByRole('group', { name: 'Servings' }).getByRole('textbox').fill('2');
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(entryRow(page, /^Chicken Breast\s*200\s*g/)).toBeVisible();
	await expect(page.getByText('610').first()).toBeVisible();
});

test('delete an entry removes it and lowers totals', async ({ page }) => {
	await gotoReady(page, DAY);
	await entryRow(page, /^Chicken Breast\s*150\s*g/).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
	await expect(entryRow(page, /^Chicken Breast/)).toHaveCount(0);
	await expect(page.getByText('280').first()).toBeVisible();
});

// The state a scanned barcode ends in: Log food opened for one food.
test('a food Log food was opened for can be corrected before logging it', async ({ page }) => {
	await gotoReady(page, '/foods');
	await page.getByRole('button', { name: 'Log Apple' }).click();
	const sheet = page.getByRole('dialog', { name: 'Log food' });
	await sheet.getByRole('button', { name: 'Edit Apple' }).click();
	const editor = page.getByRole('dialog', { name: 'Edit food' });
	await editor.getByLabel('Serving size').fill('150');
	await editor.getByRole('button', { name: 'Save' }).click();
	await expect(editor).toHaveCount(0);

	await sheet.getByRole('button', { name: 'Add 150 g' }).click();
	await expect(page.getByText(/^Apple added to /)).toBeVisible();
});

test('a food that cannot be loaded for editing says so and can be opened again', async ({
	page
}) => {
	await gotoReady(page, '/foods');
	await page.getByRole('button', { name: 'Log Apple' }).click();
	const edit = page
		.getByRole('dialog', { name: 'Log food' })
		.getByRole('button', { name: 'Edit Apple' });

	await page.route('**/api/foods/*', (route) =>
		route.fulfill({ status: 404, json: { error: 'Not found' } })
	);
	await edit.click();
	await expect(page.getByText(/^Couldn't open this food/)).toBeVisible();

	await page.unroute('**/api/foods/*');
	await edit.click();
	await expect(page.getByRole('dialog', { name: 'Edit food' })).toBeVisible();
});

test('a food opens for editing from the copy on the device when the server cannot be reached', async ({
	page
}) => {
	await gotoReady(page, '/foods');
	await page.getByRole('button', { name: 'Log Apple' }).click();
	await page.route('**/api/foods/*', (route) => route.abort());
	await page
		.getByRole('dialog', { name: 'Log food' })
		.getByRole('button', { name: 'Edit Apple' })
		.click();
	await expect(page.getByRole('dialog', { name: 'Edit food' }).getByLabel('Name')).toHaveValue(
		'Apple'
	);
});
