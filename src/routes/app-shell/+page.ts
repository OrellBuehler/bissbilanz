import { redirect } from '@sveltejs/kit';
import { localizeHref } from '$lib/paraglide/runtime';
import type { PageLoad } from './$types';

/**
 * The app without a page in it. The service worker keeps this document and answers with it
 * when a page of the app is opened while the server cannot be reached: the client then
 * renders the page of the address on the device.
 */
export const ssr = false;

/** Only runs for somebody who opens this address itself. */
export const load: PageLoad = () => redirect(307, localizeHref('/home'));
