import { devices, test, expect } from '@playwright/test';
import { resetAndSeed } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';
import { conversation, stubBusyChat, stubChat } from '../utils/chat';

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

test('on a desktop the list and the chat share the full width and sending moves nothing', async ({
	browser
}) => {
	const page = await browser.newPage({
		...devices['Desktop Chrome'],
		viewport: { width: 1600, height: 900 }
	});
	await prepare(page);
	await page.addInitScript(() => {
		const held = JSON.parse(localStorage.getItem('bissbilanz_hints_v1') ?? '[]') as string[];
		localStorage.setItem('bissbilanz_hints_v1', JSON.stringify([...held, 'chat-privacy']));
	});
	const title = 'today for lunch log the usual pasta salad, brunos sauce and a coffee afterwards';
	const open = conversation(title);
	await stubChat(page, {
		conversations: [open, conversation('How did my last week go?')],
		exchanges: [['log the pasta salad', 'Logged the pasta salad.']]
	});
	await gotoReady(page, `/chat/${open.id}`);

	const listHeader = page.locator('header', { hasText: 'Chats' });
	const chatHeader = page.locator('header', { hasText: title });
	const [list, chat] = [await listHeader.boundingBox(), await chatHeader.boundingBox()];
	expect(list!.y).toBeCloseTo(chat!.y, 0);
	expect(chat!.x + chat!.width).toBeGreaterThan(1500);
	const row = page.getByRole('link', { name: /today for lunch/ });
	expect((await row.boundingBox())!.height).toBeLessThan(64);

	const composer = page.locator('#chat-composer-input');
	const before = {
		header: await chatHeader.boundingBox(),
		row: await row.boundingBox(),
		composer: await composer.boundingBox()
	};
	await page.evaluate(() => {
		const seen = window as unknown as { shift: number };
		seen.shift = 0;
		new PerformanceObserver((entries) => {
			for (const entry of entries.getEntries()) {
				seen.shift += (entry as unknown as { value: number }).value;
			}
		}).observe({ type: 'layout-shift' });
	});
	await composer.fill('and an espresso');
	await composer.press('Enter');
	await expect(page.getByText('Logged.', { exact: true })).toBeVisible();
	expect({
		header: await chatHeader.boundingBox(),
		row: await row.boundingBox(),
		composer: await composer.boundingBox()
	}).toEqual(before);
	expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(
		0.02
	);
	await page.close();
});

test('messages sent while the assistant works wait, and wait for the user once it is stopped', async ({
	page
}) => {
	await prepare(page);
	const chat = await stubBusyChat(page, 'plan my week', 'Added the espresso.');
	await page.goto(`/chat/${chat.id}`);
	const composer = page.locator('#chat-composer-input');
	const stop = page.getByRole('button', { name: 'Stop the answer', exact: true });
	const send = page.getByRole('button', { name: 'Send', exact: true });
	await expect(stop).toBeVisible();
	await expect(send).toHaveCount(0);

	await composer.fill('and an espresso');
	await expect(stop).toBeVisible();
	await send.click();
	await expect(page.getByText('Queued', { exact: true })).toHaveCount(1);
	await expect(composer).toHaveValue('');
	await composer.fill('and some water');
	await send.click();
	await expect(page.getByText('Queued', { exact: true })).toHaveCount(2);

	await page.getByRole('button', { name: 'Remove', exact: true }).last().click();
	await expect(page.getByText('and some water')).toHaveCount(0);

	await stop.click();
	await expect(page.getByText('Not sent, because you stopped the assistant.')).toBeVisible();
	await expect(page.getByText('Queued', { exact: true })).toHaveCount(0);
	await page.getByRole('button', { name: 'Send again', exact: true }).click();
	await expect(page.getByText('Added the espresso.')).toBeVisible();
	await expect(page.getByText('and an espresso')).toHaveCount(1);
	expect(chat.bodies.map((body) => body.text)).toEqual([
		'and an espresso',
		'and some water',
		'and an espresso'
	]);
	expect(chat.bodies[2]).toEqual({ id: chat.bodies[0].id, text: 'and an espresso' });
});

