import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createTableDB } from '../helpers/table-db';
import { identities } from '../../src/lib/server/schema';

const USER = { id: 'kept', isAdmin: false, locale: 'de' };
const OTHER = { id: 'other', isAdmin: false };
const SUMMARY = {
	email: null,
	name: null,
	username: null,
	providers: ['google'],
	loggedDays: 2,
	lastDay: '2026-12-01',
	foods: 1,
	recipes: 0
};

const store = createTableDB();
const mocks = vi.hoisted(() => ({
	mergeAccounts: vi.fn(),
	summarizeAccount: vi.fn(),
	isSecondFactorEnabled: vi.fn(),
	verifySecondFactor: vi.fn(),
	requireConfirmation: vi.fn(),
	notifyWidgetChange: vi.fn(),
	rateLimit: vi.fn((..._args: unknown[]) => {})
}));

vi.mock('$lib/server/db', async () => ({
	...(await vi.importActual<typeof import('$lib/server/schema')>('$lib/server/schema')),
	getDB: () => store.db
}));
vi.mock('$lib/server/env', () => ({ config: { app: { secureCookies: true } } }));
vi.mock('$lib/server/rate-limit', () => ({ rateLimit: mocks.rateLimit }));
vi.mock('$lib/server/account-merge', () => ({
	mergeAccounts: mocks.mergeAccounts,
	summarizeAccount: mocks.summarizeAccount
}));
vi.mock('$lib/server/local-auth/second-factor', () => ({
	isSecondFactorEnabled: mocks.isSecondFactorEnabled,
	verifySecondFactor: mocks.verifySecondFactor
}));
vi.mock('$lib/server/local-auth/confirmation', () => ({
	requireConfirmation: mocks.requireConfirmation
}));
vi.mock('$lib/server/widgets/notify', () => ({ notifyWidgetChange: mocks.notifyWidgetChange }));
vi.mock('$lib/server/oidc-validate', () => ({ assertState: vi.fn() }));
vi.mock('$lib/server/oidc', () => ({
	exchangeCodeForTokens: async () => ({ id_token: 'id', access_token: 'at' }),
	fetchUserInfo: async () => ({})
}));
vi.mock('$lib/server/oidc-jwt', () => ({ verifyIdToken: async () => ({ sub: 's' }) }));
vi.mock('$lib/server/auth-providers', () => ({
	getProvider: (id: string) => ({
		id,
		clientId: 'client',
		redirectUri: 'https://app/callback',
		responseMode: id === 'apple' ? 'form_post' : undefined,
		mapClaims: () => ({ sub: 'sub-1', email: 'anna@example.com' })
	})
}));

const { handleWebCallback, handleFormPostCallback } =
	await import('../../src/lib/server/auth-callback');
const { storeWebTransaction } = await import('../../src/lib/server/auth-transactions');
const { AuthError } = await import('../../src/lib/server/local-auth/errors');
const mergeRoute = await import('../../src/routes/api/auth/merge/+server');
const codeRoute = await import('../../src/routes/api/auth/merge/code/+server');

function browser(user: { id: string } | null = USER) {
	const jar = new Map<string, string>();
	const cookies = {
		get: (name: string) => jar.get(name),
		set: vi.fn((name: string, value: string, _options: unknown) => void jar.set(name, value)),
		delete: (name: string) => void jar.delete(name)
	};
	const send = async (handler: unknown, body?: unknown) => {
		const response = await (handler as (event: unknown) => Promise<Response>)({
			cookies,
			locals: user ? { user, session: { id: 'session', userId: user.id } } : {},
			request: new Request('https://app/api/auth/merge', {
				method: 'POST',
				body: JSON.stringify(body ?? {})
			})
		});
		return { status: response.status, body: await response.json() };
	};
	return {
		jar,
		cookies,
		pending: () => send(mergeRoute.GET),
		merge: (prefer: unknown = 'this') => send(mergeRoute.POST, { prefer }),
		cancel: () => send(mergeRoute.DELETE),
		code: (code: unknown) => send(codeRoute.POST, { code })
	};
}

type Tab = ReturnType<typeof browser>;

