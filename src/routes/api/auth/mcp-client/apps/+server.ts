import { json } from '@sveltejs/kit';
import { AuthError } from '$lib/server/local-auth/errors';
import { mcpClientRoute } from '$lib/server/mcp-client';
import { listAuthorizedClients, revokeAuthorization } from '$lib/server/oauth';
import type { RequestHandler } from './$types';

/** Takes an app's access away. Its id may be an address, so it comes in the query. */
export const DELETE: RequestHandler = mcpClientRoute(async (event, user) => {
	const clientId = event.url.searchParams.get('clientId');
	if (!clientId) throw new AuthError('invalid_request');
	await revokeAuthorization(user.id, clientId);
	return json({ apps: await listAuthorizedClients(user.id) });
});
