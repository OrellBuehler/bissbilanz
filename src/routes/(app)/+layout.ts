import { redirect } from '@sveltejs/kit';
import { localizeHref } from '$lib/paraglide/runtime';
import { sessionUser } from '$lib/stores/session-user';
import type { LayoutLoad } from './$types';

// The app is rendered in the browser; only the public pages exist as finished HTML.
export const ssr = false;

export const load: LayoutLoad = async ({ fetch }) => {
	const user = await sessionUser(fetch);
	if (!user) redirect(302, localizeHref('/login'));
	return { user };
};
