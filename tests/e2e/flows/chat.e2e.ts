import { test, expect } from '@playwright/test';
import { resetAndSeed } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';
import { stubChat } from '../utils/chat';

test.beforeEach(async () => {
	await resetAndSeed();
});

test('the first message of a new chat is sent, answered and leaves the page usable', async ({
	page
}) => {
	await prepare(page);
	const chat = await stubChat(page, { answer: 'Logged 200 g of brisket.' });
	await page.addInitScript(() => {
		const counter = window as unknown as { historyWrites: number };
		counter.historyWrites = 0;
		const replace = history.replaceState.bind(history);
		history.replaceState = (...args) => {
			counter.historyWrites++;
			// A runaway loop must fail the test, not hang the browser.
			if (counter.historyWrites > 200) throw new Error('history.replaceState runs in a loop');
			replace(...args);
		};
	});
	await gotoReady(page, '/chat');
	await page.getByRole('button', { name: 'New chat' }).first().click();

	const composer = page.locator('#chat-composer-input');
	await composer.fill('please log 200g brisket');
	await page.getByRole('button', { name: 'Send', exact: true }).click();

	await expect(page.getByText('Logged 200 g of brisket.')).toBeVisible();
	await expect(page.getByText('Sending…')).toHaveCount(0);
	expect(chat.sent).toEqual(['please log 200g brisket']);
	await expect(page).toHaveURL(new RegExp(`/chat/${chat.created[0]}$`));
	const writes = await page.evaluate(
		() => (window as unknown as { historyWrites: number }).historyWrites
	);
	expect(writes).toBeLessThan(20);
});
