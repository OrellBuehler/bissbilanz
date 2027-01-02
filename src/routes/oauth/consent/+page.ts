import { error, redirect } from '@sveltejs/kit';
import { localizeHref } from '$lib/paraglide/runtime';
import type { PageLoad } from './$types';

type ConsentRequest = {
	clientName: string | null;
	clientHost: string | null;
	redirectHost: string;
	loopbackRedirect: boolean;
};

export const load: PageLoad = async ({ fetch, url }) => {
	const response = await fetch(`/api/auth/consent${url.search}`);
	if (response.status === 401) {
		const request = new URLSearchParams(url.searchParams);
		request.set('response_type', 'code');
		const query = new URLSearchParams({ redirect: `/api/oauth/authorize?${request}` });
		redirect(302, localizeHref(`/login?${query}`));
	}
	if (response.status === 400) {
		const refusal: { error: string; detail?: string } = await response.json();
		const query = new URLSearchParams({ code: refusal.error });
		if (refusal.detail !== undefined) query.set('detail', refusal.detail);
		redirect(302, localizeHref(`/oauth/error?${query}`));
	}
	if (!response.ok) error(response.status, 'Failed to load');
	const request: ConsentRequest = await response.json();
	return { ...request, answerTo: Object.fromEntries(url.searchParams) };
};