/** Connects a provider in the settings and says where the browser ends up. */
async function connect(tab: Tab, providerId = 'google', transaction = {}) {
	storeWebTransaction('state', {
		nonce: 'n',
		provider: providerId,
		flow: 'link',
		userId: USER.id,
		locale: 'de',
		...transaction
	});
	const input = {
		providerId,
		code: 'c',
		state: 'state',
		appleUserField: null,
		cookies: tab.cookies,
		request: new Request('https://app'),
		clientAddress: '203.0.113.9'
	} as never;
	const callback = providerId === 'apple' ? handleFormPostCallback : handleWebCallback;
	return callback(input).then(
		() => expect.unreachable('the callback always redirects'),
		(answer: { status: number; location?: string }) => answer
	);
}

const ownedBy = (user: unknown) => store.rows.set(identities, [{ user }]);

beforeEach(() => {
	store.reset();
	vi.clearAllMocks();
	mocks.mergeAccounts.mockResolvedValue(undefined);
	mocks.requireConfirmation.mockResolvedValue(undefined);
	mocks.isSecondFactorEnabled.mockResolvedValue(false);
	mocks.verifySecondFactor.mockResolvedValue(false);
	mocks.summarizeAccount.mockResolvedValue(SUMMARY);
	ownedBy(OTHER);
});

describe('connecting a provider', () => {
	test('a new identity is attached', async () => {
		store.rows.clear();
		expect(await connect(browser())).toEqual({
			status: 303,
			location: '/de/settings/security?linked=google'
		});
		expect(store.writes).toMatchObject([
			{ op: 'insert', table: identities, values: { userId: USER.id, subject: 'sub-1' } }
		]);
	});

	test('one the account already has changes nothing and says so', async () => {
		ownedBy(USER);
		expect(await connect(browser(), 'google', { locale: 'en' })).toMatchObject({
			location: '/settings/security?link_error=already_linked'
		});
		expect(store.writes).toEqual([]);
	});

	test.each(['google', 'apple'])('one of another account opens the merge (%s)', async (id) => {
		const tab = browser();
		expect(await connect(tab, id)).toMatchObject({ location: '/de/settings/security?merge=1' });
		expect(tab.cookies.set).toHaveBeenCalledExactlyOnceWith('account_merge', expect.any(String), {
			path: '/',
			httpOnly: true,
			secure: true,
			sameSite: 'lax',
			maxAge: 600
		});
		expect(store.writes).toEqual([]);
	});

	test('a state of another provider, or of nobody, is refused', async () => {
		expect(await connect(browser(), 'google', { provider: 'apple' })).toMatchObject({
			status: 400
		});
		expect(await connect(browser(), 'google', { userId: undefined })).toMatchObject({
			status: 400
		});
	});

	test('any other failure is not taken for a second account', async () => {
		store.rows.clear();
		store.failures.set(identities, new Error('database down'));
		await expect(connect(browser())).resolves.toMatchObject({ message: 'database down' });
	});
});

describe('the pending merge', () => {
	test('shows both accounts and suggests the one with more days', async () => {
		const tab = browser();
		expect(await tab.pending()).toEqual({ status: 200, body: { merge: null } });
		await connect(tab);
		mocks.summarizeAccount.mockImplementation(async (id: string) =>
			id === OTHER.id
				? { ...SUMMARY, username: 'anna', loggedDays: 3 }
				: { ...SUMMARY, username: 'a' }
		);
		expect((await tab.pending()).body.merge).toMatchObject({
			provider: 'google',
			needsCode: false,
			account: { username: 'a' },
			other: { username: 'anna' },
			suggested: 'other',
			takesSecondFactor: false,
			dropsUsername: true
		});
	});

	test('is over when one of the accounts is gone', async () => {
		const tab = browser();
		await connect(tab);
		mocks.summarizeAccount.mockResolvedValue(null);
		expect((await tab.pending()).body).toEqual({ merge: null });
	});

	test('counts in this browser and for this account only', async () => {
		const tab = browser();
		await connect(tab);
		const stranger = browser(OTHER);
		stranger.jar.set('account_merge', tab.jar.get('account_merge')!);
		for (const other of [stranger, browser()]) {
			expect((await other.pending()).body).toEqual({ merge: null });
			expect(await other.merge()).toMatchObject({ status: 410, body: { code: 'expired' } });
			expect(await other.code('123456')).toMatchObject({ status: 410 });
		}
		expect(await browser(null).pending()).toMatchObject({ status: 401 });
		expect(mocks.mergeAccounts).not.toHaveBeenCalled();
	});

	test("an administrator's account cannot be the one that goes", async () => {
		ownedBy({ ...OTHER, isAdmin: true });
		const tab = browser();
		await connect(tab);
		expect(await tab.pending()).toMatchObject({ status: 409, body: { code: 'merge_admin' } });
	});

	test('can be called off', async () => {
		const tab = browser();
		await connect(tab);
		expect(await tab.cancel()).toEqual({ status: 200, body: { ok: true } });
		expect(tab.jar.has('account_merge')).toBe(false);
		expect(await tab.cancel()).toEqual({ status: 200, body: { ok: true } });
		expect(await tab.merge()).toMatchObject({ status: 410 });
	});
});

