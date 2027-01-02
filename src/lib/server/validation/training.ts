import 'zod-openapi';
import { z } from 'zod';
import { isCalendarDate } from '$lib/import/csv';
import {
	bodySideValues,
	cardioSourceValues,
	energySourceValues,
	experienceValues,
	goalExtraValues,
	healthSourceValues,
	heartSourceValues,
	intensityValues,
	itemModeValues,
	mainGoalValues,
	measurementKindValues,
	planRepeatValues,
	recordedByValues,
	sessionOriginValues,
	setKindValues,
	setStatusValues,
	type ExerciseDoc,
	type GoalDoc,
	type MeasurementDoc,
	type PlanDoc,
	type SessionDoc
} from '$lib/training/types';

export const MAX_TRAINING_DOC_BYTES = 128 * 1024;

const uuid = z.string().uuid().toLowerCase();
const instant = z.string().datetime({ offset: true });
const isoDate = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/)
	.refine(isCalendarDate, 'Invalid calendar date');
const slug = z
	.string()
	.max(64)
	.regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/);
// A slug of the catalogue or the UUID of an own exercise. Unknown slugs pass: an
// app can be newer than the server it talks to.
const exerciseId = z.string().toLowerCase().pipe(slug);
const name = z.string().trim().min(1).max(100);
const nullableText = (max: number) => z.string().max(max).nullable().default(null);
const nullable = <T extends z.ZodType>(schema: T) => schema.nullable().default(null as never);

const schemaVersion = z.number().int().min(1).max(1000).default(1);
const kg = z.number().min(-1000).max(2000);
const reps = z.number().int().min(0).max(10_000);
const seconds = z.number().int().min(0).max(172_800);
const meters = z.number().min(0).max(1_000_000);
const effort = z.number().min(0).max(5).multipleOf(0.5);
const weightStep = z.number().positive().max(100);
const bpm = z.number().min(0).max(300);
const repRange = z
	.array(reps)
	.length(2)
	.refine(([low, high]) => low <= high, 'The lower number of repetitions comes first');

const unique = <T>(rows: T[], key: (row: T) => string) =>
	new Set(rows.map(key)).size === rows.length;

const withinDocLimit = (doc: unknown) =>
	new TextEncoder().encode(JSON.stringify(doc)).length <= MAX_TRAINING_DOC_BYTES;
const docLimitMessage = `The document is larger than ${MAX_TRAINING_DOC_BYTES / 1024} KB`;

const setSchema = z
	.object({
		id: uuid,
		kind: z.enum(setKindValues),
		target: nullable(
			z
				.object({
					kg: kg.nullish(),
					reps: repRange.nullish(),
					seconds: seconds.nullish(),
					meters: meters.nullish(),
					intensity: z.enum(intensityValues).nullish()
				})
				.meta({ id: 'TrainingSetTargetInput' })
		),
		actual: nullable(
			z
				.object({
					kg: kg.nullish(),
					reps: reps.nullish(),
					seconds: seconds.nullish(),
					secondsRight: seconds.nullish(),
					meters: meters.nullish()
				})
				.meta({ id: 'TrainingSetActualInput' })
		),
		effort: nullable(effort),
		status: z.enum(setStatusValues),
		startedAt: nullable(instant),
		doneAt: nullable(instant),
		heart: nullable(
			z
				.object({
					before: nullable(bpm),
					peak: nullable(bpm),
					after60: nullable(bpm),
					samples: z.number().int().min(0).max(100_000)
				})
				.meta({ id: 'TrainingSetHeartInput' })
		)
	})
	.meta({ id: 'TrainingSetInput' });

const itemSchema = z
	.object({
		id: uuid,
		exerciseId,
		name,
		group: nullable(z.string().max(40)),
		mode: z.enum(itemModeValues),
		perSide: z.boolean().default(false),
		restSec: z.number().int().min(0).max(3600),
		weightStepKg: nullable(weightStep),
		note: nullableText(1000),
		pain: nullable(
			z
				.object({ score: z.number().int().min(0).max(10), note: nullableText(1000) })
				.meta({ id: 'TrainingPainInput' })
		),
		sets: z.array(setSchema).max(200)
	})
	.meta({ id: 'TrainingItemInput' });

