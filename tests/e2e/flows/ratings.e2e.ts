import { test, expect } from '@playwright/test';
import { resetAndSeed, seedReadyMeals } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

const YOGURT = '/foods/00000000-0000-4000-8000-000000000102';
const YESTERDAY = '2026-03-14';

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await seedReadyMeals(YESTERDAY);
	await prepare(page, { fixedClock: true });
});

test('stars and a note are kept and can be cleared', async ({ page }) => {
	await gotoReady(page, YOGURT);
	const stars = page.getByRole('group', { name: 'Rating' });
	await expect(page.getByLabel('Note')).toHaveCount(0);
	await stars.getByRole('button', { name: '4 stars' }).click();
	await expect(page.getByText('4 of 5')).toBeVisible();
	const saved = page.waitForResponse(
		(r) =>
			r.request().method() === 'PATCH' && r.request().postData()?.includes('ratingNote') === true
	);
	await page.getByLabel('Note').fill('Good with berries');
	await page.getByLabel('Note').blur();
	expect((await saved).status()).toBe(200);

	await page.reload();
	await expect(stars.getByRole('button', { name: '4 stars' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(page.getByLabel('Note')).toHaveValue('Good with berries');

	await stars.getByRole('button', { name: '4 stars' }).click();
	await expect(page.getByText('4 of 5')).toHaveCount(0);
	await expect(page.getByLabel('Note')).toHaveValue('Good with berries');
});

test('Remove clears stars and note together, and Undo brings both back', async ({ page }) => {
	await gotoReady(page, YOGURT);
	const section = page.getByRole('region', { name: 'Rating' });
	await expect(section.getByRole('button', { name: 'Remove rating' })).toHaveCount(0);
	await section.getByRole('button', { name: '4 stars' }).click();
	await page.getByLabel('Note').fill('Good with berries');

	const cleared = page.waitForRequest(
		(r) => r.method() === 'PATCH' && r.postData() === '{"rating":null,"ratingNote":null}'
	);
	await section.getByRole('button', { name: 'Remove rating' }).click();
	await cleared;
	await expect(page.getByText('4 of 5')).toHaveCount(0);
	await expect(page.getByLabel('Note')).toHaveCount(0);

	await section.getByRole('button', { name: 'Undo' }).click();
	await expect(page.getByText('4 of 5')).toBeVisible();
	await expect(page.getByLabel('Note')).toHaveValue('Good with berries');

	const again = page.waitForResponse(
		(r) => r.request().postData() === '{"rating":null,"ratingNote":null}'
	);
	await section.getByRole('button', { name: 'Remove rating' }).click();
	expect((await again).status()).toBe(200);
	await page.reload();
	await expect(section.getByRole('button', { name: '4 stars' })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
	await expect(section.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('a recipe shows its stars at once', async ({ page }) => {
	await gotoReady(page, '/recipes');
	await page
		.getByRole('link', { name: /Chicken/ })
		.first()
		.click();
	const section = page.getByRole('region', { name: 'Rating' });
	await section.getByRole('button', { name: '3 stars' }).click();
	await expect(section.getByText('3 of 5')).toBeVisible();
	await section.getByRole('button', { name: 'Remove rating' }).click();
	await expect(section.getByText('3 of 5')).toHaveCount(0);
});

test('the Rated tab groups by stars and searches only rated foods', async ({ page }) => {
	await gotoReady(page, '/foods');
	await page.getByRole('tab', { name: /^Rated/ }).click();
	await expect(page.getByRole('heading', { name: '5 stars' })).toBeVisible();
	await expect(page.getByText('“Creamy, order again”')).toBeVisible();
	await expect(page.getByText('Greek Yogurt')).toHaveCount(0);

	await page.getByPlaceholder('Search foods').fill('yogurt');
	await expect(page.getByText('No rated food matches “yogurt”')).toBeVisible();
	await page.getByRole('button', { name: 'Search all foods' }).click();
	await expect(page.getByText('Greek Yogurt')).toBeVisible();
});

test('Today asks once about the biggest unrated meal of yesterday', async ({ page }) => {
	await gotoReady(page, '/home');
	const question = page.getByRole('region', { name: 'How was it?' });
	await expect(question.getByRole('link', { name: 'Chili sin Carne' })).toBeVisible();
	await question.getByRole('button', { name: '2 stars' }).click();
	await expect(page.getByText('Chili sin Carne: 2 of 5 stars')).toBeVisible();
	await expect(question).toHaveCount(0);
	await page.getByRole('button', { name: 'Add note' }).click();
	await expect(page.getByLabel('Note', { exact: true })).toBeVisible();
	await expect(page.getByText('2 of 5', { exact: true })).toBeVisible();
});
