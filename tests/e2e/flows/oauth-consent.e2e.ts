import { test, expect, type Page } from '@playwright/test';
import { addOAuthClient } from '../utils/db';
import { gotoReady } from '../utils/app';

// Needs the server to run with LOCAL_ACCOUNTS_ENABLED=true and MCP_ENDPOINT_ENABLED=true.
const CLIENT_ID = 'e2e-consent';
const REDIRECT_URI = 'https://assistant.example/callback';

const request = new URLSearchParams({
	client_id: CLIENT_ID,
	redirect_uri: REDIRECT_URI,
	state: 'xyz',
	response_type: 'code',
	code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
	code_challenge_method: 'S256'
});
const consentUrl = `/oauth/consent?${request}`;

test.beforeEach(async ({ page }) => {
	await addOAuthClient(CLIENT_ID, REDIRECT_URI);
	await page.route('https://assistant.example/**', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<h1>Back in the assistant</h1>' })
	);
	await gotoReady(page, consentUrl);
});

test('approving an assistant leads back to it with a code', async ({ page }) => {
	await page.getByRole('button', { name: 'Approve' }).click();
	await expect(page.getByRole('heading', { name: 'Back in the assistant' })).toBeVisible();
	const back = new URL(page.url());
	expect(back.origin + back.pathname).toBe(REDIRECT_URI);
	expect(back.searchParams.get('state')).toBe('xyz');
	expect(back.searchParams.get('code')).toBeTruthy();
});

test('denying an assistant leads back to it without a code', async ({ page }) => {
	await page.getByRole('button', { name: 'Deny' }).click();
	await expect(page.getByRole('heading', { name: 'Back in the assistant' })).toBeVisible();
	const back = new URL(page.url());
	expect(back.searchParams.get('error')).toBe('access_denied');
	expect(back.searchParams.get('code')).toBeNull();
});

test('an answer that cannot be sent is said on the page', async ({ page }) => {
	await page.context().clearCookies();
	await page.getByRole('button', { name: 'Approve' }).click();
	await expect(page.getByRole('alert')).toContainText('That did not work');
	await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
});

test.describe('without a session', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	const username = () => `e2e-oauth-${Date.now().toString(36)}`;

	async function createAccount(page: Page) {
		await page.getByRole('button', { name: 'New here? Create an account' }).click();
		await page.getByLabel('Username').fill(username());
		await page.getByLabel('Password', { exact: true }).fill('three brown horses');
		await page.getByRole('button', { name: 'Create account' }).click();
	}

	for (const [from, address] of [
		['the assistant', `/api/oauth/authorize?${request}`],
		['the consent page', consentUrl]
	]) {
		test(`coming from ${from}, signing in leads to the consent page`, async ({ page }) => {
			await gotoReady(page, address);
			await expect(page).toHaveURL(/\/login\?redirect=/);
			await createAccount(page);
			await page.getByRole('button', { name: 'Approve' }).click();
			await expect(page.getByRole('heading', { name: 'Back in the assistant' })).toBeVisible();
			const back = new URL(page.url());
			expect(back.searchParams.get('state')).toBe('xyz');
			expect(back.searchParams.get('code')).toBeTruthy();
		});
	}

	test('someone who signed in meanwhile goes on without signing in again', async ({ page }) => {
		await gotoReady(page, `/api/oauth/authorize?${request}`);
		const signIn = page.url();
		await createAccount(page);
		await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
		await page.goto(signIn);
		await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
	});

	test('a provider gets the way back too', async ({ page }) => {
		await gotoReady(page, `/api/oauth/authorize?${request}`);
		const started = page.waitForRequest(/\/api\/auth\/login\?/);
		await page.getByRole('button', { name: /Infomaniak/ }).click();
		const query = new URL((await started).url()).searchParams;
		expect(query.get('provider')).toBe('infomaniak');
		expect(query.get('redirect')).toBe(`/api/oauth/authorize?${request}`);
	});
});
