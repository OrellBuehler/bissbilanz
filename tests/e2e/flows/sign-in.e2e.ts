import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { totpCode, totpStep } from '../../../src/lib/server/local-auth/totp';
import { gotoReady, prepare } from '../utils/app';
import { endConfirmations } from '../utils/db';

// Needs the server to run with LOCAL_ACCOUNTS_ENABLED=true.
const PASSWORD = 'three brown horses';
const newUsername = () => `e2e-${Date.now().toString(36)}`;

test.use({ storageState: { cookies: [], origins: [] } });

/** A device with a fingerprint sensor that always recognizes its owner. */
async function addAuthenticator(context: BrowserContext, page: Page) {
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			automaticPresenceSimulation: true
		}
	});
}

const signOut = (context: BrowserContext) => context.clearCookies();

async function fillSignIn(page: Page, username: string, password = PASSWORD) {
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password', { exact: true }).fill(password);
}

async function codePageReady(page: Page) {
	await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
	await expect(page.getByLabel('Code', { exact: true })).toBeFocused();
}

async function createAccount(page: Page, username: string) {
	await gotoReady(page, '/login');
	await page.getByRole('button', { name: 'New here? Create an account' }).click();
	await fillSignIn(page, username);
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(page).toHaveURL(/\/home$/);
}

test('an account of the server’s own: create, two factors, recovery code, passkey', async ({
	page,
	context
}) => {
	const username = newUsername();
	await prepare(page);
	await addAuthenticator(context, page);
	await createAccount(page, username);

	await test.step('a wrong password is refused, the right one signs in', async () => {
		await signOut(context);
		await gotoReady(page, '/login');
		await fillSignIn(page, username, 'not the password');
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
		await expect(page.getByTestId('signin-problem')).toContainText('Wrong username or password');
		await fillSignIn(page, username);
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
		await expect(page).toHaveURL(/\/home$/);
	});

	let secret = '';
	let recoveryCode = '';
	await test.step('two-factor sign-in is set up with a code and gives recovery codes', async () => {
		await gotoReady(page, '/settings/security');
		const section = page.locator('#security-2fa');
		await section.getByRole('button', { name: 'Set up' }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByRole('img', { name: /QR code/ })).toBeVisible();
		secret = (await dialog.locator('code').innerText()).replaceAll(' ', '');
		await dialog.getByLabel('Code from the app').fill(totpCode(secret, totpStep(Date.now()) - 1));
		await dialog.getByRole('button', { name: 'Turn on' }).click();
		const codes = dialog.getByTestId('recovery-codes').locator('li');
		await expect(codes).toHaveCount(10);
		recoveryCode = await codes.first().innerText();
		await dialog.getByRole('button', { name: 'Done' }).click();
		await expect(section.getByText('10 left')).toBeVisible();
	});

	await test.step('the code is asked for after the password', async () => {
		await signOut(context);
		await gotoReady(page, '/login');
		await fillSignIn(page, username);
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
		await codePageReady(page);
		await page.getByLabel('Code', { exact: true }).fill('000000');
		await expect(page.getByTestId('signin-problem')).toBeVisible();
		await page.getByLabel('Code', { exact: true }).fill(totpCode(secret, totpStep(Date.now())));
		await expect(page).toHaveURL(/\/home$/);
	});

	await test.step('a recovery code works instead', async () => {
		await signOut(context);
		await gotoReady(page, '/login');
		await fillSignIn(page, username);
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
		await codePageReady(page);
		await page.getByRole('button', { name: 'Use a recovery code' }).click();
		await page.getByLabel('Recovery code').fill(recoveryCode.toLowerCase());
		await page.getByRole('button', { name: 'Continue' }).click();
		await expect(page).toHaveURL(/\/home$/);
	});

	await test.step('a passkey signs in on its own', async () => {
		await gotoReady(page, '/settings/security');
		await page.getByTestId('add-passkey').getByRole('button').click();
		await expect(page.getByTestId('passkey-row')).toHaveCount(1);
		await page.getByTestId('passkey-row').getByRole('button').click();
		await page.getByLabel('Name').fill('My phone');
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByTestId('passkey-row')).toContainText('My phone');

		await signOut(context);
		await gotoReady(page, '/login');
		await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
		await expect(page).toHaveURL(/\/home$/);
	});

	await test.step('an older sign-in has to confirm before a change', async () => {
		await endConfirmations();
		await gotoReady(page, '/settings/security');
		await page
			.locator('#security-2fa')
			.getByRole('button', { name: 'Turn off two-factor sign-in' })
			.click();
		await page.getByRole('button', { name: 'Turn off', exact: true }).click();
		await expect(page.getByRole('heading', { name: "Confirm it's you" })).toBeVisible();
		await page.getByRole('button', { name: 'Use a passkey' }).click();
		await expect(
			page.locator('#security-2fa').getByRole('button', { name: 'Set up' })
		).toBeVisible();
	});
});