export const sessionDocSchema = z
	.object({
		schemaVersion,
		rev: z.number().int().min(0).default(0),
		name: nullable(z.string().trim().max(100)),
		planId: nullable(uuid),
		planDayId: nullable(uuid),
		bodyWeightKg: nullable(z.number().positive().max(500)),
		readiness: nullable(z.number().int().min(0).max(10)),
		origin: z.enum(sessionOriginValues).default('logged'),
		activity: slug,
		cardio: nullable(
			z
				.object({
					easyMin: z.number().min(0).max(10_000),
					moderateMin: z.number().min(0).max(10_000),
					hardMin: z.number().min(0).max(10_000),
					source: z.enum(cardioSourceValues)
				})
				.meta({ id: 'TrainingCardioMinutesInput' })
		),
		recordedBy: nullable(z.enum(recordedByValues)),
		distanceM: nullable(meters),
		workoutEffort: nullable(z.number().min(1).max(10)),
		heart: nullable(
			z
				.object({
					avg: bpm,
					peak: bpm,
					zoneSeconds: nullable(z.array(z.number().min(0)).max(20)),
					curve: nullable(z.array(bpm).max(10_000)),
					curveStepSec: z.number().int().min(1).max(600).default(15),
					source: z.enum(heartSourceValues)
				})
				.meta({ id: 'TrainingHeartInput' })
		),
		notes: nullableText(4000),
		items: z.array(itemSchema).max(100),
		energy: nullable(
			z
				.object({ met: z.number().positive().max(30), source: z.enum(energySourceValues) })
				.meta({ id: 'TrainingEnergyInput' })
		),
		linkedWorkout: nullable(
			z
				.object({
					source: z.enum(healthSourceValues),
					externalId: z.string().min(1).max(200),
					startedAt: instant,
					endedAt: instant,
					kcal: z.number().min(0).max(50_000)
				})
				.meta({ id: 'TrainingLinkedWorkoutInput' })
		),
		exported: z
			.array(
				z
					.object({
						source: z.enum(healthSourceValues),
						externalId: z.string().min(1).max(200)
					})
					.meta({ id: 'TrainingExportInput' })
			)
			.max(10)
			.default([])
	})
	.refine((doc) => unique(doc.items, (item) => item.id), {
		message: 'Two exercises share an id',
		path: ['items']
	})
	.refine(
		(doc) =>
			unique(
				doc.items.flatMap((item) => item.sets),
				(set) => set.id
			),
		{ message: 'Two sets share an id', path: ['items'] }
	)
	.refine(withinDocLimit, docLimitMessage)
	.meta({ id: 'TrainingSessionDocInput' }) satisfies z.ZodType<SessionDoc>;

export const planDocSchema = z
	.object({
		schemaVersion,
		repeat: z.enum(planRepeatValues),
		activatedAt: nullable(instant),
		templateId: nullable(slug),
		days: z
			.array(
				z
					.object({
						id: uuid,
						name,
						weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
						items: z
							.array(
								z
									.object({
										id: uuid,
										exerciseId,
										group: nullable(z.string().max(40)),
										perSide: z.boolean().default(false),
										restSec: nullable(z.number().int().min(0).max(3600)),
										sets: z
											.array(
												z
													.object({
														kind: z.enum(setKindValues),
														count: z.number().int().min(1).max(50),
														reps: repRange.nullish(),
														seconds: seconds.nullish(),
														meters: meters.nullish(),
														intensity: z.enum(intensityValues).nullish(),
														kg: kg.nullish(),
														effort: effort.nullish()
													})
													.meta({ id: 'TrainingPlanSetInput' })
											)
											.max(20)
									})
									.meta({ id: 'TrainingPlanItemInput' })
							)
							.max(100)
					})
					.meta({ id: 'TrainingPlanDayInput' })
			)
			.max(31)
	})
	.refine((doc) => unique(doc.days, (day) => day.id), {
		message: 'Two days share an id',
		path: ['days']
	})
	.refine(
		(doc) =>
			unique(
				doc.days.flatMap((day) => day.items),
				(item) => item.id
			),
		{ message: 'Two exercises share an id', path: ['days'] }
	)
	.refine(withinDocLimit, docLimitMessage)
	.meta({ id: 'TrainingPlanDocInput' }) satisfies z.ZodType<PlanDoc>;

