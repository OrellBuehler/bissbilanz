import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseJsonBody, validationError } from '$lib/server/errors';
import { chatMessageCreateSchema } from '$lib/server/validation/chat';
import { chatRoute } from '$lib/server/claude/chat/http';
import { queueMessage } from '$lib/server/claude/chat/service';
import { NOT_REPLAYABLE_HEADER } from '$lib/server/sync/idempotency';

const send = chatRoute<Parameters<RequestHandler>[0]>(async ({ userId, params, request }) => {
	const parsed = chatMessageCreateSchema.safeParse(await parseJsonBody(request));
	if (!parsed.success) return validationError(parsed.error);
	const { queued, message, run, seq } = await queueMessage(userId, params.id, parsed.data);
	return json({ queued, message, run, seq }, { status: 202 });
});

// Never stored for replay: the message id is the idempotency key, and the same
// id sent again means "go on" for a message that waits for the user.
export const POST: RequestHandler = async (event) => {
	const response = await send(event);
	response.headers.set(NOT_REPLAYABLE_HEADER, '1');
	return response;
};
