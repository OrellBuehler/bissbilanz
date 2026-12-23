import type { RequestHandler } from './$types';
import { listTrainingPlans } from '$lib/server/training';
import { listTrainingRoute } from '$lib/server/training-routes';

export const GET: RequestHandler = listTrainingRoute(async (userId) => ({
	plans: await listTrainingPlans(userId)
}));
