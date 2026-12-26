import { json, type RequestEvent } from '@sveltejs/kit';
import {
	handleApiError,
	notFound,
	parseJsonBody,
	requireAuth,
	unwrapResult,
	withAuthedResource
} from '$lib/server/errors';
import { respondUpdate, staleConflict } from '$lib/server/sync/conflict';
import { deleteTraining, upsertTraining, type TrainingKind } from '$lib/server/training';

const RESOURCE_NAMES: Record<TrainingKind, string> = {
	session: 'Workout',
	plan: 'Training plan',
	goal: 'Training goal',
	exercise: 'Exercise',
	measurement: 'Measurement'
};

type IdEvent = RequestEvent<{ id: string }>;

export const listTrainingRoute =
	<T extends object>(list: (userId: string, query: Record<string, string>) => Promise<T>) =>
	async ({ locals, url }: RequestEvent): Promise<Response> => {
		try {
			return json(await list(requireAuth(locals), Object.fromEntries(url.searchParams)));
		} catch (error) {
			return handleApiError(error);
		}
	};

export const putTrainingRoute = (kind: TrainingKind) =>
	withAuthedResource<IdEvent>(async ({ userId, id, request, clientEditedAt }) => {
		const body = await parseJsonBody(request);
		return respondUpdate({
			key: kind,
			updated: unwrapResult(await upsertTraining(kind, userId, id, body, clientEditedAt)),
			clientEditedAt,
			resourceName: RESOURCE_NAMES[kind]
		});
	});

export const deleteTrainingRoute = (kind: TrainingKind) =>
	withAuthedResource<IdEvent>(async ({ userId, id, clientEditedAt }) => {
		const outcome = await deleteTraining(kind, userId, id, clientEditedAt);
		if (outcome === 'stale') return staleConflict();
		if (outcome === 'missing') return notFound(RESOURCE_NAMES[kind]);
		return new Response(null, { status: 204 });
	});
