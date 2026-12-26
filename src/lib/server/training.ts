import { and, asc, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { getDB } from '$lib/server/db';
import { ApiError, unwrapResult, withValidation } from '$lib/server/errors';
import {
	trainingExercises,
	trainingGoals,
	trainingMeasurements,
	trainingPlans,
	trainingSessions
} from '$lib/server/schema';
import { isStaleDelete, lwwGuard, lwwStamp } from '$lib/server/sync/conflict';
import type { Result } from '$lib/server/types';
import {
	trainingExerciseWriteSchema,
	trainingGoalWriteSchema,
	trainingMeasurementWriteSchema,
	trainingPlanWriteSchema,
	trainingSessionWriteSchema,
	trainingSessionsQuerySchema
} from '$lib/server/validation/training';

/** The columns a session keeps beside its document, from the validated request. */
const sessionColumns = (data: z.output<typeof trainingSessionWriteSchema>) => ({
	date: data.date,
	startedAt: new Date(data.startedAt),
	endedAt: data.endedAt ? new Date(data.endedAt) : null,
	planId: data.doc.planId,
	netKcal: data.netKcal,
	doc: data.doc
});

type TrainingTable =
	| typeof trainingSessions
	| typeof trainingPlans
	| typeof trainingGoals
	| typeof trainingExercises
	| typeof trainingMeasurements;

const kind = <T extends TrainingTable, S extends z.ZodType>(
	table: T,
	schema: S,
	toColumns: (data: z.output<S>) => Omit<T['$inferInsert'], 'userId' | 'id'>
) => ({ table, schema, toColumns });

export const trainingKinds = {
	session: kind(trainingSessions, trainingSessionWriteSchema, sessionColumns),
	plan: kind(trainingPlans, trainingPlanWriteSchema, (data) => data),
	goal: kind(trainingGoals, trainingGoalWriteSchema, (data) => data),
	exercise: kind(trainingExercises, trainingExerciseWriteSchema, (data) => data),
	measurement: kind(trainingMeasurements, trainingMeasurementWriteSchema, (data) => data)
};

export type TrainingKind = keyof typeof trainingKinds;
type Row<K extends TrainingKind> = Omit<
	(typeof trainingKinds)[K]['table']['$inferSelect'],
	'userId' | 'planId'
>;

/**
 * The columns of a validated row. The five tables differ only in these, so the shared
 * statements are typed against one of them.
 */
export const trainingColumnsFor = (kindName: TrainingKind, data: unknown) => {
	const { toColumns } = trainingKinds[kindName];
	return (toColumns as (data: unknown) => typeof trainingSessions.$inferInsert)(data);
};

/** A row as it is answered: `planId` is only a copy of the document's, for queries. */
const publicRow = <T extends { userId: string; planId?: string | null }>({
	userId: _userId,
	planId: _planId,
	...row
}: T) => row;

/** Creates or replaces a row by its client id; undefined when a newer edit is stored. */
export const upsertTraining = <K extends TrainingKind>(
	kindName: K,
	userId: string,
	id: string,
	payload: unknown,
	clientEditedAt?: Date | null
): Promise<Result<Row<K> | undefined>> => {
	const { schema } = trainingKinds[kindName];
	const table = trainingKinds[kindName].table as typeof trainingSessions;
	return withValidation(schema as z.ZodType, payload, async (data) => {
		const values = {
			...trainingColumnsFor(kindName, data),
			userId,
			id,
			updatedAt: lwwStamp(clientEditedAt)
		};
		const [row] = await getDB()
			.insert(table)
			.values(values)
			.onConflictDoUpdate({
				target: [table.userId, table.id],
				set: values,
				setWhere: lwwGuard(table.updatedAt, clientEditedAt)
			})
			.returning();
		return row ? (publicRow(row) as unknown as Row<K>) : undefined;
	});
};

export type DeleteOutcome = 'deleted' | 'stale' | 'missing';

export const deleteTraining = async (
	kindName: TrainingKind,
	userId: string,
	id: string,
	clientEditedAt?: Date | null
): Promise<DeleteOutcome> => {
	const { table } = trainingKinds[kindName];
	if (await isStaleDelete(table, id, userId, clientEditedAt)) return 'stale';
	const deleted = await getDB()
		.delete(table)
		.where(and(eq(table.id, id), eq(table.userId, userId)))
		.returning({ id: table.id });
	return deleted.length > 0 ? 'deleted' : 'missing';
};

const DEFAULT_PAGE = 100;

const parseBefore = (value: string): SQL => {
	const [instant, id] = value.split('_');
	const startedAt = new Date(instant);
	if (Number.isNaN(startedAt.getTime()) || (id !== undefined && !/^[0-9a-f-]{36}$/i.test(id))) {
		throw new ApiError(400, 'before must be the nextBefore of an earlier page or an instant');
	}
	const at = sql`${startedAt.toISOString()}::timestamptz`;
	return id
		? sql`(${trainingSessions.startedAt}, ${trainingSessions.id}) < (${at}, ${id}::uuid)`
		: sql`${trainingSessions.startedAt} < ${at}`;
};

/** Newest first, a running workout included. */
export const listTrainingSessions = async (userId: string, query: Record<string, string>) => {
	const parsed = unwrapResult(trainingSessionsQuerySchema.safeParse(query));
	const { from, to, before, limit = DEFAULT_PAGE } = parsed;
	const rows = await getDB()
		.select()
		.from(trainingSessions)
		.where(
			and(
				eq(trainingSessions.userId, userId),
				from ? gte(trainingSessions.date, from) : undefined,
				to ? lte(trainingSessions.date, to) : undefined,
				before ? parseBefore(before) : undefined
			)
		)
		.orderBy(desc(trainingSessions.startedAt), desc(trainingSessions.id))
		.limit(limit + 1);
	const page = rows.slice(0, limit);
	const last = page.at(-1);
	return {
		sessions: page.map(publicRow),
		nextBefore: rows.length > limit && last ? `${last.startedAt.toISOString()}_${last.id}` : null
	};
};

export const listTrainingPlans = async (userId: string) =>
	(
		await getDB()
			.select()
			.from(trainingPlans)
			.where(eq(trainingPlans.userId, userId))
			.orderBy(asc(trainingPlans.name), asc(trainingPlans.id))
	).map(publicRow);

export const listTrainingGoals = async (userId: string) =>
	(
		await getDB()
			.select()
			.from(trainingGoals)
			.where(eq(trainingGoals.userId, userId))
			.orderBy(desc(trainingGoals.startDate), desc(trainingGoals.updatedAt), desc(trainingGoals.id))
	).map(publicRow);

export const listTrainingExercises = async (userId: string) =>
	(
		await getDB()
			.select()
			.from(trainingExercises)
			.where(eq(trainingExercises.userId, userId))
			.orderBy(asc(trainingExercises.name), asc(trainingExercises.id))
	).map(publicRow);

export const listTrainingMeasurements = async (userId: string) =>
	(
		await getDB()
			.select()
			.from(trainingMeasurements)
			.where(eq(trainingMeasurements.userId, userId))
			.orderBy(desc(trainingMeasurements.date), desc(trainingMeasurements.id))
	).map(publicRow);
