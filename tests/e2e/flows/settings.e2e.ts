import { test, expect } from '@playwright/test';
import { resetAndSeed } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await prepare(page, { fixedClock: true });
	await gotoReady(page, '/settings');
});

test('settings page renders its sections on a phone', async ({ page }) => {
	await expect(page.getByRole('heading', { name: 'Settings', exact: true }).first()).toBeVisible();
	await expect(page).toHaveScreenshot('settings.png');
});

test('settings page scrolls to the bottom without horizontal overflow', async ({ page }) => {
	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
	expect(overflow).toBeLessThanOrEqual(0);
	await expect(page).toHaveScreenshot('settings-bottom.png');
});

test('settings groups follow the mobile apps', async ({ page }) => {
	for (const group of [
		'Food & recipes',
		'Tracking',
		'Analysis',
		'Integrations',
		'Personalization',
		'Account',
		'Help'
	]) {
		await expect(page.getByRole('heading', { name: group, exact: true })).toBeVisible();
	}
	await expect(page.getByRole('navigation', { name: 'Settings sections' })).toBeVisible();
});

test('appearance is a value row that opens a menu and applies the theme', async ({ page }) => {
	const row = page.getByRole('button', { name: /Appearance/ });
	await expect(row).toContainText('System');
	await row.click();
	await page.getByRole('menuitemradio', { name: 'Dark' }).click();
	await expect(row).toContainText('Dark');
	await expect(page.locator('html')).toHaveClass(/dark/);
	await page.reload();
	await page.waitForLoadState('networkidle');
	await expect(page.locator('html')).toHaveClass(/dark/);
});

test('dashboard layout lists the sections without the headline and macro columns', async ({
	page
}) => {
	await page.getByRole('button', { name: /Dashboard layout/ }).click();
	const sheet = page.getByRole('dialog', { name: 'Dashboard layout' });
	await expect(sheet).toBeVisible();
	await expect(sheet.getByText('Day Log', { exact: true })).toBeVisible();
	await expect(sheet.getByText('Goal Progress', { exact: true })).toHaveCount(0);
	await expect(sheet.getByText('Macro Summary', { exact: true })).toHaveCount(0);
	await expect(sheet.getByRole('switch', { name: 'Water' })).toBeChecked();
});

test('add a reminder from the reminders tab', async ({ page }) => {
	await page.getByRole('link', { name: 'Reminders', exact: true }).first().click();
	await expect(page.getByRole('heading', { name: 'Your reminders' })).toBeVisible();
	await page.getByRole('button', { name: 'Add reminder' }).click();
	const sheet = page.getByRole('dialog', { name: 'Add reminder' });
	await expect(sheet).toBeVisible();
	await sheet.getByRole('button', { name: 'Sun', exact: true }).click();
	await expect(sheet.getByRole('button', { name: 'Sun', exact: true })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
	await sheet.getByLabel('Time').fill('07:30');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(sheet).toBeHidden();
	const list = page.locator('#reminders-list');
	await expect(list).toContainText('Log weight');
	await expect(list).toContainText('07:30');
	await expect(list).toContainText('Mon, Tue, Wed, Thu, Fri, Sat');
});

test('a new custom meal joins the list and the saved order', async ({ page }) => {
	const list = page.locator('.ssl-root').first();
	await page.getByLabel('Add meal type').fill('Second breakfast');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(list.locator('.ssl-item').filter({ hasText: 'Second breakfast' })).toHaveCount(1);
	await expect
		.poll(() =>
			page.evaluate(
				async () => (await (await fetch('/api/preferences')).json()).preferences.mealOrder
			)
		)
		.toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Second breakfast']);
	await expect(page.getByRole('heading', { name: 'Settings', exact: true }).first()).toBeVisible();
});

test('a custom meal from another device shows before the saved order arrives', async ({ page }) => {
	await expect(page.locator('.ssl-item')).toHaveCount(4);
	await page.evaluate(() =>
		fetch('/api/meal-types', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ name: 'Late snack', sortOrder: 1 })
		})
	);
	await page.route('**/api/preferences', async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 2000));
		await route.continue();
	});
	await page.reload();
	await expect(page.locator('.ssl-item').filter({ hasText: 'Late snack' })).toHaveCount(1);
	await expect(page.locator('.ssl-item')).toHaveCount(5);
});
