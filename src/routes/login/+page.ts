import { error, redirect } from '@sveltejs/kit';
import { localizeHref } from '$lib/paraglide/runtime';
import type { SignInOptions } from '$lib/sign-in/client';
import type { PageLoad } from './$types';

export const ssr = false;

export const load: PageLoad = async ({ fetch, url }) => {
	// Opened by one of the apps, which show the providers themselves.
	const app = url.searchParams.get('app');
	// Someone signed in to this browser can still sign in to the app.
	if (app === null) {
		const session = await fetch('/api/auth/me');
		if (session.ok && (await session.json()).user) redirect(302, localizeHref('/home'));
	}
	const response = await fetch(
		`/api/auth/sign-in${app === null ? '' : `?app=${encodeURIComponent(app)}`}`
	);
	if (!response.ok) error(response.status, 'Failed to load');
	const options: SignInOptions = await response.json();
	return { ...options, app, signupClosed: url.searchParams.get('error') === 'signup_closed' };
};
