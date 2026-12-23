import type { RequestHandler } from './$types';
import { requireUuid } from '$lib/server/errors';
import { chatRoute } from '$lib/server/claude/chat/http';
import { removeQueuedMessage } from '$lib/server/claude/chat/service';

export const DELETE: RequestHandler = chatRoute(async ({ userId, params }) => {
	await removeQueuedMessage(userId, params.id, requireUuid(params.messageId));
	return new Response(null, { status: 204 });
});
