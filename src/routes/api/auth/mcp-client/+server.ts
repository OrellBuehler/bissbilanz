import { json } from '@sveltejs/kit';
import { mcpClientRoute } from '$lib/server/mcp-client';
import { getOrCreateOAuthClient, listAuthorizedClients } from '$lib/server/oauth';
import { getIssuer } from '$lib/server/oauth-metadata';
import type { RequestHandler } from './$types';

/**
 * The account's own MCP client and the apps allowed to use the account. The first call
 * creates the client and is the only one that has its secret.
 */
export const GET: RequestHandler = mcpClientRoute(async (event, user) => {
	const { client, secret } = await getOrCreateOAuthClient(user.id);
	return json({
		clientId: client.clientId,
		clientSecret: secret ?? null,
		serverUrl: `${getIssuer(event.url)}/api/mcp`,
		redirectUris: client.allowedRedirectUris,
		apps: await listAuthorizedClients(user.id)
	});
});
