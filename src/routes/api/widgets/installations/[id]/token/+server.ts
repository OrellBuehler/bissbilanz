import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleApiError, requireAccountAccess, requireUuid } from '$lib/server/errors';
import { rateLimit } from '$lib/server/rate-limit';
import { ACCESS_TOKEN_LIFETIME_MS } from '$lib/server/oauth';
import { mintWidgetAccess } from '$lib/server/widgets/installations';

export const POST: RequestHandler = async ({ locals, params }) => {
	try {
		const userId = requireAccountAccess(locals);
		const installationId = requireUuid(params.id);
		rateLimit(`widgets:token:${userId}`, 10, 3_600_000);

		const { accessToken, refreshToken } = await mintWidgetAccess(
			userId,
			installationId,
			locals.tokenFamilyId ?? null
		);
		return json({
			access_token: accessToken,
			refresh_token: refreshToken,
			token_type: 'Bearer',
			expires_in: ACCESS_TOKEN_LIFETIME_MS / 1000
		});
	} catch (error) {
		return handleApiError(error);
	}
};
