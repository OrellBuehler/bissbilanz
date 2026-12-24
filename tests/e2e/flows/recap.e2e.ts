import { expect, test, type Page } from '@playwright/test';
import { fullDiary } from '../../helpers/recap-diary';

type Sent = { type: string; name?: string; image?: string; items?: string[] };
type Host = { sent: string[]; recapHost: { load: (payload: string) => void } };

const sent = (page: Page) =>
	page
		.evaluate(() => (window as unknown as Host).sent)
		.then((all) => all.map((m) => JSON.parse(m) as Sent));

const slide = (page: Page) => page.locator('[data-slide]').getAttribute('data-slide');

async function openStory(page: Page, path: string, reducedMotion: 'reduce' | 'no-preference') {
	await page.emulateMedia({ reducedMotion });
	await page.addInitScript(() => {
		const host = window as unknown as Host & { RecapAndroid: object };
		host.sent = [];
		host.RecapAndroid = { postMessage: (message: string) => host.sent.push(message) };
	});
	await page.goto(path);
	await expect.poll(async () => (await sent(page)).map((m) => m.type)).toContain('ready');
	await page.evaluate(
		(payload) => (window as unknown as Host).recapHost.load(payload),
		JSON.stringify({ input: fullDiary() })
	);
	await expect(page.locator('[data-slide=cover]')).toBeVisible();
}

test('the embedded review plays a diary, keeps it on the device and shares the chosen lines', async ({
	page
}) => {
	const requests: string[] = [];
	page.on('request', (request) => requests.push(request.url()));
	await openStory(page, '/embed/recap', 'reduce');
	expect((await sent(page)).map((m) => m.type)).toContain('recap');

	const seen: (string | null)[] = [];
	while (seen.at(-1) !== 'statement' && seen.length < 20) {
		seen.push(await slide(page));
		await page.keyboard.press('ArrowRight');
	}
	expect(seen).toHaveLength(15);

	await page.getByRole('button', { name: 'Share', exact: true }).click();
	await expect(page.locator('#recap-item-sleep')).toHaveAttribute('data-state', 'unchecked');
	await expect(page.locator('#recap-item-weight')).toHaveAttribute('data-state', 'unchecked');
	await page.locator('#recap-item-sleep').click();
	await page.getByRole('button', { name: 'Share image' }).click();
	await expect.poll(async () => (await sent(page)).map((m) => m.type)).toContain('share');
	const share = (await sent(page)).find((m) => m.type === 'share')!;
	expect(share.name).toBe('bissbilanz-2026.png');
	const chosen = (await sent(page)).filter((m) => m.type === 'shareItems');
	expect(chosen).toHaveLength(1);
	expect(chosen[0].items).toContain('sleep');
	expect(Buffer.from(share.image!, 'base64').subarray(1, 4).toString()).toBe('PNG');

	const origin = new URL(page.url()).origin;
	const outside = requests.filter((url) => /^https?:/.test(url) && !url.startsWith(origin));
	expect(outside).toEqual([]);
	expect(requests.filter((url) => url.includes('/api/'))).toEqual([]);
});

test('the embedded review speaks German', async ({ page }) => {
	await openStory(page, '/de/embed/recap', 'reduce');
	await page.keyboard.press('ArrowRight');
	await expect(page.getByText('stehen in deinem Tagebuch')).toBeVisible();
});

test('the sound can be switched off, and stays off', async ({ page }) => {
	const on = page.getByRole('button', { name: 'Turn sound on' });
	const off = page.getByRole('button', { name: 'Turn sound off' });

	await openStory(page, '/embed/recap', 'no-preference');
	await page.keyboard.press('ArrowRight');
	await expect(off).toBeVisible();
	await off.click();
	await expect(on).toBeVisible();

	await openStory(page, '/embed/recap', 'no-preference');
	await page.keyboard.press('ArrowRight');
	await expect(page.locator('[data-slide=days]')).toBeVisible();
	await expect(on).toBeVisible();
	await on.click();
	await expect(off).toBeVisible();
});

test('without motion there is no sound to switch', async ({ page }) => {
	await openStory(page, '/embed/recap', 'reduce');
	await expect(page.getByRole('button', { name: /Turn sound/ })).toHaveCount(0);
});
