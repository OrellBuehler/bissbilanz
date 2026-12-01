import { test, expect } from '@playwright/test';
import { resetAndSeed } from '../utils/db';
import { prepare, gotoReady } from '../utils/app';

// The settings sections are link tabs: each click is a real navigation that
// keeps the language and adds a history entry.
const cases = [
	{
		prefix: '',
		lang: 'en',
		nav: 'Settings sections',
		general: 'General',
		reminders: 'Reminders',
		remindersHeading: 'Your reminders',
		generalHeading: 'Food & recipes'
	},
	{
		prefix: '/de',
		lang: 'de',
		nav: 'Einstellungsbereiche',
		general: 'Allgemein',
		reminders: 'Erinnerungen',
		remindersHeading: 'Deine Erinnerungen',
		generalHeading: 'Lebensmittel & Rezepte'
	}
];

for (const c of cases) {
	test(`settings tabs navigate by click (${c.lang})`, async ({ page }) => {
		await resetAndSeed();
		await prepare(page);
		await gotoReady(page, `${c.prefix}/settings`);
		const tabs = page.getByRole('navigation', { name: c.nav });

		await tabs.getByRole('link', { name: c.reminders, exact: true }).click();
		await expect(page).toHaveURL(new RegExp(`${c.prefix}/settings/reminders$`));
		await expect(page.getByRole('heading', { name: c.remindersHeading })).toBeVisible();
		await expect(tabs.getByRole('link', { name: c.reminders, exact: true })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await expect(page.locator('html')).toHaveAttribute('lang', c.lang);

		await tabs.getByRole('link', { name: c.general, exact: true }).click();
		await expect(page).toHaveURL(new RegExp(`${c.prefix}/settings$`));
		await expect(page.getByRole('heading', { name: c.generalHeading, exact: true })).toBeVisible();

		// Each tab is its own history entry.
		await page.goBack();
		await expect(page).toHaveURL(new RegExp(`${c.prefix}/settings/reminders$`));

		// The MCP tab appears only where the MCP endpoint is enabled.
		const mcp = tabs.getByRole('link', { name: 'MCP', exact: true });
		if (await mcp.count()) {
			await mcp.click();
			await expect(page).toHaveURL(new RegExp(`${c.prefix}/settings/mcp$`));
			await expect(page.locator('#mcp-status-section')).toBeVisible();
		}
	});
}