test('an image from the clipboard is attached, copied cells are pasted as text', async ({
	page,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await prepare(page);
	await stubChat(page, { answer: 'That is porridge.' });
	await page.route(
		(url) => url.pathname === '/api/ai-tasks/photo',
		(route) =>
			route.fulfill({
				status: 201,
				json: { photoUrl: '/uploads/a.webp', photoUrls: ['/uploads/a.webp'] }
			})
	);
	const copy = (texts: Record<string, string>) =>
		page.evaluate(async (texts) => {
			const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
			const paint = canvas.getContext('2d')!;
			paint.fillStyle = 'teal';
			paint.fillRect(0, 0, 64, 64);
			const image = await new Promise<Blob>((resolve) =>
				canvas.toBlob((blob) => resolve(blob!), 'image/png')
			);
			await navigator.clipboard.write([new ClipboardItem({ 'image/png': image, ...texts })]);
		}, texts);

	await gotoReady(page, '/chat');
	await page.getByRole('button', { name: 'New chat' }).first().click();
	const composer = page.locator('#chat-composer-input');
	const photos = page.getByRole('button', { name: /^Remove photo/ });
	await composer.fill('what is this? ');

	await copy({});
	await composer.press('ControlOrMeta+v');
	await expect(photos).toHaveCount(1);
	await copy({ 'text/html': '<img src="https://example.com/porridge.png" alt="Porridge">' });
	await composer.press('ControlOrMeta+v');
	await expect(photos).toHaveCount(2);
	await expect(composer).toHaveValue('what is this? ');

	await copy({
		'text/plain': 'Oats\t60 g',
		'text/html': '<table><tr><td>Oats</td><td>60 g</td></tr></table>'
	});
	await composer.press('ControlOrMeta+v');
	await expect(composer).toHaveValue('what is this? Oats\t60 g');
	await expect(photos).toHaveCount(2);

	await photos.last().click();
	const message = page.waitForRequest((request) => /\/messages$/.test(request.url()));
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	expect((await message).postDataJSON()).toMatchObject({
		text: 'what is this? Oats\t60 g',
		imageFilenames: ['/uploads/a.webp']
	});
	await expect(page.getByText('That is porridge.')).toBeVisible();
	await expect(photos).toHaveCount(0);
});

// Real clock: with the fixed one the PATCH would be older than the seeded row and refused.
test('what the chat may do without asking is set in the chat menu and in the settings', async ({
	page
}) => {
	await prepare(page);
	const chat = conversation('How did my week go?');
	await stubChat(page, { conversations: [chat] });
	const saved = () =>
		page.waitForResponse(
			(response) =>
				response.url().endsWith('/api/preferences') && response.request().method() === 'PATCH'
		);

	await gotoReady(page, `/chat/${chat.id}`);
	await page.getByRole('button', { name: 'More actions' }).last().click();
	await page.getByRole('menuitem', { name: 'Approvals' }).click();
	const copying = page.getByRole('switch', { name: 'Make many changes at once' });
	await expect(copying).not.toBeChecked();
	const first = saved();
	await copying.click();
	expect((await first).status()).toBe(200);
	await expect(copying).toBeChecked();

	await gotoReady(page, '/settings');
	const row = page.getByRole('button', { name: /Chat approvals/ });
	await expect(row).toContainText('1 of 5 on');
	await row.click();
	const second = saved();
	await page.getByRole('switch', { name: 'Approve everything' }).click();
	expect((await second).status()).toBe(200);
	const deleting = page.getByRole('switch', { name: 'Delete diary records' });
	await expect(deleting).toBeChecked();
	await expect(deleting).toBeDisabled();
	await page.getByRole('button', { name: 'Close' }).click();
	await expect(row).toContainText('Approves everything');
});
