import { expect, test, type Page } from '@playwright/test';
import { gotoReady, prepare } from '../utils/app';
import { stubCapability, stubChat } from '../utils/chat';
import { resetAndSeed } from '../utils/db';

const note = (page: Page) => page.getByText('The AI assistant is now enabled for you');

const unlockPending = (page: Page) =>
	page.evaluate(
		() =>
			new Promise<unknown>((resolve, reject) => {
				const open = indexedDB.open('bissbilanz');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const row = open.result
						.transaction('userPreferences')
						.objectStore('userPreferences')
						.get('me');
					row.onerror = () => reject(row.error);
					row.onsuccess = () => {
						open.result.close();
						resolve(row.result?.aiUnlockPending);
					};
				};
			})
	);

test.beforeEach(async ({ page }) => {
	await resetAndSeed();
	await prepare(page);
	await stubCapability(page, { available: false, blockedReason: 'no_access' });
	await gotoReady(page, '/home');
	await expect(note(page)).toHaveCount(0);
});

test('Today says that the assistant was enabled until the note is put away', async ({ page }) => {
	await stubCapability(page, { available: true });
	await gotoReady(page, '/home');
	await expect(note(page)).toBeVisible();

	await page.getByRole('button', { name: 'Dismiss tip' }).click();
	await expect(note(page)).toHaveCount(0);
	await gotoReady(page, '/home');
	await expect(note(page)).toHaveCount(0);
});

test('opening the chat from the note settles it', async ({ page }) => {
	await stubChat(page);
	await gotoReady(page, '/home');
	await expect(note(page)).toBeVisible();

	await page.getByRole('link', { name: 'Start a chat' }).click();
	await expect(page).toHaveURL(/\/chat/);
	await expect(page.getByRole('button', { name: 'New chat' }).first()).toBeVisible();
	await expect.poll(() => unlockPending(page)).toBe(false);
	await gotoReady(page, '/home');
	await expect(note(page)).toHaveCount(0);
});
