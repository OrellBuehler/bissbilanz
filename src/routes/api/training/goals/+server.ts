import type { RequestHandler } from './$types';
import { listTrainingGoals } from '$lib/server/training';
import { listTrainingRoute } from '$lib/server/training-routes';

export const GET: RequestHandler = listTrainingRoute(async (userId) => ({
	goals: await listTrainingGoals(userId)
}));
