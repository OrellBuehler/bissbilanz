import { json } from '@sveltejs/kit';
import { mcpClientRoute } from '$lib/server/mcp-client';
import { regenerateClientSecret } from '$lib/server/oauth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = mcpClientRoute(async (_event, user) => {
	const { secret } = await regenerateClientSecret(user.id);
	return json({ clientSecret: secret });
});
