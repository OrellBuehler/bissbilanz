import { expect, test, type Page } from '@playwright/test';
import { fullDiary } from '../../helpers/recap-diary';

type Sent = { type: string; name?: string; image?: string; items?: string[] };
type Host = { sent: string[]; recapHost: { load: (payload: string) => void } };

const sent = (page: Page) =>
	page
		.evaluate(() => (window as unknown as Host).sent)
		.then((all) => all.map((m) => JSON.parse(m) as Sent));

const slide = (page: Page) => page.locator('[data-slide]').getAttribute('data-slide');

async function openStory(page: Page, path: string, input = fullDiary()) {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.addInitScript(() => {
		const host = window as unknown as Host & { RecapAndroid: object };
		host.sent = [];
		host.RecapAndroid = { postMessage: (message: string) => host.sent.push(message) };
	});
	await page.goto(path);
	await expect.poll(async () => (await sent(page)).map((m) => m.type)).toContain('ready');
	await page.evaluate(
		(payload) => (window as unknown as Host).recapHost.load(payload),
		JSON.stringify({ input })
	);
	await expect(page.locator('[data-slide=cover]')).toBeVisible();
}

test('the embedded review plays a diary, keeps it on the device and shares the chosen lines', async ({
	page
}) => {
	const requests: string[] = [];
	page.on('request', (request) => requests.push(request.url()));
	await openStory(page, '/embed/recap');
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
	await openStory(page, '/de/embed/recap');
	await page.keyboard.press('ArrowRight');
	await expect(page.getByText('stehen in deinem Tagebuch')).toBeVisible();
});

test('long food names and the edge of the phone cover no text', async ({ page }) => {
	const SAFE = 34;
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 62, bottom: SAFE } });
	const input = fullDiary();
	for (const entry of input.entries)
		if (entry.name) entry.name = `${entry.name} from the mountains, organic, 330 ml`;
	await openStory(page, '/embed/recap', input);

	const goTo = async (id: string) => {
		for (let i = 0; i < 20 && (await slide(page)) !== id; i++)
			await page.keyboard.press('ArrowRight');
		await expect(page.locator(`[data-slide=${id}]`)).toBeVisible();
	};
	await goTo('foods');
	await expect(page.getByRole('heading', { name: /…, \d+ times$/ })).toBeVisible();
	const bars = page.locator('[data-slide=foods] [data-bar]');
	const lead = (await page.locator('[data-slide=foods] .recap-lead').boundingBox())!;
	for (const bar of await bars.all()) {
		if ((await bar.evaluate((element) => getComputedStyle(element).opacity)) === '0') continue;
		const box = (await bar.boundingBox())!;
		expect(box.y + box.height).toBeLessThan(lead.y);
	}

	await goTo('macros');
	const labels = page.locator('[data-slide=macros]').getByText(/^(Protein|Carbs|Fat|Fiber)$/);
	await expect(labels).toHaveText(['Fiber', 'Fat', 'Protein', 'Carbs']);
	const lowest = (await labels.last().boundingBox())!;
	expect(lowest.y + lowest.height).toBeLessThan(page.viewportSize()!.height - SAFE);
});

test('the chosen card design is shared and remembered', async ({ page }) => {
	await openStory(page, '/embed/recap');
	const toCard = async () => {
		for (let i = 0; i < 20 && (await slide(page)) !== 'statement'; i++)
			await page.keyboard.press('ArrowRight');
	};
	const shared = async () => {
		await page.getByRole('button', { name: 'Share image' }).click();
		await expect.poll(async () => (await sent(page)).map((m) => m.type)).toContain('share');
		const image = (await sent(page)).findLast((m) => m.type === 'share')!.image!;
		await page.evaluate(() => ((window as unknown as Host).sent = []));
		return image;
	};
	await toCard();
	const designs = page.getByRole('group', { name: 'Design' });
	await expect(designs.getByRole('button')).toHaveCount(6);
	await expect(designs.getByRole('button', { name: 'Balance sheet' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await designs.getByRole('button', { name: 'Receipt' }).click();
	await expect(page.locator('[data-slide=statement]')).toBeVisible();

	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const sheet = page.getByRole('dialog');
	await expect(sheet.getByRole('button', { name: 'Receipt' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	const receipt = await shared();
	await sheet.getByRole('button', { name: 'Poster' }).click();
	expect(await shared()).not.toBe(receipt);

	await openStory(page, '/embed/recap');
	await toCard();
	await expect(designs.getByRole('button', { name: 'Poster' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
});
