import 'zod-openapi';
import { z } from 'zod';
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
	setStatusValues
} from '$lib/training/types';

const open = (values: readonly string[], description?: string) =>
	z.string().meta({ 'x-extensible-enum': [...values], ...(description ? { description } : {}) });

const uuid = z.string().uuid();

const setSchema = z
	.object({
		id: uuid,
		kind: open(setKindValues),
		target: z
			.object({
				kg: z.number().nullable().optional(),
				reps: z.array(z.number().int()).nullable().optional(),
				seconds: z.number().int().nullable().optional(),
				meters: z.number().nullable().optional(),
				intensity: open(intensityValues).nullable().optional()
			})
			.meta({
				id: 'TrainingSetTarget',
				description: 'What was planned; reps is the lowest and the highest number.'
			})
			.nullable(),
		actual: z
			.object({
				kg: z.number().nullable().optional(),
				reps: z.number().int().nullable().optional(),
				seconds: z.number().int().nullable().optional(),
				secondsRight: z.number().int().nullable().optional(),
				meters: z.number().nullable().optional()
			})
			.meta({
				id: 'TrainingSetActual',
				description:
					'What was done. On a bodyweight exercise kg is extra weight, negative for assistance.'
			})
			.nullable(),
		effort: z
			.number()
			.nullable()
			.meta({ description: 'Repetitions left, 0 to 5 in half steps; 5 means 5 or more.' }),
		status: open(setStatusValues),
		startedAt: z.string().nullable(),
		doneAt: z.string().nullable(),
		heart: z
			.object({
				before: z.number().nullable(),
				peak: z.number().nullable(),
				after60: z.number().nullable(),
				samples: z.number().int()
			})
			.meta({ id: 'TrainingSetHeart' })
			.nullable()
	})
	.meta({ id: 'TrainingSet' });

const itemSchema = z
	.object({
		id: uuid,
		exerciseId: z.string().meta({
			description:
				"A slug of the exercise catalogue or the UUID of one of the user's own exercises. The name stays readable when neither is known."
		}),
		name: z.string(),
		group: z.string().nullable(),
		mode: open(itemModeValues),
		perSide: z.boolean(),
		restSec: z.number().int(),
		weightStepKg: z.number().nullable().optional().meta({
			description:
				"The step of the weight buttons in this workout. Without one it is the exercise's own, else the one of its equipment."
		}),
		note: z.string().nullable(),
		pain: z
			.object({ score: z.number().int(), note: z.string().nullable() })
			.meta({
				id: 'TrainingPain',
				description: 'A note the user made. Show it; no rule may read it.'
			})
			.nullable(),
		sets: z.array(setSchema)
	})
	.meta({ id: 'TrainingItem' });

const sessionDocSchema = z
	.object({
		schemaVersion: z.number().int(),
		rev: z.number().int(),
		name: z.string().nullable(),
		planId: uuid.nullable(),
		planDayId: uuid.nullable(),
		bodyWeightKg: z.number().nullable(),
		readiness: z.number().int().nullable(),
		origin: open(sessionOriginValues),
		activity: z
			.string()
			.meta({ description: "'strength' or a cardio activity such as 'running'; an open list." }),
		cardio: z
			.object({
				easyMin: z.number(),
				moderateMin: z.number(),
				hardMin: z.number(),
				source: open(cardioSourceValues)
			})
			.meta({ id: 'TrainingCardioMinutes' })
			.nullable(),
		recordedBy: open(recordedByValues).nullable(),
		distanceM: z.number().nullable(),
		workoutEffort: z.number().nullable(),
		heart: z
			.object({
				avg: z.number(),
				peak: z.number(),
				zoneSeconds: z.array(z.number()).nullable(),
				curve: z.array(z.number()).nullable(),
				curveStepSec: z.number().int(),
				source: open(heartSourceValues)
			})
			.meta({ id: 'TrainingHeart' })
			.nullable(),
		notes: z.string().nullable(),
		items: z.array(itemSchema),
		energy: z
			.object({ met: z.number(), source: open(energySourceValues) })
			.meta({ id: 'TrainingEnergy' })
			.nullable(),
		linkedWorkout: z
			.object({
				source: open(healthSourceValues),
				externalId: z.string(),
				startedAt: z.string(),
				endedAt: z.string(),
				kcal: z.number()
			})
			.meta({ id: 'TrainingLinkedWorkout' })
			.nullable(),
		exported: z.array(
			z
				.object({ source: open(healthSourceValues), externalId: z.string() })
				.meta({ id: 'TrainingExport' })
		)
	})
	.meta({ id: 'TrainingSessionDoc' });

const stamps = { createdAt: z.string().optional(), updatedAt: z.string().optional() };

const sessionSchema = z
	.object({
		id: uuid,
		date: z.string().meta({ description: 'The local day the workout belongs to.' }),
		startedAt: z.string(),
		endedAt: z.string().nullable().meta({
			description: 'null while the workout still runs; leave such a row out of every total.'
		}),
		netKcal: z.number().int().nullable(),
		doc: sessionDocSchema,
		...stamps
	})
	.meta({ id: 'TrainingSession' });

