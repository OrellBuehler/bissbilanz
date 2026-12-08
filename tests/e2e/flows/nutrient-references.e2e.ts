import { test, expect, type Page } from '@playwright/test';
import { resetAndSeed, seedCalciumDays } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

const daysBeforeToday = (count: number) =>
	Array.from({ length: count }, (_, i) =>
		new Date(Date.now() - (i + 1) * 86_400_000).toISOString().slice(0, 10)
	);

const adequacyCard = async (page: Page) => {
	await gotoReady(page, '/insights?tab=nutrition&range=30');
	const card = page
		.locator('section, article, div')
		.filter({ has: page.getByText('Nutrient Adequacy', { exact: true }) })
		.filter({ hasText: 'Calcium' })
		.last();
	await expect(card).toBeVisible();
	return card;
};

// Real clock: with the fixed one the PATCH would be older than the seeded row and refused,
// so the diary is seeded on the days before the real today.
test('the nutrient adequacy card follows the reference values setting', async ({ page }) => {
	await resetAndSeed({ seedEntries: false });
	// 2 × 450 mg a day: between the US EAR (800) and RDA (1000), below the Swiss 950.
	await seedCalciumDays(daysBeforeToday(7), 450);
	await prepare(page);

	let card = await adequacyCard(page);
	await expect(card.getByText(/EAR\/RDA\/AI references for/)).toBeVisible();
	await expect(card.getByText(/Uncertain \(between EAR and RDA\) · 900 mg/)).toBeVisible();

	await gotoReady(page, '/settings');
	const row = page.getByRole('button', { name: /Reference values/ });
	await expect(row).toContainText('US (DRI)');
	await row.click();
	const saved = page.waitForResponse(
		(response) =>
			response.url().endsWith('/api/preferences') && response.request().method() === 'PATCH'
	);
	await page.getByRole('menuitemradio', { name: 'Switzerland (FSVO)' }).click();
	const response = await saved;
	expect(response.status()).toBe(200);
	expect(JSON.parse(response.request().postData() ?? '{}')).toEqual({
		nutrientReferenceSet: 'ch'
	});
	await expect(row).toContainText('Switzerland (FSVO)');
	await expect(page.getByText(/The Swiss values are for adults/)).toBeVisible();

	card = await adequacyCard(page);
	await expect(card.getByText(/Swiss reference values \(FSVO 2022/)).toBeVisible();
	await expect(card.getByText(/Below the recommended intake · 900 mg/)).toBeVisible();
	await expect(card.getByText('95%').first()).toBeVisible();
});
