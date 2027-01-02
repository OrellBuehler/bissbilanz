import { error } from '@sveltejs/kit';
import type { SignInOptions } from '$lib/sign-in/client';
import type { PageLoad } from './$types';

export const ssr = false;

export const load: PageLoad = async ({ fetch }) => {
	const response = await fetch('/api/auth/sign-in');
	if (!response.ok) error(response.status, 'Failed to load');
	const options: SignInOptions = await response.json();
	return { pending: options.secondFactor };
};
