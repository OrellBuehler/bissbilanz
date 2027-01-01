import { test, expect } from '@playwright/test';
import { resetAndSeed } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
});

test('create a food and find it in the list', async ({ page }) => {
	await gotoReady(page, '/foods');
	await page.getByRole('button', { name: 'Create', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Create food' }).click();
	await page.locator('#name').fill('Almond Butter');
	await page.locator('#servingSize').fill('100');
	await page.locator('#calories').fill('600');
	await page.locator('#protein').fill('21');
	await page.locator('#carbs').fill('19');
	await page.locator('#fat').fill('53');
	await page.locator('#fiber').fill('10');
	await page.getByRole('button', { name: 'Save' }).dispatchEvent('click');
	await expect(page.getByRole('dialog')).toBeHidden();
	await expect(page.getByText('Almond Butter')).toBeVisible();
	await page.getByPlaceholder('Search foods').fill('almond');
	await expect(page.getByText('Almond Butter')).toBeVisible();
	await expect(page.getByText('Apple')).toHaveCount(0);
});

test('a Swiss food prefills the new-food form and is saved only with it', async ({ page }) => {
	await page.route(
		(url) => url.pathname === '/api/swiss-foods/search',
		(route) =>
			route.fulfill({
				json: {
					results: [
						{
							id: '290',
							name: 'Egg, whole, raw',
							brand: 'Swiss Food Composition Database, FSVO',
							category: 'Eggs',
							generic: true,
							language: 'en',
							servingSize: 100,
							servingUnit: 'g',
							calories: 140,
							protein: 12.6,
							carbs: 0.3,
							fat: 9.8,
							fiber: 0,
							vitaminB12: 1.31,
							sourceName: 'Swiss Food Composition Database, FSVO',
							sourceUrl: 'https://naehrwertdaten.ch'
						}
					],
					unavailable: false
				}
			})
	);
	await page.route(
		(url) => url.pathname === '/api/openfoodfacts/search',
		(route) => route.fulfill({ json: { results: [] } })
	);
	const saves: string[] = [];
	page.on('request', (request) => {
		const path = new URL(request.url()).pathname;
		if (path.startsWith('/api/swiss-foods/') && path !== '/api/swiss-foods/search') {
			saves.push(path);
		}
	});
	await gotoReady(page, '/foods');
	await page.getByPlaceholder('Search foods').fill('egg');
	await page.getByRole('button', { name: 'Add: Egg, whole, raw' }).click();

	await expect(page.locator('#name')).toHaveValue('Egg, whole, raw');
	await expect(page.locator('#brand')).toHaveValue('Swiss Food Composition Database, FSVO');
	await expect(page.locator('#servingSize')).toHaveValue('100');
	await expect(page.locator('#calories')).toHaveValue('140');
	await expect(page.locator('#barcode')).toHaveValue('');
	expect(saves).toEqual([]);

	await page.getByRole('button', { name: 'Save' }).dispatchEvent('click');
	await expect(page.getByRole('dialog')).toBeHidden();
	await page.getByPlaceholder('Search foods').fill('egg, whole');
	await expect(page.getByRole('link', { name: /^Egg, whole, raw/ })).toBeVisible();
	expect(saves).toEqual([]);
});

test('the Foods search asks Open Food Facts once typing rests and says when it gives no answer', async ({
	page
}) => {
	const asked: (string | null)[] = [];
	await page.route(
		(url) => url.pathname === '/api/openfoodfacts/search',
		(route) => {
			asked.push(new URL(route.request().url()).searchParams.get('q'));
			return route.fulfill({ json: { results: [], unavailable: true } });
		}
	);
	await gotoReady(page, '/foods');
	const search = page.getByPlaceholder('Search foods');
	await search.pressSequentially('zzzzz', { delay: 400 });
	await expect(page.getByText("Open Food Facts can't be reached right now.")).toBeVisible();
	expect(asked).toEqual(['zzzzz']);

	await search.fill('');
	await expect(page.getByText("Open Food Facts can't be reached right now.")).toHaveCount(0);
});

test('a food row opens the food and its "+" opens Log food for it', async ({ page }) => {
	await gotoReady(page, '/foods');
	await page.getByRole('button', { name: 'Log Apple' }).click();
	await expect(page.getByRole('button', { name: 'Add 100 g', exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await page.getByRole('link', { name: /^Apple/ }).click();
	await expect(page).toHaveURL(/\/foods\/[0-9a-f-]{36}$/);
	await expect(page.getByRole('heading', { level: 1, name: 'Apple' })).toBeVisible();
});
