import type { RequestHandler } from './$types';
import { listTrainingMeasurements } from '$lib/server/training';
import { listTrainingRoute } from '$lib/server/training-routes';

export const GET: RequestHandler = listTrainingRoute(async (userId) => ({
	measurements: await listTrainingMeasurements(userId)
}));
