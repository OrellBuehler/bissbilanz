import { test, expect, type Page } from '@playwright/test';
import { resetAndSeed } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

// Links are written as plain paths; a German page must keep every navigation
// in German: the tab bar, the More sheet, the rail, rows and goto().
const expectGerman = async (page: Page, path: RegExp) => {
	await expect(page).toHaveURL(path);
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
};

test('the phone tab bar, the More sheet and rows keep the German prefix', async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
	await gotoReady(page, '/de/home');

	const tabs = page.getByRole('navigation', { name: 'Navigation' });
	await tabs.getByRole('link', { name: 'Lebensmittel' }).click();
	await expectGerman(page, /\/de\/foods$/);
	await expect(page.getByRole('heading', { name: 'Lebensmittel', level: 1 })).toBeVisible();

	// A row opens the food in German, its close goes back in German.
	await page.getByRole('link', { name: /^Rolled Oats/ }).click();
	await expectGerman(page, /\/de\/foods\/[0-9a-f-]+$/);
	await page.getByRole('button', { name: 'Schließen' }).click();
	await expectGerman(page, /\/de\/foods$/);

	await tabs.getByRole('button', { name: 'Mehr', exact: true }).click();
	await page.getByRole('dialog').getByRole('link', { name: 'Gewicht' }).click();
	await expectGerman(page, /\/de\/weight$/);
});

test('the desktop rail keeps the German prefix', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await resetAndSeed();
	await prepare(page);
	await gotoReady(page, '/de/home');
	await page.getByRole('complementary').getByRole('link', { name: 'Einblicke' }).click();
	await expectGerman(page, /\/de\/insights/);
	await page.getByRole('complementary').getByRole('link', { name: 'Rezepte' }).click();
	await expectGerman(page, /\/de\/recipes$/);
});

test('programmatic navigation keeps the German prefix', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await resetAndSeed();
	await prepare(page);
	await gotoReady(page, '/de/home');
	// The command palette navigates with goto().
	await page.keyboard.press('Control+k');
	await page.getByRole('dialog').getByRole('combobox').fill('Gewicht');
	await page.getByRole('dialog').getByRole('option', { name: 'Gewicht' }).first().click();
	await expectGerman(page, /\/de\/weight$/);
});

test('English stays without a prefix', async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
	await gotoReady(page, '/home');
	await page
		.getByRole('navigation', { name: 'Navigation' })
		.getByRole('link', { name: 'Foods' })
		.click();
	await expect(page).toHaveURL(/\/foods$/);
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
