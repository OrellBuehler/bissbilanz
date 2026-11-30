import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { refreshAiModel } from '$lib/server/admin/ai-models';
import { requireAdminActor } from '$lib/server/admin/claude-access';
import { getDB } from '$lib/server/db';
import { handleApiError, parseJsonBody, validationError } from '$lib/server/errors';
import { adminAiModelIdSchema } from '$lib/server/validation/admin';

export const POST: RequestHandler = async ({ locals, request }) => {
	try {
		const actor = requireAdminActor(locals);
		const body = adminAiModelIdSchema.safeParse(await parseJsonBody(request));
		if (!body.success) return validationError(body.error);
		return json({ model: await refreshAiModel(getDB(), actor, body.data.id) });
	} catch (error) {
		return handleApiError(error);
	}
};
