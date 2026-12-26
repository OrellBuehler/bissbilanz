import type { RequestHandler } from './$types';
import { handleApiError, requireAuth } from '$lib/server/errors';
import { rateLimit } from '$lib/server/rate-limit';
import { runExclusive } from '$lib/server/exclusive';
import { readFoodPackage } from '$lib/server/food-package/archive';
import { receivePackageUpload } from '$lib/server/food-package/request';
import { planFoodPackageImport } from '$lib/server/food-package/plan';
import { previewStream } from '$lib/server/food-package/preview-stream';

/** Analyze a food package against the account: new items, conflicts, issues. Writes nothing. */
export const POST: RequestHandler = async ({ locals, request }) => {
	try {
		const userId = requireAuth(locals);
		rateLimit(`foods:package:import:${userId}`, 30, 3_600_000);
		const { bytes } = await receivePackageUpload(request);
		const { preview } = await runExclusive(() =>
			planFoodPackageImport(userId, readFoodPackage(bytes))
		);
		return new Response(previewStream(preview), {
			headers: { 'Content-Type': 'application/json' }
		});
	} catch (error) {
		return handleApiError(error);
	}
};
