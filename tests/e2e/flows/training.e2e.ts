import { test, expect } from '@playwright/test';
import { resetAndSeed, listWorkouts } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
});

test('a workout is logged set by set and survives a reload and being offline', async ({
	page,
	context
}) => {
	await gotoReady(page, '/settings');
	await expect(page.getByRole('link', { name: 'Training' })).toHaveCount(0);
	await page.getByRole('switch', { name: 'Log workouts and cardio' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Instead of Foods' }).click();
	await page.getByRole('navigation').getByRole('link', { name: 'Training' }).click();

	await page.getByRole('button', { name: 'Start workout' }).click();
	await page.getByRole('button', { name: 'Add exercise' }).click();
	await page.getByPlaceholder('Search exercises').fill('bench press');
	await page
		.getByRole('dialog')
		.getByRole('button', { name: /^Bench press/ })
		.click();

	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await expect(page.getByText('Enter a weight first')).toBeVisible();
	await page.keyboard.type('60');
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await expect(page.getByTestId('set-position')).toHaveText('Set 2 of 3');
	await expect(page.getByTestId('rest-strip')).toBeVisible();

	await page.getByRole('button', { name: 'Reps +' }).click();
	await page.reload();
	await expect(page.getByTestId('set-position')).toHaveText('Set 2 of 3');
	await expect(page.getByTestId('rest-strip')).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'Reps' })).toHaveValue('9');

	await context.setOffline(true);
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'All sets done' })).toBeVisible();
	await page.getByRole('button', { name: '2', exact: true }).click();
	await page.getByRole('button', { name: 'Finish workout' }).click();
	await expect(page.getByText('60 kg × 8')).toBeVisible();
	expect((await listWorkouts()).filter((w) => w.endedAt)).toHaveLength(0);

	await context.setOffline(false);
	await expect
		.poll(async () => (await listWorkouts()).filter((w) => w.endedAt).length, { timeout: 20_000 })
		.toBe(1);
	const [workout, ...others] = await listWorkouts();
	expect(others).toHaveLength(0);
	const [item] = (workout.doc as { items: { sets: { actual: unknown; effort: unknown }[] }[] })
		.items;
	expect(item.sets.map((s) => s.actual)).toEqual([
		expect.objectContaining({ kg: 60, reps: 8 }),
		expect.objectContaining({ kg: 60, reps: 9 }),
		expect.objectContaining({ kg: 60, reps: 8 })
	]);
	expect(item.sets.at(-1)!.effort).toBe(2);
});

test('a run is logged by hand with its minutes and calories', async ({ page }) => {
	await gotoReady(page, '/settings');
	await page.getByRole('switch', { name: 'Log workouts and cardio' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Only under More' }).click();
	await page.getByRole('button', { name: 'More', exact: true }).click();
	await page.getByRole('dialog').getByRole('link', { name: 'Training' }).click();

	await page.getByRole('button', { name: 'Log cardio' }).click();
	const form = page.getByRole('dialog');
	await form.getByRole('textbox', { name: /^Time/ }).fill('35');
	await form.getByLabel('Distance').fill('6.5');
	await form.getByRole('radio', { name: /^Moderate/ }).click();
	await expect(form.getByText(/^About \d+ kcal/)).toBeVisible();
	await form.getByRole('button', { name: 'Log', exact: true }).click();

	const run = page.getByRole('link', { name: /^Running/ });
	await expect(run).toContainText('35 min');
	await run.click();
	await expect(page.getByText('6.5 km')).toBeVisible();
	await expect.poll(async () => (await listWorkouts()).length, { timeout: 20_000 }).toBe(1);
	const [workout] = await listWorkouts();
	expect(workout.netKcal).toBeGreaterThan(200);
	expect(workout.doc).toMatchObject({
		activity: 'running',
		distanceM: 6500,
		cardio: { moderateMin: 35 }
	});
});

test('tabs and Today stay as they are until the user changes them', async ({ page }) => {
	const tabs = page.getByRole('navigation').getByRole('link');
	const card = page.getByRole('region', { name: 'Training' });
	const savedOrder = () =>
		page.evaluate(
			async () =>
				(await (await fetch('/api/preferences')).json()).preferences.widgetOrder as string[]
		);
	await gotoReady(page, '/home');
	const before = await tabs.allInnerTexts();

	await gotoReady(page, '/settings');
	await page.getByRole('button', { name: /^Dashboard layout/ }).click();
	const layout = page.getByRole('dialog', { name: 'Dashboard layout' });
	await expect(layout.getByRole('switch', { name: 'Sleep' })).toBeVisible();
	await expect(layout.getByRole('switch', { name: 'Training' })).toHaveCount(0);
	await page.keyboard.press('Escape');

	await page.getByRole('switch', { name: 'Log workouts and cardio' }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('switch', { name: 'Training on Today' })).not.toBeChecked();
	await gotoReady(page, '/home');
	expect(await tabs.allInnerTexts()).toEqual(before);
	await expect(card).toHaveCount(0);
	expect(await savedOrder()).not.toContain('training');

	await gotoReady(page, '/settings');
	await page.getByRole('switch', { name: 'Training on Today' }).click();
	await page.getByRole('button', { name: /^Dashboard layout/ }).click();
	await expect(layout.getByRole('switch', { name: 'Training' })).toBeChecked();
	const item = layout.locator('.ssl-item').filter({ hasText: 'Training' });
	await item.focus();
	for (const key of ['Space', 'ArrowUp', 'ArrowUp', 'Space']) {
		await page.keyboard.press(key);
		await page.waitForTimeout(300);
	}
	await expect
		.poll(async () => (await savedOrder()).filter((k) => ['training', 'water'].includes(k)))
		.toEqual(['training', 'water']);

	await gotoReady(page, '/home');
	await expect(card.getByText('No workout logged')).toBeVisible();
	expect((await card.boundingBox())!.y).toBeLessThan(
		(await page.getByRole('region', { name: 'Water' }).boundingBox())!.y
	);
	await card.getByRole('link', { name: 'Log a workout' }).click();
	await page.getByRole('button', { name: 'Start workout' }).click();
	await expect(page).toHaveURL(/\/training\/workout/);
	await gotoReady(page, '/home');
	await card.getByRole('link', { name: /Workout running/ }).click();
	await expect(page).toHaveURL(/\/training\/workout/);

	await gotoReady(page, '/training');
	await page.getByRole('button', { name: 'Log cardio' }).click();
	const form = page.getByRole('dialog');
	await form.getByRole('textbox', { name: /^Time/ }).fill('35');
	await form.getByLabel('Distance').fill('6.5');
	await form.getByRole('button', { name: 'Log', exact: true }).click();
	await expect(page.getByRole('link', { name: /^Running/ })).toBeVisible();
	await gotoReady(page, '/home');
	const run = card.getByRole('link', { name: /^Running/ });
	await expect(run).toContainText('6.5 km');
	await expect(run).toContainText('35 min');
	await expect(card.getByRole('link', { name: /Workout running/ })).toBeVisible();
	await run.click();
	await expect(page).toHaveURL(/\/training\/[0-9a-f-]{36}/);
});
