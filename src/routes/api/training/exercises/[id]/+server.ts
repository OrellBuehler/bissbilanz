import type { RequestHandler } from './$types';
import { deleteTrainingRoute, putTrainingRoute } from '$lib/server/training-routes';

export const PUT: RequestHandler = putTrainingRoute('exercise');
export const DELETE: RequestHandler = deleteTrainingRoute('exercise');
