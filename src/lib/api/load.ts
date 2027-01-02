import { error } from '@sveltejs/kit';

/** The body of an API answer a page cannot do without; anything else leads to the error page. */
export async function needed<T>(
	request: Promise<{ data?: T; response: Response }>
): Promise<NonNullable<T>> {
	const { data, response } = await request;
	if (!response.ok || data === undefined || data === null) {
		error(response.status >= 400 ? response.status : 502, 'Failed to load');
	}
	return data;
}
