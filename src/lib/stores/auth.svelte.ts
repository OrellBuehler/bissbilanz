import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';
import { localizedPath } from '$lib/i18n';
import type { UserProfile } from '$lib/server/types';
import { clearAllData, clearCacheStorage } from '$lib/db';
import { getSyncState } from '$lib/stores/sync-state.svelte';
import { outbox } from '$lib/outbox/outbox.svelte';
import { refreshPendingCount, syncNow } from '$lib/stores/sync';
import { getWorkout, handOverWorkout } from '$lib/stores/workout.svelte';

interface AuthState {
	user: UserProfile | null;
	isLoading: boolean;
	isAuthenticated: boolean;
}

let state = $state<AuthState>({
	user: null,
	isLoading: true,
	isAuthenticated: false
});

export function getAuthState(): AuthState {
	return state;
}

export function getUser(): UserProfile | null {
	return state.user;
}

export function isAuthenticated(): boolean {
	return state.isAuthenticated;
}

export function isLoading(): boolean {
	return state.isLoading;
}

export async function fetchUser(): Promise<void> {
	state.isLoading = true;
	try {
		const response = await fetch('/api/auth/me');
		if (!response.ok) {
			state.user = null;
			state.isAuthenticated = false;
			return;
		}
		const data = await response.json();
		state.user = data.user;
		state.isAuthenticated = !!data.user;
	} catch (error) {
		console.error('Failed to fetch user:', error);
		if (!(browser && !navigator.onLine)) Sentry.captureException(error);
		state.user = null;
		state.isAuthenticated = false;
	} finally {
		state.isLoading = false;
	}
}

/** `redirect` is where the sign-in leads other than Today. */
export function login(provider?: string, redirect?: string): void {
	const query = Object.entries({ provider, redirect })
		.flatMap(([name, value]) => (value ? `${name}=${encodeURIComponent(value)}` : []))
		.join('&');
	window.location.href = query ? `/api/auth/login?${query}` : '/api/auth/login';
}

/** What signing out would lose: changes of the diary, and what waits for the assistant. */
export const unsentCount = (): number => getSyncState().pendingCount + outbox.items.length;

const SIGN_OUT_WAIT_MS = 10_000;

const giveUpAfter = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function sendEverything(): Promise<void> {
	await syncNow();
	await outbox.retryNow();
}

/**
 * Signs the user out. If offline writes are still queued, tries one sync
 * drain first; if changes remain pending after that, `confirmDiscard` (when
 * given) decides whether to proceed and lose them.
 */
export async function logout(confirmDiscard?: () => Promise<boolean>): Promise<void> {
	try {
		let isWorkoutSent = true;
		if (browser && getWorkout()) {
			isWorkoutSent = await handOverWorkout(syncNow);
			await refreshPendingCount();
		}
		if (browser && (!isWorkoutSent || unsentCount() > 0)) {
			if (navigator.onLine && unsentCount() > 0) {
				await Promise.race([sendEverything(), giveUpAfter(SIGN_OUT_WAIT_MS)]);
			}
			if (!isWorkoutSent || unsentCount() > 0) {
				const proceed = confirmDiscard ? await confirmDiscard() : true;
				if (!proceed) return;
			}
		}
		await fetch('/api/auth/logout', { method: 'POST' });
		outbox.reset();
		// Clear all cached data from Dexie and Cache Storage to prevent data leaking between users
		await clearAllData().catch((err) => {
			console.error('Clear data failed:', err);
			Sentry.captureException(err);
		});
		await clearCacheStorage().catch((err) => {
			console.error('Clear cache failed:', err);
			Sentry.captureException(err);
		});
		state.user = null;
		state.isAuthenticated = false;
		window.location.href = localizedPath('/login');
	} catch (error) {
		console.error('Logout failed:', error);
		if (!(browser && !navigator.onLine)) Sentry.captureException(error);
	}
}

export function setUser(user: UserProfile | null): void {
	state.user = user;
	state.isAuthenticated = !!user;
	state.isLoading = false;
}