test('the app’s sign-in page ends in the app’s link', async ({ page }) => {
	const username = newUsername();
	await prepare(page);
	await createAccount(page, username);

	// Someone already signed in to this browser still gets the page.
	await gotoReady(
		page,
		`/api/auth/mobile/login?provider=local&state=e2e&code_challenge=${'a'.repeat(43)}`
	);
	await expect(page).toHaveURL(/\/login\?app=/);
	await expect(page.getByRole('button', { name: /Continue with/ })).toHaveCount(0);
	await fillSignIn(page, username);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect(page.getByRole('link', { name: 'Open the app' })).toHaveAttribute(
		'href',
		/^bissbilanz:\/\/oauth\/callback\?code=.+&state=e2e$/
	);

	await gotoReady(page, '/login?app=unknown');
	await expect(page.getByRole('alert')).toContainText('This sign-in has expired');
});

test('a form cannot be sent before the page is ready', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
	const page = await context.newPage();
	await page.goto('/login');
	await fillSignIn(page, 'someone');
	await page.getByLabel('Password', { exact: true }).press('Enter');
	await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeDisabled();
	await expect(page).toHaveURL(/\/login$/);
	await expect(page.locator('form')).toHaveAttribute('method', 'post');
	await context.close();
});

test('two accounts are merged after a look at both', async ({ page }) => {
	const account = (username: string | null, providers: string[], loggedDays: number) => ({
		email: null,
		name: null,
		username,
		providers,
		loggedDays,
		lastDay: loggedDays ? '2026-03-15' : null,
		foods: loggedDays * 2,
		recipes: 0
	});
	const calls: string[] = [];
	await prepare(page);
	// The provider would have to be real, so the server's part is covered by the database tests.
	await page.route('**/api/auth/merge', (route) => {
		const request = route.request();
		calls.push([request.method(), request.postData()].filter(Boolean).join(' '));
		return route.fulfill({
			json:
				request.method() === 'GET'
					? { merge: { provider: 'google', needsCode: true } }
					: { ok: true }
		});
	});
	await page.route('**/api/auth/merge/code', (route) =>
		route.request().postDataJSON().code === '123456'
			? route.fulfill({
					json: {
						merge: {
							provider: 'google',
							needsCode: false,
							account: account(null, ['apple'], 2),
							other: account('sam', ['google', 'local'], 40),
							suggested: 'other',
							takesSecondFactor: true,
							dropsUsername: true
						}
					}
				})
			: route.fulfill({ status: 401, json: { error: 'Wrong code', code: 'invalid_code' } })
	);
	await createAccount(page, newUsername());
	const dialog = page.getByRole('dialog');

	await gotoReady(page, '/settings/security?merge=1');
	await dialog.getByLabel('Code').fill('000000');
	await dialog.getByRole('button', { name: 'Continue' }).click();
	await expect(dialog.getByRole('alert')).toBeVisible();
	await dialog.getByLabel('Code').fill('123456');
	await dialog.getByRole('button', { name: 'Continue' }).click();

	const other = dialog.getByRole('radio', { name: /The other account/ });
	await expect(other).toBeChecked();
	await expect(dialog.getByText('Google, sam')).toBeVisible();
	await expect(dialog.getByText('Logged days 40 · Foods 80 · Recipes 0')).toBeVisible();
	await expect(dialog.getByText('The username “sam” and its password stop working.')).toBeVisible();
	await dialog.getByRole('button', { name: 'Close' }).click();
	await expect(dialog).toBeHidden();
	await expect.poll(() => calls).toContain('DELETE');

	await gotoReady(page, '/settings/security?merge=1');
	await dialog.getByLabel('Code').fill('123456');
	await dialog.getByRole('button', { name: 'Continue' }).click();
	await dialog.getByRole('radio', { name: /This account/ }).click();
	await dialog.getByRole('button', { name: 'Merge accounts' }).click();
	await expect(page.getByText('Your accounts are merged')).toBeVisible();
	await expect(page).toHaveURL(/\/settings\/security$/);
	expect(calls).toContain('POST {"prefer":"this"}');
});
