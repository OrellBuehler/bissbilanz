import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import {
	ApiError,
	handleApiError,
	parseJsonBody,
	requireAccountAccess,
	requireUuid
} from '$lib/server/errors';
import { widgetInstallationUpsertSchema } from '$lib/server/validation/widgets';
import {
	deleteWidgetInstallation,
	saveWidgetInstallation
} from '$lib/server/widgets/installations';
import { apnsConfig } from '$lib/server/widgets/apns';

export const PUT: RequestHandler = async ({ locals, params, request }) => {
	try {
		const userId = requireAccountAccess(locals);
		const installationId = requireUuid(params.id);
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

export const DELETE: RequestHandler = async ({ locals, params }) => {
	try {
		const userId = requireAccountAccess(locals);
		await deleteWidgetInstallation(userId, requireUuid(params.id));
		return new Response(null, { status: 204 });
	} catch (error) {
		return handleApiError(error);
	}
};
