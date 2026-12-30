import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mergeAccounts } from '$lib/server/account-merge';
import { requireAdminActor } from '$lib/server/admin/claude-access';
import { parseJsonBody, requireUuid, validationError } from '$lib/server/errors';
import { requireConfirmation } from '$lib/server/local-auth/confirmation';
import { signInRoute } from '$lib/server/local-auth/route';
import { adminUserMergeSchema } from '$lib/server/validation/admin';

export const POST: RequestHandler = signInRoute(async ({ locals, params, request }) => {
	const actor = requireAdminActor(locals);
	const id = requireUuid(params.id);

	const body = adminUserMergeSchema.safeParse(await parseJsonBody(request));
	if (!body.success) return validationError(body.error);

	await requireConfirmation(locals.session!);
	await mergeAccounts(actor, id, body.data);
	return json({ ok: true });
});