const planSchema = z
	.object({
		id: uuid,
		name: z.string(),
		archived: z.boolean(),
		doc: z
			.object({
				schemaVersion: z.number().int(),
				repeat: open(planRepeatValues),
				activatedAt: z.string().nullable().meta({
					description: 'The active plan is the one with the latest value.'
				}),
				templateId: z.string().nullable(),
				days: z.array(
					z
						.object({
							id: uuid,
							name: z.string(),
							weekdays: z.array(z.number().int()),
							items: z.array(
								z
									.object({
										id: uuid,
										exerciseId: z.string(),
										group: z.string().nullable(),
										perSide: z.boolean(),
										restSec: z.number().int().nullable(),
										sets: z.array(
											z
												.object({
													kind: open(setKindValues),
													count: z.number().int(),
													reps: z.array(z.number().int()).nullable().optional(),
													seconds: z.number().int().nullable().optional(),
													meters: z.number().nullable().optional(),
													intensity: open(intensityValues).nullable().optional(),
													kg: z.number().nullable().optional(),
													effort: z.number().nullable().optional()
												})
												.meta({ id: 'TrainingPlanSet' })
										)
									})
									.meta({ id: 'TrainingPlanItem' })
							)
						})
						.meta({ id: 'TrainingPlanDay' })
				)
			})
			.meta({ id: 'TrainingPlanDoc' }),
		...stamps
	})
	.meta({ id: 'TrainingPlan' });

const goalSchema = z
	.object({
		id: uuid,
		startDate: z.string(),
		endDate: z.string().nullable(),
		mainGoal: open(mainGoalValues),
		doc: z
			.object({
				schemaVersion: z.number().int(),
				extras: z.array(open(goalExtraValues)),
				rangeMuscles: z.array(z.string()),
				sessionsPerWeek: z.number().int(),
				cardioMinutes: z.number().int().nullable(),
				experience: open(experienceValues),
				targets: z.record(z.string(), z.number()),
				overridden: z.array(z.string())
			})
			.meta({ id: 'TrainingGoalDoc' }),
		...stamps
	})
	.meta({ id: 'TrainingGoal' });

const exerciseSchema = z
	.object({
		id: uuid,
		name: z.string(),
		archived: z.boolean(),
		doc: z
			.object({
				schemaVersion: z.number().int(),
				equipment: z.string(),
				mode: open(itemModeValues),
				perSide: z.boolean(),
				contributions: z.record(z.string(), z.number()).meta({
					description:
						'Muscle id to the share of a set it counts: 1 for a target, 0.5 for a helper.'
				}),
				alsoInvolved: z.array(z.string()),
				weightStepKg: z.number().nullable()
			})
			.meta({ id: 'TrainingExerciseDoc' }),
		...stamps
	})
	.meta({ id: 'TrainingExercise' });

const measurementSchema = z
	.object({
		id: uuid,
		kind: open(measurementKindValues),
		date: z.string(),
		side: open(bodySideValues).nullable(),
		value: z.number(),
		doc: z
			.object({ schemaVersion: z.number().int(), note: z.string().nullable() })
			.meta({ id: 'TrainingMeasurementDoc' }),
		...stamps
	})
	.meta({ id: 'TrainingMeasurement' });

export const trainingSessionsResponseSchema = z
	.object({
		sessions: z.array(sessionSchema),
		nextBefore: z.string().nullable().meta({
			description: 'Pass as before for the next, older page; null on the last one.'
		})
	})
	.meta({ id: 'TrainingSessionsResponse' });
export const trainingSessionResponseSchema = z
	.object({ session: sessionSchema })
	.meta({ id: 'TrainingSessionResponse' });

export const trainingPlansResponseSchema = z
	.object({ plans: z.array(planSchema) })
	.meta({ id: 'TrainingPlansResponse' });
export const trainingPlanResponseSchema = z
	.object({ plan: planSchema })
	.meta({ id: 'TrainingPlanResponse' });

export const trainingGoalsResponseSchema = z
	.object({ goals: z.array(goalSchema) })
	.meta({ id: 'TrainingGoalsResponse' });
export const trainingGoalResponseSchema = z
	.object({ goal: goalSchema })
	.meta({ id: 'TrainingGoalResponse' });

export const trainingExercisesResponseSchema = z
	.object({ exercises: z.array(exerciseSchema) })
	.meta({ id: 'TrainingExercisesResponse' });
export const trainingExerciseResponseSchema = z
	.object({ exercise: exerciseSchema })
	.meta({ id: 'TrainingExerciseResponse' });

export const trainingMeasurementsResponseSchema = z
	.object({ measurements: z.array(measurementSchema) })
	.meta({ id: 'TrainingMeasurementsResponse' });
export const trainingMeasurementResponseSchema = z
	.object({ measurement: measurementSchema })
	.meta({ id: 'TrainingMeasurementResponse' });
