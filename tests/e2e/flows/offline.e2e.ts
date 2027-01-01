import { test, expect, type Page } from '@playwright/test';
import { resetAndSeed, listEntryNames, FIXED_DATE } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
});

test('logging offline queues the entry and syncs it after reconnecting', async ({
	page,
	context
}) => {
	await gotoReady(page, `/home?date=${FIXED_DATE}`);
	await context.setOffline(true);

	await page.getByRole('button', { name: 'Add to Lunch' }).click();
	await page.getByPlaceholder('Search foods...').fill('Apple');
	await page
		.getByRole('button', { name: /^Apple/ })
		.first()
		.click();
	await page.getByRole('dialog').getByRole('button', { name: 'Add 100 g' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
	await expect(page.getByRole('button', { name: /^Apple\s*100\s*g/ })).toBeVisible();
	expect(await listEntryNames(FIXED_DATE)).not.toContain('Apple');

	await context.setOffline(false);
	await expect.poll(() => listEntryNames(FIXED_DATE), { timeout: 20_000 }).toContain('Apple');

	await page.reload();
	await page.waitForLoadState('networkidle');
	await expect(page.getByRole('button', { name: /^Apple\s*100\s*g/ })).toBeVisible();
	expect((await listEntryNames(FIXED_DATE)).filter((n) => n === 'Apple')).toHaveLength(1);
});

const serviceWorkerReady = (page: Page) =>
	page.waitForFunction(() => navigator.serviceWorker.controller !== null);

test('the app opens, reloads and finds its foods without the server', async ({ page, context }) => {
	await gotoReady(page, '/home');
	await serviceWorkerReady(page);
	// A few seconds after the start the app copies what the server calculates for some pages.
	const lastCopy = page.waitForResponse((answer) => answer.url().includes('/settings/__data.json'));
	await page.reload();
	await lastCopy;
	await context.setOffline(true);

	await page.goto('/');
	await expect(page).toHaveURL(/\/home$/);
	await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();

	await page.goto('/foods');
	await page.reload();
	await expect(page.getByText('Apple').first()).toBeVisible();

	await page.goto('/weight');
	await expect(page.getByRole('heading', { name: 'Weight', exact: true })).toBeVisible();
	await context.setOffline(false);
});

test('a meal for the assistant waits on the device and goes out after reconnecting', async ({
	page,
	context
}) => {
	await gotoReady(page, '/ai-tasks');
	await serviceWorkerReady(page);
	await context.setOffline(true);

	await page.getByRole('button', { name: 'Capture for AI' }).click();
	await page.getByLabel('What did you eat?').fill('Two slices of pizza');
	await page.getByRole('dialog').getByRole('button', { name: 'Add to queue' }).click();
	await expect(page.getByText('Waiting to be sent')).toBeVisible();

	await page.reload();
	await expect(page.getByText('Two slices of pizza')).toBeVisible();
	await expect(page.getByText('Waiting to be sent')).toBeVisible();

	await context.setOffline(false);
	await expect(page.getByText('Waiting to be sent')).toBeHidden({ timeout: 30_000 });
	await expect(page.getByText('Two slices of pizza')).toHaveCount(1);
});
