import { redirect } from '@sveltejs/kit';
import { localizeHref } from '$lib/paraglide/runtime';
import { sessionUser } from '$lib/stores/session-user';
import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async ({ fetch }) => {
	const user = await sessionUser(fetch);
	if (!user) redirect(302, localizeHref('/login'));
	return { user };
};
