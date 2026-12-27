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

test('closing a meal without an edit keeps a change made elsewhere', async ({ page }) => {
	await gotoReady(page, `/meal-plan?week=${nextWeek()}`);
	await plan(page, /^Plan Lunch for Mon /, 'Apple');
	const headers = { origin: new URL(page.url()).origin };
	const range = `/api/meal-plan?from=${today()}&to=${nextWeek()}`;
	const [meal] = (await (await page.request.get(range)).json()).meals;

	// The page's own refresh is held back until the sheet shows the cached meal.
	let release = () => {};
	const held = new Promise<void>((resolve) => (release = resolve));
	await page.route(
		(url) => url.pathname === '/api/meal-plan',
		async (route) => {
			await held;
			await route.continue();
		}
	);
	await page.reload();
	await page.getByRole('button', { name: /^Lunch\s*Apple/ }).click();

	const changed = await page.request.patch(`/api/meal-plan/${meal.id}`, {
		data: { servings: 3 },
		headers
	});
	expect(changed.ok()).toBe(true);
	const refreshed = page.waitForResponse((res) => res.url().includes('/api/meal-plan?'));
	release();
	await refreshed;
	await expect(
		page.getByRole('button', { name: /3 servings/, includeHidden: true }).first()
	).toBeAttached();
	await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();

	await expect(page.getByRole('dialog')).toHaveCount(0);
	const after = await page.request.get(range);
	expect((await after.json()).meals[0].servings).toBe(3);
});

test('a second tap does not plan twice', async ({ page }) => {
	await gotoReady(page, `/meal-plan?week=${nextWeek()}`);
	await page
		.getByRole('button', { name: /^Plan Lunch for Mon / })
		.first()
		.click();
	await page.getByRole('button', { name: /^Just a note/ }).click();
	await page.getByRole('textbox', { name: 'Note' }).fill('Picnic');
	await page.getByRole('button', { name: 'Add to plan' }).dblclick();

	await expect(page.getByRole('dialog')).toHaveCount(0);
	const listed = await page.request.get(`/api/meal-plan?from=${today()}&to=${nextWeek()}`);
	expect((await listed.json()).meals).toHaveLength(1);
});

test('planning and the list work offline and sync after reconnecting', async ({
	page,
	context
}) => {
	const openList = async () => {
		await page.getByRole('button', { name: 'More options' }).click();
		await page.getByRole('menuitem', { name: 'Open shopping list' }).click();
		await expect(page).toHaveURL(/\/shopping$/);
	};
	await gotoReady(page, `/meal-plan?week=${nextWeek()}`);
	// The dev server has no service worker: the list's code is loaded while online.
	await openList();
	await page.waitForLoadState('networkidle');
	await page.goBack();
	await expect(page).toHaveURL(/\/meal-plan\?week=/);
	await context.setOffline(true);

	await plan(page, /^Plan Lunch for Mon /, 'Apple');
	await openList();
	await page.getByPlaceholder('Add something').fill('Napkins');
	await page.keyboard.press('Enter');
	await page.getByRole('checkbox', { name: /Napkins/ }).click();
	await expect(page.getByText('1 done')).toBeVisible();

	await context.setOffline(false);
	const synced = async () => {
		const meals = await page.request.get(`/api/meal-plan?from=${today()}&to=${nextWeek()}`);
		const list = await page.request.get('/api/shopping');
		return [
			(await meals.json()).meals.length,
			(await list.json()).items.map((item: { checked: boolean }) => item.checked)
		];
	};
	await expect.poll(synced, { timeout: 20_000 }).toEqual([1, [true]]);
});
