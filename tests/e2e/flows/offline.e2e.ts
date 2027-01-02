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
	const lastCopy = page.waitForResponse((answer) => answer.url().includes('/api/maintenance'));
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

	for (const [path, title] of [
		['/insights', 'Insights'],
		['/maintenance', 'Maintenance Calculator'],
		['/settings', 'Settings'],
		['/de/settings/security', 'Einstellungen']
	]) {
		await page.goto(path);
		await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
	}
	await page.goto('/history');
	await expect(page.getByRole('main').getByText('History', { exact: true })).toBeVisible();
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

test('a food created without the server keeps its photo and brings it along later', async ({
	page,
	context
}) => {
	await gotoReady(page, '/foods');
	await serviceWorkerReady(page);
	await context.setOffline(true);

	await page.getByRole('button', { name: 'Create', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Create food' }).click();
	const form = page.getByRole('dialog');
	await form.locator('input[type="file"]').setInputFiles('static/icon-192.png');
	await expect(form.locator('img')).toHaveAttribute('src', /^data:image\//);
	await form.locator('#name').fill('Almond Butter');
	for (const [field, value] of Object.entries({
		servingSize: '100',
		calories: '600',
		protein: '21',
		carbs: '19',
		fat: '53',
		fiber: '10'
	})) {
		await form.locator(`#${field}`).fill(value);
	}
	await form.getByRole('button', { name: 'Save' }).dispatchEvent('click');
	await expect(form).toBeHidden();

	const row = page.getByRole('link', { name: /^Almond Butter/ });
	const photo = page.getByRole('main').locator('img');
	await page.reload();
	await row.click();
	await expect(page.getByRole('heading', { name: 'Almond Butter' })).toBeVisible();
	await expect(photo).toHaveAttribute('src', /^data:image\//);
	await page.goBack();
	const localAddress = await row.getAttribute('href');

	await context.setOffline(false);
	await expect(row).not.toHaveAttribute('href', localAddress!, { timeout: 30_000 });
	await expect(row).toHaveCount(1);
	await row.click();
	await expect(photo).toHaveAttribute('src', /^\/uploads\/.+\.webp$/);
});
