import { enabledProviderIds } from '$lib/server/auth-providers';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => ({
	providers: enabledProviderIds(),
	signupClosed: url.searchParams.get('error') === 'signup_closed'
});
