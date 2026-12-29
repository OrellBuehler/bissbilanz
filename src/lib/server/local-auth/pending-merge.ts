import type { Cookies } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import type { MergePreference, PendingMerge } from '$lib/sign-in/merge';
import { mergeAccounts, summarizeAccount } from '../account-merge';
import { createTtlStore } from '../auth-transactions';
import type { User } from '../db';
import { config } from '../env';
import { rateLimit } from '../rate-limit';
import { notifyWidgetChange } from '../widgets/notify';
import { AuthError } from './errors';
import { isSecondFactorEnabled, verifySecondFactor } from './second-factor';

const MERGE_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const MERGE_COOKIE = 'account_merge';

type Merge = {
	/** The account that was signed in when the other one's sign-in started. */
	userId: string;
	otherId: string;
	otherIsAdmin: boolean;
	provider: string;
	/** Whether the other account still wants its two-factor code. */
	needsCode: boolean;
	attempts: number;
};

const merges = createTtlStore<Merge>(MERGE_TTL_MS);

/**
 * Remembers that the person signed in to a second account of theirs. The ticket only
 * counts in this browser and only while the first account is signed in: a provider's
 * callback can be opened in somebody else's browser.
 */
export async function startMerge(
	cookies: Cookies,
	input: { userId: string; other: Pick<User, 'id' | 'isAdmin'>; provider: string }
): Promise<void> {
	const ticket = randomBytes(32).toString('base64url');
	merges.set(ticket, {
		userId: input.userId,
		otherId: input.other.id,
		otherIsAdmin: input.other.isAdmin,
		provider: input.provider,
		needsCode: await isSecondFactorEnabled(input.other.id),
		attempts: 0
	});
	cookies.set(MERGE_COOKIE, ticket, {
		path: '/',
		httpOnly: true,
		secure: config.app.secureCookies,
		sameSite: 'lax',
		maxAge: MERGE_TTL_MS / 1000
	});
}

function findMerge(cookies: Cookies, userId: string): { ticket: string; merge: Merge } | null {
	const ticket = cookies.get(MERGE_COOKIE);
	const merge = ticket ? merges.peek(ticket) : undefined;
	return ticket && merge?.userId === userId ? { ticket, merge } : null;
}

function requireMerge(cookies: Cookies, userId: string) {
	const found = findMerge(cookies, userId);
	if (!found) throw new AuthError('expired');
	return found;
}

function endMerge(cookies: Cookies, ticket: string) {
	merges.consume(ticket);
	cookies.delete(MERGE_COOKIE, { path: '/' });
}

async function describe({ userId, otherId, otherIsAdmin, provider, needsCode }: Merge) {
	if (needsCode) return { provider, needsCode } as const;
	if (otherIsAdmin) throw new AuthError('merge_admin');
	const [account, other, ownSecondFactor, otherSecondFactor] = await Promise.all([
		summarizeAccount(userId),
		summarizeAccount(otherId),
		isSecondFactorEnabled(userId),
		isSecondFactorEnabled(otherId)
	]);
	if (!account || !other) return null;
	return {
		provider,
		needsCode,
		account,
		other,
		suggested: other.loggedDays > account.loggedDays ? 'other' : 'this',
		takesSecondFactor: otherSecondFactor && !ownSecondFactor,
		dropsUsername: account.username !== null && other.username !== null
	} satisfies PendingMerge;
}

/** The merge waiting in this browser, or null. */
export async function pendingMerge(cookies: Cookies, userId: string): Promise<PendingMerge | null> {
	const found = findMerge(cookies, userId);
	return found ? describe(found.merge) : null;
}

/** Takes the other account's two-factor code, as its own sign-in would. */
export async function confirmMerge(
	cookies: Cookies,
	userId: string,
	code: string
): Promise<PendingMerge | null> {
	const { ticket, merge } = requireMerge(cookies, userId);
	if (merge.needsCode) {
		merge.attempts += 1;
		if (merge.attempts > MAX_CODE_ATTEMPTS) throw new AuthError('expired');
		rateLimit(`auth:2fa:user:${merge.otherId}`, 15, 60 * 60_000);
		if (!(await verifySecondFactor(merge.otherId, code))) {
			if (merge.attempts < MAX_CODE_ATTEMPTS) throw new AuthError('invalid_code');
			endMerge(cookies, ticket);
			throw new AuthError('expired');
		}
		merge.needsCode = false;
	}
	return describe(merge);
}

export async function completeMerge(
	cookies: Cookies,
	userId: string,
	prefer: MergePreference
): Promise<void> {
	const { ticket, merge } = requireMerge(cookies, userId);
	if (merge.needsCode) throw new AuthError('expired');
	await mergeAccounts({ keptId: userId, goneId: merge.otherId, prefer });
	endMerge(cookies, ticket);
	notifyWidgetChange(userId, null);
}

export function cancelMerge(cookies: Cookies, userId: string): void {
	const found = findMerge(cookies, userId);
	if (found) endMerge(cookies, found.ticket);
}
