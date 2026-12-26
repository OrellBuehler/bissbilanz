import { redirect } from '@sveltejs/kit';
import { localizeHref } from '$lib/paraglide/runtime';
import { pendingSecondFactor, setSecondFactorCookie } from '$lib/server/local-auth/sign-in';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, cookies }) => {
	// The iOS app comes here from native Sign in with Apple, with the ticket in the link.
	const ticket = url.searchParams.get('ticket');
	if (ticket) {
		setSecondFactorCookie(cookies, ticket);
		throw redirect(302, localizeHref('/login/verify'));
	}
	return { pending: pendingSecondFactor(cookies) !== undefined };
};
