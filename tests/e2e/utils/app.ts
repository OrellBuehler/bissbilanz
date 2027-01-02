import type { Page } from '@playwright/test';
import { FIXED_NOW } from './db';

const HINT_IDS = [
	'ai-assistant',
	'food-database',
	'getting-started',
	'goals-maintenance',
	'insights',
	'logging',
	'recipes',
	'scanning'
];

export async function prepare(page: Page, options: { fixedClock?: boolean } = {}) {
	const appOrigin = new URL(process.env.PLAYWRIGHT_TEST_BASE_URL ?? 'http://localhost:4000').origin;
	await page.route(
		(url) => url.protocol.startsWith('http') && url.origin !== appOrigin,
		(route) => route.abort()
	);
	// The server would ask the Swiss Food Composition Database live; tests that
	// need its hits stub them themselves.
	await page.route(
		(url) => url.pathname === '/api/swiss-foods/search',
		(route) => route.fulfill({ json: { results: [], unavailable: false } })
	);
	// The settings are shown as on a server without MCP, which the sign-in of an
	// assistant needs (oauth-consent).
	await page.route(
		(url) => url.pathname === '/api/mcp/status',
		(route) => route.fulfill({ status: 404 })
	);
	await page.addInitScript((ids) => {
		localStorage.setItem('bissbilanz_hints_v1', JSON.stringify(ids));
	}, HINT_IDS);
	// The app follows the colour scheme itself (System appearance); the
	// visual-*-dark projects only set prefers-color-scheme.
	if (options.fixedClock) {
		await page.clock.setFixedTime(FIXED_NOW);
	}
}

export async function gotoReady(page: Page, path: string) {
	await page.goto(path);
	await page.waitForLoadState('networkidle');
	await page.evaluate(() => document.fonts.ready);
}
