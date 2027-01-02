import { error } from '@sveltejs/kit';
import { browser } from '$app/env';
import { snapshots } from '$lib/db/snapshots';
import { localizeHref } from '$lib/paraglide/runtime';
import type { UserProfile } from '$lib/server/types';
import { checkServer } from './server-health';

const KEY = 'user';
/** After this the app opens for the user of the last time, without waiting for the server. */
const PATIENCE_MS = 2_000;

/** Null for nobody; `failed` carries the status when the server did not say. */
type Answer = { user: UserProfile | null } | { failed: number };

/** Kept to open the app without the server; signing out forgets it with everything else. */
export const rememberUser = (user: UserProfile): Promise<void> => snapshots.write(KEY, user);

async function ask(fetchMe: typeof fetch): Promise<Answer> {
	const response = await fetchMe('/api/auth/me');
	if (response.status === 401) return { user: null };
	if (!response.ok) return { failed: response.status };
	return (await response.json()) as { user: UserProfile | null };
}

function known(answer: Answer): UserProfile | null {
	if ('failed' in answer) error(answer.failed, 'Failed to load session');
	return answer.user;
}

/**
 * Who is signed in, or null for nobody. While the server cannot be reached, or takes its
 * time, that is whoever was the last time; what it says later still counts.
 */
export async function sessionUser(fetchMe: typeof fetch): Promise<UserProfile | null> {
	if (!browser) return known(await ask(fetchMe));
	const asked = ask(fetchMe).catch((): Answer => ({ failed: 503 }));
	const soon = await Promise.race([
		asked,
		new Promise<null>((resolve) => setTimeout(() => resolve(null), PATIENCE_MS))
	]);
	if (soon && !('failed' in soon)) return soon.user;
	const remembered = await snapshots.read<UserProfile>(KEY);
	if (!remembered) return known(await asked);
	void checkServer();
	void asked.then((answer) => {
		if ('user' in answer && answer.user === null) location.href = localizeHref('/login');
	});
	return remembered;
}
