import { test, expect, type Page } from '@playwright/test';
import { resetAndSeed, listEntryNames } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

const today = () => new Date().toISOString().slice(0, 10);
const nextWeek = () => new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

async function plan(page: Page, slot: RegExp, name: string) {
	await page.getByRole('button', { name: slot }).first().click();
	await page.getByPlaceholder('Search foods...').fill(name);
	await page.getByRole('button', { name: `Plan ${name}`, exact: true }).click();
	await expect(page.getByText(`${name} planned`)).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
	await resetAndSeed({ seedEntries: false });
	await prepare(page);
});

test('a planned meal is logged from today', async ({ page }) => {
	await gotoReady(page, '/meal-plan');
	const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(
		new Date()
	);
	await plan(page, new RegExp(`^Plan Lunch for ${weekday} `), 'Apple');

	await gotoReady(page, '/home');
	await page.getByRole('button', { name: 'Log Apple' }).click();

	await expect.poll(() => listEntryNames(today())).toContain('Apple');
	await expect(page.getByRole('button', { name: 'Log Apple' })).toHaveCount(0);
});

test('a shopping list is created from a planned week and ticked off', async ({ page }) => {
	await gotoReady(page, `/meal-plan?week=${nextWeek()}`);
	await plan(page, /^Plan Lunch for Mon /, 'Basmati Rice');

	await page.getByRole('button', { name: 'Shopping list', exact: true }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Create 1 item' }).click();

	await expect(page).toHaveURL(/\/shopping$/);
	await page.getByRole('checkbox', { name: /Basmati Rice/ }).click();
	await expect(page.getByText('1 done')).toBeVisible();
});

test('the list includes meals this device has never shown', async ({ page }) => {
	await gotoReady(page, '/shopping');
	const foods = await page.request.get('/api/foods?q=Apple');
	const [apple] = (await foods.json()).foods;
	const created = await page.request.post('/api/meal-plan', {
		data: { date: today(), mealType: 'Lunch', foodId: apple.id, servings: 1, people: 1 },
		headers: { origin: new URL(page.url()).origin }
	});
	expect(created.ok()).toBe(true);

	await page.getByRole('button', { name: 'Create from the meal plan' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Create 1 item' }).click();

	await expect(page.getByRole('checkbox', { name: /Apple/ })).toBeVisible();
});
