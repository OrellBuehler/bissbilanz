import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPreferences, updatePreferences, DEFAULT_PREFERENCES } from '$lib/server/preferences';
import { handleApiError, requireAuth, unwrapResult, parseJsonBody } from '$lib/server/errors';
import { respondUpdate } from '$lib/server/sync/conflict';
import { getClaudeCapabilitiesSafe } from '$lib/server/claude/chat/capability';
import { readClientEditedAt } from '$lib/server/sync/headers';
import { notifyWidgetChange } from '$lib/server/widgets/notify';
import { changesWidgetGoals } from '$lib/server/widgets/triggers';

export const GET: RequestHandler = async ({ locals }) => {
	try {
		const userId = requireAuth(locals);
		const [preferences, claude] = await Promise.all([
			getPreferences(userId),
			getClaudeCapabilitiesSafe(userId)
		]);
		return json({ preferences: preferences ?? DEFAULT_PREFERENCES, claude });
	} catch (error) {
		return handleApiError(error);
	}
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	try {
		const userId = requireAuth(locals);
		const body = await parseJsonBody(request);
		const clientEditedAt = readClientEditedAt(request);

		const preferences = unwrapResult(await updatePreferences(userId, body, clientEditedAt));
		if (preferences && changesWidgetGoals(body)) {
			notifyWidgetChange(userId, locals.tokenFamilyId ?? null);
		}
		return respondUpdate({
			key: 'preferences',
			updated: preferences,
			clientEditedAt,
			resourceName: 'Preferences'
		});
	} catch (error) {
		return handleApiError(error);
	}
};
