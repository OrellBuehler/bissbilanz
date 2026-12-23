import type { RequestHandler } from './$types';
import { listTrainingExercises } from '$lib/server/training';
import { listTrainingRoute } from '$lib/server/training-routes';

export const GET: RequestHandler = listTrainingRoute(async (userId) => ({
	exercises: await listTrainingExercises(userId)
}));
