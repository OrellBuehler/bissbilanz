import { test, expect } from '@playwright/test';
import { addOAuthClient } from '../utils/db';
import { gotoReady } from '../utils/app';

const CLIENT_ID = 'e2e-consent';
const REDIRECT_URI = 'https://assistant.example/callback';

const consentUrl = `/oauth/consent?${new URLSearchParams({
	client_id: CLIENT_ID,
	redirect_uri: REDIRECT_URI,
	state: 'xyz',
	response_type: 'code',
	code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
	code_challenge_method: 'S256'
})}`;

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
