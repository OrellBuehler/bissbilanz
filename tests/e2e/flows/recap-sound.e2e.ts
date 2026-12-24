import { expect, test, type Page } from '@playwright/test';
import { fullDiary } from '../../helpers/recap-diary';

type Host = { ready?: boolean; recapHost: { load: (payload: string) => void } };

async function openStory(page: Page, reducedMotion: 'reduce' | 'no-preference') {
	await page.emulateMedia({ reducedMotion });
	await page.addInitScript(() => {
		const host = window as unknown as Host & { RecapAndroid: object };
		host.RecapAndroid = { postMessage: () => (host.ready = true) };
	});
	await page.goto('/embed/recap');
	await page.waitForFunction(() => (window as unknown as Host).ready);
	await page.evaluate(
		(payload) => (window as unknown as Host).recapHost.load(payload),
		JSON.stringify({ input: fullDiary() })
	);
	await expect(page.locator('[data-slide=cover]')).toBeVisible();
}

test('the sound can be switched off, and stays off', async ({ page }) => {
	const on = page.getByRole('button', { name: 'Turn sound on' });
	const off = page.getByRole('button', { name: 'Turn sound off' });

	await openStory(page, 'no-preference');
	await page.keyboard.press('ArrowRight');
	await expect(off).toBeVisible();
	await off.click();
	await expect(on).toBeVisible();

	await openStory(page, 'no-preference');
	await page.keyboard.press('ArrowRight');
	await expect(page.locator('[data-slide=days]')).toBeVisible();
	await expect(on).toBeVisible();
	await on.click();
	await expect(off).toBeVisible();
});

test('without motion there is no sound to switch, and in the apps no hint', async ({ page }) => {
	await openStory(page, 'reduce');
	await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: /Turn sound/ })).toHaveCount(0);
	await expect(page.getByText('Animations are off')).toHaveCount(0);
});
