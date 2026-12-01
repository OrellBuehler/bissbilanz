import { test, expect } from '@playwright/test';
import { resetAndSeed, FIXED_DATE } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

const DAY = `/home?date=${FIXED_DATE}`;

test('day view groups the seeded entries by meal', async ({ page }) => {
	await resetAndSeed();
	await prepare(page, { fixedClock: true });
	await gotoReady(page, DAY);
	await expect(page.getByRole('button', { name: /^Rolled Oats\s*50\s*g/ })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Chicken Breast\s*150\s*g/ })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Breakfast' })).toBeVisible();
	await expect(page).toHaveScreenshot('day-view.png');
});

test('day view without entries shows every meal empty', async ({ page }) => {
	await resetAndSeed({ seedEntries: false });
	await prepare(page, { fixedClock: true });
	await gotoReady(page, DAY);
	await expect(page.getByRole('button', { name: /^Rolled Oats/ })).toHaveCount(0);
	for (const meal of ['Breakfast', 'Lunch', 'Dinner', 'Snacks']) {
		await expect(page.getByRole('button', { name: `Add to ${meal}` })).toBeVisible();
	}
	await expect(page.getByText('No entries').first()).toBeVisible();
	await expect(page).toHaveScreenshot('day-view-empty.png');
});

test('entry sheet opens over the day view', async ({ page }) => {
	await resetAndSeed();
	await prepare(page, { fixedClock: true });
	await gotoReady(page, DAY);
	await page.getByRole('button', { name: /^Chicken Breast\s*150\s*g/ }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog).toBeVisible();
	await expect(page).toHaveScreenshot('day-view-entry-sheet.png');
});
