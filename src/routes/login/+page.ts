import { redirect } from '@sveltejs/kit';
import { localizeHref } from '$lib/paraglide/runtime';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, data }) => {
	// Someone signed in to this browser can still sign in to the app.
	if (data.app !== null) return data;

	const response = await fetch('/api/auth/me');
	if (!response.ok) {
		return data;
	}
	const body = await response.json();

	if (body.user) {
		throw redirect(302, localizeHref('/'));
	}

	return data;
};
