import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import {
	ApiError,
	handleApiError,
	parseJsonBody,
	requireAccountAccess,
	requireAuth,
	requireUuid
} from '$lib/server/errors';
import { rateLimit } from '$lib/server/rate-limit';
import { widgetInstallationUpsertSchema } from '$lib/server/validation/widgets';
import {
	deleteWidgetInstallation,
	saveWidgetInstallation
} from '$lib/server/widgets/installations';
import { apnsConfig } from '$lib/server/widgets/apns';
import { isWidgetToken } from '$lib/server/widgets/scope';

export const PUT: RequestHandler = async ({ locals, params, request }) => {
	try {
		const userId = requireAccountAccess(locals);
		const installationId = requireUuid(params.id);
		// An app registers when its token changes and once a day.
		rateLimit(`widgets:installation:${userId}`, 30, 3_600_000);
		const parsed = widgetInstallationUpsertSchema.safeParse(await parseJsonBody(request));
		if (!parsed.success) {
			throw new ApiError(400, 'Invalid request body', z.flattenError(parsed.error).fieldErrors);
		}

		const row = await saveWidgetInstallation(
			userId,
			installationId,
			parsed.data,
			locals.tokenFamilyId ?? null
		);
		return json({
			installationId: row.installationId,
			hasPushToken: row.pushToken !== null,
			pushEnabled: apnsConfig() !== null
		});
	} catch (error) {
		return handleApiError(error);
	}
};

/**
 * The app removes its installation on sign-out. A widget extension token may
 * remove only the installation it was minted for: after a sign-out the app
 * could not report (offline, an expired session), it keeps that narrow
 * credential until this succeeds.
 */
export const DELETE: RequestHandler = async ({ locals, params }) => {
	try {
		if (isWidgetToken(locals)) {
			const userId = requireAuth(locals);
			const installationId = requireUuid(params.id);
			if (!locals.tokenFamilyId)
				throw new ApiError(403, 'This action is not available to this token');
			await deleteWidgetInstallation(userId, installationId, locals.tokenFamilyId);
		} else {
			const userId = requireAccountAccess(locals);
			await deleteWidgetInstallation(userId, requireUuid(params.id));
		}
		return new Response(null, { status: 204 });
	} catch (error) {
		return handleApiError(error);
	}
};
