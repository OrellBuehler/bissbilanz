import type { RequestHandler } from './$types';
import { listTrainingSessions } from '$lib/server/training';
import { listTrainingRoute } from '$lib/server/training-routes';

export const GET: RequestHandler = listTrainingRoute(listTrainingSessions);