const muscleList = z.array(slug).max(60);
const muscleRecord = <T extends z.ZodType<number>>(value: T) =>
	z.record(slug, value).refine((values) => Object.keys(values).length <= 60, 'At most 60 muscles');

export const goalDocSchema = z
	.object({
		schemaVersion,
		extras: z.array(z.enum(goalExtraValues)).max(goalExtraValues.length).default([]),
		rangeMuscles: muscleList.default([]),
		sessionsPerWeek: z.number().int().min(0).max(14),
		cardioMinutes: nullable(z.number().int().min(0).max(10_080)),
		experience: z.enum(experienceValues),
		targets: muscleRecord(z.number().min(0).max(100)),
		overridden: muscleList.default([])
	})
	.meta({ id: 'TrainingGoalDocInput' }) satisfies z.ZodType<GoalDoc>;

export const exerciseDocSchema = z
	.object({
		schemaVersion,
		equipment: slug,
		mode: z.enum(itemModeValues),
		perSide: z.boolean().default(false),
		contributions: muscleRecord(
			z.number().refine((share) => share === 1 || share === 0.5, 'A share is 1 or 0.5')
		),
		alsoInvolved: muscleList.default([]),
		weightStepKg: nullable(weightStep)
	})
	.meta({ id: 'TrainingExerciseDocInput' }) satisfies z.ZodType<ExerciseDoc>;

export const measurementDocSchema = z
	.object({ schemaVersion, note: nullableText(1000) })
	.meta({ id: 'TrainingMeasurementDocInput' }) satisfies z.ZodType<MeasurementDoc>;

export const trainingSessionWriteSchema = z
	.object({
		date: isoDate,
		startedAt: instant,
		endedAt: nullable(instant),
		netKcal: nullable(z.number().int().min(0).max(50_000)),
		doc: sessionDocSchema
	})
	.refine((data) => !data.endedAt || new Date(data.endedAt) >= new Date(data.startedAt), {
		message: 'endedAt must not be before startedAt',
		path: ['endedAt']
	})
	.meta({ id: 'TrainingSessionWrite' });

export const trainingPlanWriteSchema = z
	.object({ name, archived: z.boolean().default(false), doc: planDocSchema })
	.meta({ id: 'TrainingPlanWrite' });

const isMonday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 1;

export const trainingGoalWriteSchema = z
	.object({
		startDate: isoDate.refine(isMonday, 'A goal period starts on a Monday'),
		endDate: nullable(isoDate),
		mainGoal: z.enum(mainGoalValues),
		doc: goalDocSchema
	})
	.refine((data) => !data.endDate || data.endDate >= data.startDate, {
		message: 'endDate must not be before startDate',
		path: ['endDate']
	})
	.meta({ id: 'TrainingGoalWrite' });

export const trainingExerciseWriteSchema = z
	.object({ name, archived: z.boolean().default(false), doc: exerciseDocSchema })
	.meta({ id: 'TrainingExerciseWrite' });

export const trainingMeasurementWriteSchema = z
	.object({
		kind: z.enum(measurementKindValues),
		date: isoDate,
		side: nullable(z.enum(bodySideValues)),
		value: z.number().min(0).max(200),
		doc: measurementDocSchema.default({ schemaVersion: 1, note: null })
	})
	.meta({ id: 'TrainingMeasurementWrite' });

export const trainingSessionsQuerySchema = z.object({
	from: isoDate.optional(),
	to: isoDate.optional(),
	limit: z.coerce.number().int().min(1).max(200).optional(),
	before: z.string().max(100).optional()
});
