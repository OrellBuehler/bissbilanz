import { test, expect, type Page, type Route } from '@playwright/test';
import { resetAndSeed } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
});

test('create a recipe from existing foods', async ({ page }) => {
	await gotoReady(page, '/recipes');
	await page.getByRole('button', { name: 'New Recipe' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByPlaceholder('Recipe name').fill('Apple Porridge');
	await dialog.getByRole('combobox').first().dispatchEvent('click');
	await page.getByRole('option', { name: /Apple/ }).click();
	await dialog.getByPlaceholder('Qty').fill('200');
	await dialog.getByRole('button', { name: 'Save recipe' }).dispatchEvent('click');
	// The row shows one serving: its macros and the calories (52 kcal/100 g × 200 g),
	// and only once, after the server copy replaced the optimistic one.
	await expect(page.getByRole('link', { name: /^Apple Porridge.*104 kcal$/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /^Apple Porridge/ })).toHaveCount(1);
});

const swissApple = {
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
};

const offJuice = {
	barcode: '7610000000001',
	name: 'Apple juice',
	brand: 'Orchard',
	servingSize: 100,
	servingUnit: 'ml',
	calories: 46,
	protein: 0.1,
	carbs: 11,
	fat: 0.1,
	fiber: 0.2
};

async function stubExternalFoods(page: Page) {
	await page.route(
		(url) => url.pathname === '/api/swiss-foods/search',
		(route) => route.fulfill({ json: { results: [swissApple], unavailable: false } })
	);
	await page.route(
		(url) => url.pathname === '/api/openfoodfacts/search',
		(route) => route.fulfill({ json: { results: [offJuice] } })
	);
}

// The server would read the record from the external source live; this creates the copy it would.
async function createCopy(page: Page, route: Route, food: Record<string, unknown>) {
	const created = await page.evaluate(async (body) => {
		const response = await fetch('/api/foods', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		return { status: response.status, json: await response.json() };
	}, food);
	await route.fulfill(created);
}

async function openIngredientPicker(page: Page, recipeName = 'Apple Compote') {
	await gotoReady(page, '/recipes');
	await page.getByRole('button', { name: 'New Recipe' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByPlaceholder('Recipe name').fill(recipeName);
	await dialog.getByRole('combobox').first().dispatchEvent('click');
	return dialog;
}

test('an ingredient search lists own foods, then the Swiss Food Composition Database, then Open Food Facts', async ({
	page
}) => {
	await stubExternalFoods(page);
	const dialog = await openIngredientPicker(page);
	await page.getByPlaceholder('Search foods...').fill('Apple');
	const list = page.getByRole('listbox');
	await expect(list.getByRole('option', { name: /Apple juice/ })).toBeVisible();
	await expect(list.getByRole('link', { name: 'naehrwertdaten.ch' })).toHaveAttribute(
		'href',
		'https://naehrwertdaten.ch'
	);
	const text = (await list.innerText()).toLowerCase();
	const at = (needle: string) => text.indexOf(needle.toLowerCase());
	expect(at('Apple')).toBeLessThan(at('Swiss Food Composition Database'));
	expect(at('Swiss Food Composition Database')).toBeLessThan(at('Apple, raw'));
	expect(at('Apple, raw')).toBeLessThan(at('From Open Food Facts'));
	expect(at('From Open Food Facts')).toBeLessThan(at('Apple juice'));
	await expect(dialog.getByRole('combobox').first()).toHaveAccessibleName('Select food');
});

test('picking a Swiss food copies it into the foods and uses it as the ingredient', async ({
	page
}) => {
	await stubExternalFoods(page);
	const saves: string[] = [];
	await page.route(
		(url) => url.pathname === '/api/swiss-foods/1/save',
		async (route) => {
			const url = new URL(route.request().url());
			saves.push(`${route.request().method()} ${url.pathname}${url.search}`);
			const { name, brand, servingSize, servingUnit, calories, protein, carbs, fat, fiber } =
				swissApple;
			await createCopy(page, route, {
				name,
				brand,
				servingSize,
				servingUnit,
				calories,
				protein,
				carbs,
				fat,
				fiber
			});
		}
	);
	const dialog = await openIngredientPicker(page);
	await page.getByPlaceholder('Search foods...').fill('Apple');
	await page.getByRole('option', { name: /Apple, raw/ }).click();
	expect(saves).toEqual(['POST /api/swiss-foods/1/save?lang=en']);
	await expect(dialog.getByRole('combobox').first()).toHaveAccessibleName(
		'Select food: Apple, raw'
	);
	await dialog.getByPlaceholder('Qty').fill('200');
	await dialog.getByRole('button', { name: 'Save recipe' }).dispatchEvent('click');
	await expect(page.getByRole('link', { name: /^Apple Compote.*108 kcal$/ })).toBeVisible();
});

test('picking an Open Food Facts product copies it into the foods and uses it as the ingredient', async ({
	page
}) => {
	await stubExternalFoods(page);
	const saves: string[] = [];
	await page.route(
		(url) => url.pathname === `/api/openfoodfacts/${offJuice.barcode}/save`,
		async (route) => {
			saves.push(route.request().method());
			await createCopy(page, route, offJuice);
		}
	);
	const dialog = await openIngredientPicker(page);
	await page.getByPlaceholder('Search foods...').fill('Apple');
	await page.getByRole('option', { name: /Apple juice/ }).click();
	expect(saves).toEqual(['POST']);
	await expect(dialog.getByRole('combobox').first()).toHaveAccessibleName(
		'Select food: Apple juice'
	);
	await expect(dialog.getByRole('combobox', { name: 'Unit · Apple juice' })).toHaveText('ml');
});

test('a Swiss food the database cannot hand over leaves the ingredient empty and says so', async ({
	page
}) => {
	await stubExternalFoods(page);
	await page.route(
		(url) => url.pathname === '/api/swiss-foods/1/save',
		(route) => route.fulfill({ status: 503, json: { error: 'unavailable' } })
	);
	const dialog = await openIngredientPicker(page);
	await page.getByPlaceholder('Search foods...').fill('Apple');
	await page.getByRole('option', { name: /Apple, raw/ }).click();
	await expect(
		page.getByText('Could not add this food from the Swiss Food Composition Database.')
	).toBeVisible();
	await expect(dialog.getByRole('combobox').first()).toHaveAccessibleName('Select food');
});

test('offline the ingredient picker lists only the own foods', async ({ page, context }) => {
	await stubExternalFoods(page);
	await openIngredientPicker(page);
	await context.setOffline(true);
	await page.getByPlaceholder('Search foods...').fill('Apple');
	await expect(page.getByRole('option')).toHaveCount(1);
	await page.waitForTimeout(800);
	await expect(page.getByRole('option')).toHaveCount(1);
	await expect(page.getByText('Swiss Food Composition Database')).toHaveCount(0);
	await expect(page.getByText('From Open Food Facts')).toHaveCount(0);
	await context.setOffline(false);
});
