import type { RequestHandler } from './$types';
import { deleteTrainingRoute, putTrainingRoute } from '$lib/server/training-routes';

export const PUT: RequestHandler = putTrainingRoute('measurement');
export const DELETE: RequestHandler = deleteTrainingRoute('measurement');
