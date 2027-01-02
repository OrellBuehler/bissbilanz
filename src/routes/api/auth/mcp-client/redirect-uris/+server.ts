import { json } from '@sveltejs/kit';
import { AuthError } from '$lib/server/local-auth/errors';
import { readBody } from '$lib/server/local-auth/route';
import { isClientRedirect, mcpClientRoute } from '$lib/server/mcp-client';
import {
	addAllowedRedirectUri,
	getOrCreateOAuthClient,
	removeAllowedRedirectUri
} from '$lib/server/oauth';
import { redirectUriSchema } from '$lib/server/validation/auth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = mcpClientRoute(async (event, user) => {
	const { redirectUri } = await readBody(event.request, redirectUriSchema);
	if (!isClientRedirect(redirectUri)) throw new AuthError('invalid_request');
	const { client } = await getOrCreateOAuthClient(user.id);
	const updated = await addAllowedRedirectUri(client.clientId, redirectUri);
	return json({ redirectUris: updated.allowedRedirectUris });
});

export const DELETE: RequestHandler = mcpClientRoute(async (event, user) => {
	const redirectUri = event.url.searchParams.get('uri');
	if (!redirectUri) throw new AuthError('invalid_request');
	const { client } = await getOrCreateOAuthClient(user.id);
	const updated = await removeAllowedRedirectUri(client, redirectUri);
	return json({ redirectUris: updated.allowedRedirectUris });
});
