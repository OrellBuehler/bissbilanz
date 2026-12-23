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

test('a search lists own foods, then the Swiss Food Composition Database, then Open Food Facts', async ({
	page
}) => {
	await page.route(
		(url) => url.pathname === '/api/swiss-foods/search',
		(route) =>
			route.fulfill({
				json: {
					results: [
						{
							id: '1',
							name: 'Apple, raw',
							brand: 'Swiss Food Composition Database, FSVO',
							category: 'Fruit',
							generic: true,
							language: 'en',
							servingSize: 100,
							servingUnit: 'g',
							calories: 54,
							protein: 0.3,
							carbs: 12.4,
							fat: 0.2,
							fiber: 2.2,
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
		(route) =>
			route.fulfill({
				json: { results: [{ barcode: '7610000000001', name: 'Apple juice', brand: 'Orchard' }] }
			})
	);
	await page.getByPlaceholder('Search foods...').fill('Apple');
	const panel = page.getByRole('tabpanel');
	await expect(panel.getByText('Apple juice')).toBeVisible();
	await expect(panel.getByRole('link', { name: 'naehrwertdaten.ch' })).toHaveAttribute(
		'href',
		'https://naehrwertdaten.ch'
	);
	const text = (await panel.innerText()).toLowerCase();
	const at = (needle: string) => text.indexOf(needle.toLowerCase());
	expect(at('Apple')).toBeLessThan(at('Swiss Food Composition Database'));
	expect(at('Swiss Food Composition Database')).toBeLessThan(at('Apple, raw'));
	expect(at('Apple, raw')).toBeLessThan(at('From catalog'));
	expect(at('From catalog')).toBeLessThan(at('Apple juice'));
});

test('Open Food Facts is asked once typing rests, and a search it does not answer says so', async ({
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
	await page.getByPlaceholder('Search foods...').pressSequentially('zzzzz', { delay: 400 });
	const panel = page.getByRole('tabpanel');
	await expect(panel.getByText("Open Food Facts can't be reached right now.")).toBeVisible();
	await expect(panel.getByRole('button', { name: 'Create food' })).toBeVisible();
	expect(asked).toEqual(['zzzzz']);
});

test('the "+" of a Swiss food copies it into the foods and logs it', async ({ page }) => {
	const egg = {
		name: 'Egg, whole, raw',
		brand: 'Swiss Food Composition Database, FSVO',
		servingSize: 100,
		servingUnit: 'g',
		calories: 140,
		protein: 12.6,
		carbs: 0.3,
		fat: 9.8,
		fiber: 0
	};
	await page.route(
		(url) => url.pathname === '/api/swiss-foods/search',
		(route) =>
			route.fulfill({
				json: {
					results: [
						{
							id: '290',
							...egg,
							category: 'Eggs',
							generic: true,
							language: 'en',
							sourceName: egg.brand,
							sourceUrl: 'https://naehrwertdaten.ch'
						}
					],
					unavailable: false
				}
			})
	);
	// The server would read the record from the database live; this creates the copy it would.
	const saves: string[] = [];
	await page.route(
		(url) => url.pathname.startsWith('/api/swiss-foods/290/'),
		async (route) => {
			const url = new URL(route.request().url());
			saves.push(`${route.request().method()} ${url.pathname}${url.search}`);
			const created = await page.evaluate(async (body) => {
				const response = await fetch('/api/foods', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(body)
				});
				return { status: response.status, json: await response.json() };
			}, egg);
			await route.fulfill(created);
		}
	);
	await page.getByPlaceholder('Search foods...').fill('egg');
	await page.getByRole('button', { name: 'Add one serving of Egg, whole, raw' }).click();
	await expect(page.getByText('Egg, whole, raw added to Lunch')).toBeVisible();
	expect(saves).toEqual(['POST /api/swiss-foods/290/save?lang=en']);
});
