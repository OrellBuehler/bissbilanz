import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	addOpenRouterModel,
	deleteAiModel,
	listAiModels,
	updateAiModel
} from '$lib/server/admin/ai-models';
import { requireAdminActor } from '$lib/server/admin/claude-access';
import { requireAdmin } from '$lib/server/admin/guard';
import { getDB } from '$lib/server/db';
import { handleApiError, parseJsonBody, validationError } from '$lib/server/errors';
import {
	adminAiModelCreateSchema,
	adminAiModelIdSchema,
	adminAiModelUpdateSchema
} from '$lib/server/validation/admin';

export const GET: RequestHandler = async ({ locals }) => {
	try {
		requireAdmin(locals);
		return json(await listAiModels(getDB()));
	} catch (error) {
		return handleApiError(error);
	}
};

export const POST: RequestHandler = async ({ locals, request }) => {
	try {
		const actor = requireAdminActor(locals);
		const body = adminAiModelCreateSchema.safeParse(await parseJsonBody(request));
		if (!body.success) return validationError(body.error);
		const model = await addOpenRouterModel(getDB(), actor, body.data.slug);
		return json({ model }, { status: 201 });
	} catch (error) {
		return handleApiError(error);
	}
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	try {
		const actor = requireAdminActor(locals);
		const body = adminAiModelUpdateSchema.safeParse(await parseJsonBody(request));
		if (!body.success) return validationError(body.error);
		const { id, ...patch } = body.data;
		return json({ model: await updateAiModel(getDB(), actor, id, patch) });
	} catch (error) {
		return handleApiError(error);
	}
};

export const DELETE: RequestHandler = async ({ locals, url }) => {
	try {
		const actor = requireAdminActor(locals);
		const query = adminAiModelIdSchema.safeParse({ id: url.searchParams.get('id') ?? '' });
		if (!query.success) return validationError(query.error);
		await deleteAiModel(getDB(), actor, query.data.id);
		return new Response(null, { status: 204 });
	} catch (error) {
		return handleApiError(error);
	}
};
