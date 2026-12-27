import { test, expect } from '@playwright/test';
import { resetAndSeed } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

const today = () => new Date().toISOString().slice(0, 10);
const nextWeek = () => new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

test.beforeEach(async ({ page }) => {
	await resetAndSeed({ seedEntries: false });
	await prepare(page);
});

test('the gaps of a week are filled and show in the balance', async ({ page }) => {
	await gotoReady(page, '/home');
	const headers = { origin: new URL(page.url()).origin };
	const found = await page.request.get('/api/foods?q=Chicken');
	const [chicken] = (await found.json()).foods;
	await page.request.patch(`/api/foods/${chicken.id}`, { data: { rating: 5 }, headers });
	const logged = await page.request.post('/api/entries', {
		data: { foodId: chicken.id, date: today(), mealType: 'Lunch', servings: 3 },
		headers
	});
	expect(logged.ok()).toBe(true);

	await gotoReady(page, `/meal-plan?week=${nextWeek()}`);
	await page.getByRole('button', { name: 'Fill the gaps' }).filter({ visible: true }).click();
	await expect(page.getByText(/14 gaps/)).toBeVisible();
	await expect(page.getByText('Chicken Breast').first()).toBeVisible();

	// Swapping away the only dish leaves that slot without one.
	await page.getByRole('button', { name: 'Another suggestion' }).first().click();
	await expect(page.getByText('nothing suitable found').first()).toBeVisible();
	await page.getByRole('button', { name: 'Shuffle' }).click();

	await page.getByRole('switch', { name: 'Plan leftovers of what is cooked' }).click();
	await expect(
		page.getByRole('switch', { name: 'Plan leftovers of what is cooked' })
	).not.toBeChecked();
	await page.reload();
	await page.waitForLoadState('networkidle');
	await expect(
		page.getByRole('switch', { name: 'Plan leftovers of what is cooked' })
	).not.toBeChecked({
		timeout: 15_000
	});

	await page.getByRole('button', { name: 'Accept all' }).click();
	await expect(page).toHaveURL(/\/meal-plan\?week=/);
	const listed = await page.request.get(
		`/api/meal-plan?from=${today()}&to=${new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)}`
	);
	expect((await listed.json()).meals).toHaveLength(2);

	await page.getByRole('link', { name: /Balance/ }).click();
	await expect(page.getByTestId('balance-meat')).toContainText('2× within the limit');
});

test('a refused meal keeps the suggestions open', async ({ page }) => {
	await gotoReady(page, '/home');
	const headers = { origin: new URL(page.url()).origin };
	const found = await page.request.get('/api/foods?q=Chicken');
	const [chicken] = (await found.json()).foods;
	await page.request.post('/api/entries', {
		data: { foodId: chicken.id, date: today(), mealType: 'Lunch', servings: 3 },
		headers
	});

	await gotoReady(page, `/meal-plan/fill?week=${nextWeek()}`);
	await expect(page.getByText('Chicken Breast').first()).toBeVisible();
	await page.route(
		(url) => url.pathname === '/api/meal-plan',
		(route) =>
			route.request().method() === 'POST'
				? route.fulfill({ status: 400, json: { error: 'no' } })
				: route.continue()
	);
	await page.getByRole('button', { name: 'Accept all' }).click();

	await expect(page.getByText(/meals couldn't be planned/)).toBeVisible();
	await expect(page).toHaveURL(/\/meal-plan\/fill/);
});