describe('merging', () => {
	test('keeps the signed-in account, once', async () => {
		const tab = browser();
		await connect(tab);
		expect(await tab.merge('nobody')).toMatchObject({ status: 400 });
		expect(await tab.merge('other')).toEqual({ status: 200, body: { ok: true } });
		expect(mocks.mergeAccounts).toHaveBeenCalledExactlyOnceWith({
			keptId: USER.id,
			goneId: OTHER.id,
			prefer: 'other'
		});
		expect(mocks.notifyWidgetChange).toHaveBeenCalledExactlyOnceWith(USER.id, null);
		expect(tab.jar.has('account_merge')).toBe(false);
		expect(await tab.merge()).toMatchObject({ status: 410 });
	});

	test('needs a fresh proof of who is signed in', async () => {
		const tab = browser();
		await connect(tab);
		mocks.requireConfirmation.mockRejectedValue(new AuthError('confirmation_required'));
		expect(await tab.merge()).toMatchObject({ body: { code: 'confirmation_required' } });
		expect(mocks.mergeAccounts).not.toHaveBeenCalled();
	});

	test('can be tried again after a refusal', async () => {
		const tab = browser();
		await connect(tab);
		mocks.mergeAccounts.mockRejectedValueOnce(new AuthError('merge_busy'));
		expect(await tab.merge()).toMatchObject({ status: 409, body: { code: 'merge_busy' } });
		expect(await tab.merge()).toMatchObject({ status: 200 });
	});
});

describe('two-factor sign-in of the other account', () => {
	beforeEach(() => {
		mocks.isSecondFactorEnabled.mockImplementation(async (id: string) => id === OTHER.id);
	});

	test('nothing of it is shown or merged before its code', async () => {
		const tab = browser();
		await connect(tab);
		expect((await tab.pending()).body).toEqual({ merge: { provider: 'google', needsCode: true } });
		expect(await tab.merge()).toMatchObject({ status: 410 });
		expect(await tab.code('000000')).toMatchObject({ status: 401, body: { code: 'invalid_code' } });

		mocks.verifySecondFactor.mockResolvedValue(true);
		expect((await tab.code('123456')).body.merge).toMatchObject({
			needsCode: false,
			takesSecondFactor: true
		});
		expect(mocks.verifySecondFactor).toHaveBeenLastCalledWith(OTHER.id, '123456');
		expect(mocks.rateLimit).toHaveBeenCalledWith('auth:2fa:user:other', 15, 60 * 60_000);
		expect((await tab.code('123456')).body.merge).toMatchObject({ needsCode: false });
		expect(mocks.verifySecondFactor).toHaveBeenCalledTimes(2);
		expect(await tab.merge()).toMatchObject({ status: 200 });
	});

	test('five wrong codes end it', async () => {
		const tab = browser();
		await connect(tab);
		for (let attempt = 1; attempt < 5; attempt += 1) {
			expect(await tab.code('000000')).toMatchObject({ status: 401 });
		}
		expect(await tab.code('000000')).toMatchObject({ status: 410 });
		mocks.verifySecondFactor.mockResolvedValue(true);
		expect(await tab.code('123456')).toMatchObject({ status: 410 });
	});
});
