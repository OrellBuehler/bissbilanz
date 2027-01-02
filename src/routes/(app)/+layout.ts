import { error, redirect } from '@sveltejs/kit';
import { localizeHref } from '$lib/paraglide/runtime';
import type { LayoutLoad } from './$types';

// The app is rendered in the browser; only the public pages exist as finished HTML.
export const ssr = false;

export const load: LayoutLoad = async ({ fetch }) => {
	const response = await fetch('/api/auth/me');
	if (response.status === 401) {
		throw redirect(302, localizeHref('/login'));
	}
	if (!response.ok) {
		throw error(response.status, 'Failed to load session');
	}
	const data = await response.json();

	if (!data.user) {
		throw redirect(302, localizeHref('/login'));
	}

	return {
		user: data.user
	};
};
