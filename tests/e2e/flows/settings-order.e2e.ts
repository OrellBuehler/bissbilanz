import { test, expect, type Locator, type Page } from '@playwright/test';
import { resetAndSeed } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
	await gotoReady(page, '/settings');
});

const savedOrder = (page: Page, key: 'mealOrder' | 'widgetOrder') =>
	page.evaluate(
		async (k) => (await (await fetch('/api/preferences')).json()).preferences[k] as string[],
		key
	);

const names = (list: Locator) => list.locator('.ssl-item .type-body').allInnerTexts();

const centre = async (locator: Locator) => {
	const box = await locator.boundingBox();
	if (!box) throw new Error('not on screen');
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const pressSlowly = async (page: Page, ...keys: string[]) => {
	for (const key of keys) {
		await page.keyboard.press(key);
		await page.waitForTimeout(300);
	}
};

const rowTop = async (list: Locator, name: string) =>
	(await list.locator('.ssl-item').filter({ hasText: name }).first().boundingBox())!.y;

const handle = (list: Locator, name: string) =>
	list.locator('.ssl-item').filter({ hasText: name }).locator('.cursor-grab');

test('a meal dragged by its handle follows the pointer and keeps its new place', async ({
	page
}) => {
	const list = page.locator('#settings-food .ssl-root, .ssl-root').first();
	await handle(list, 'Dinner').scrollIntoViewIfNeeded();
	expect(await names(list)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snacks']);

	const from = await centre(handle(list, 'Dinner'));
	const to = await centre(handle(list, 'Breakfast'));
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x, from.y - 20, { steps: 5 });
	await page.mouse.move(to.x, to.y - 4, { steps: 15 });
	await page.mouse.up();

	await expect.poll(() => names(list)).toEqual(['Dinner', 'Breakfast', 'Lunch', 'Snacks']);
	await expect
		.poll(() => savedOrder(page, 'mealOrder'))
		.toEqual(['Dinner', 'Breakfast', 'Lunch', 'Snacks']);
});

test('a meal moves with the keyboard, and Escape puts it back', async ({ page }) => {
	const list = page.locator('.ssl-root').first();
	const before = await savedOrder(page, 'mealOrder');
	const item = list.locator('.ssl-item').filter({ hasText: 'Lunch' });

	await item.focus();
	await pressSlowly(page, 'Space', 'ArrowDown');
	expect(await rowTop(list, 'Dinner')).toBeLessThan(await rowTop(list, 'Lunch'));
	await pressSlowly(page, 'Escape');
	await page.waitForTimeout(500);
	expect(await names(list)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snacks']);
	expect(await savedOrder(page, 'mealOrder')).toEqual(before);

	await item.focus();
	await pressSlowly(page, 'Space', 'ArrowDown', 'Space');
	await expect.poll(() => names(list)).toEqual(['Breakfast', 'Dinner', 'Lunch', 'Snacks']);
	await expect
		.poll(() => savedOrder(page, 'mealOrder'))
		.toEqual(['Breakfast', 'Dinner', 'Lunch', 'Snacks']);
});

test('a dashboard section dragged to the edge of the sheet scrolls it on', async ({ page }) => {
	await page.getByRole('button', { name: /Dashboard layout/ }).click();
	const sheet = page.getByRole('dialog', { name: 'Dashboard layout' });
	const list = sheet.locator('.ssl-root');
	await expect(list).toBeVisible();
	await page.waitForTimeout(500);
	const before = await names(list);
	const first = before[0];
	const last = before.at(-1)!;
	await expect(handle(list, last)).not.toBeInViewport();

	const sheetTop = (await sheet.boundingBox())!.y;
	const from = await centre(handle(list, first));
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x, from.y + 20, { steps: 5 });
	const mid = from.y + 150;
	await page.mouse.move(from.x, mid, { steps: 10 });
	const dragged = list.locator('.ssl-item[data-drag-state*="ptr"]');
	const box = await dragged.boundingBox();
	expect(Math.abs(box!.y + box!.height / 2 - mid)).toBeLessThan(40);

	const bottom = page.viewportSize()!.height - 12;
	await page.mouse.move(from.x, bottom, { steps: 10 });
	await page.waitForTimeout(100);
	await page.mouse.move(from.x + 1, bottom);
	await expect(handle(list, last).last()).toBeInViewport({ timeout: 10_000 });
	expect((await sheet.boundingBox())!.y).toBe(sheetTop);
	await page.waitForTimeout(300);
	await page.mouse.up();

	await expect.poll(async () => (await names(list)).indexOf(first)).toBeGreaterThan(5);
	const after = await names(list);
	expect([...after].sort()).toEqual([...before].sort());
	await expect
		.poll(async () => (await savedOrder(page, 'widgetOrder')).length)
		.toBeGreaterThan(before.length);
});
