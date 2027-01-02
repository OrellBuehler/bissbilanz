import { test, expect } from '@playwright/test';
import { resetAndSeed, seedReadyMeals } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

test.use({ timezoneId: 'UTC' });

// Real clock: with the fixed one the PATCH would be older than the seeded row and refused.
test('"How was it?" can be switched off in the dashboard layout', async ({ page }) => {
	await resetAndSeed();
	await seedReadyMeals(new Date(Date.now() - 86_400_000).toISOString().slice(0, 10));
	await prepare(page);

	const question = page.getByRole('region', { name: 'How was it?' });
	const openLayout = async () => {
		await gotoReady(page, '/settings');
		await page.getByRole('button', { name: /Dashboard layout/ }).click();
		return page.getByRole('switch', { name: 'How was it?' });
	};
	const flip = async () => {
		const toggle = await openLayout();
		const saved = page.waitForResponse(
			(response) =>
				response.url().endsWith('/api/preferences') && response.request().method() === 'PATCH'
		);
		await toggle.click();
		const response = await saved;
		expect(response.status()).toBe(200);
		return response.request().postDataJSON();
	};

	await gotoReady(page, '/home');
	await expect(question.getByRole('link', { name: 'Chili sin Carne' })).toBeVisible();

	expect(await flip()).toEqual({ showRatingPromptWidget: false });
	await gotoReady(page, '/home');
	await expect(page.getByText('kcal left', { exact: true })).toBeVisible();
	await expect(question).toHaveCount(0);

	expect(await flip()).toEqual({ showRatingPromptWidget: true });
	await gotoReady(page, '/home');
	await expect(question.getByRole('link', { name: 'Chili sin Carne' })).toBeVisible();
});
