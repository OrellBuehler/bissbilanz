import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAdmin } from '$lib/server/admin/guard';
import { requireAdminActor } from '$lib/server/admin/claude-access';
import { getClaudeOverview } from '$lib/server/admin/users';
import { getDefaultModels, setDefaultModels } from '$lib/server/claude/default-models';
import { emitClaudeAccessChanged } from '$lib/server/claude/events';
import {
	getChatMaxOutputTokens,
	getClaudeEnabled,
	setChatMaxOutputTokens,
	setClaudeEnabled
} from '$lib/server/claude/settings';
import { getDB } from '$lib/server/db';
import { handleApiError, parseJsonBody, validationError } from '$lib/server/errors';
import { adminClaudeSettingsUpdateSchema } from '$lib/server/validation/admin';

export const GET: RequestHandler = async ({ locals }) => {
	try {
		requireAdmin(locals);
		return json(await getClaudeOverview(getDB()));
	} catch (error) {
		return handleApiError(error);
	}
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	try {
		const actor = requireAdminActor(locals);

		const body = adminClaudeSettingsUpdateSchema.safeParse(await parseJsonBody(request));
		if (!body.success) return validationError(body.error);

		const db = getDB();
		const { enabled, defaultModels, chatMaxOutputTokens } = body.data;
		if (chatMaxOutputTokens !== undefined) {
			await setChatMaxOutputTokens(db, actor, chatMaxOutputTokens);
		}
		const changes = [
			defaultModels && (await setDefaultModels(db, actor, defaultModels)),
			enabled !== undefined && (await setClaudeEnabled(db, actor, enabled))
		];
		if (changes.some((change) => change && change.changed)) emitClaudeAccessChanged({});
		return json({
			enabled: await getClaudeEnabled(db),
			defaultModels: await getDefaultModels(db),
			chatMaxOutputTokens: await getChatMaxOutputTokens(db)
		});
	} catch (error) {
		return handleApiError(error);
	}
};
