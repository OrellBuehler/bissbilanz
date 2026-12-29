import type {
	ExerciseDoc,
	GoalDoc,
	PlanDoc,
	SessionDoc,
	TrainingItem,
	TrainingSet
} from '$lib/training/types';

export const trainingId = (n: number) => `7a000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const trainingSet = (id: string, patch: Partial<TrainingSet> = {}): TrainingSet => ({
	id,
	kind: 'work',
	target: { kg: 80, reps: [6, 8] },
	actual: { kg: 80, reps: 8 },
	effort: null,
	status: 'done',
	startedAt: null,
	doneAt: '2026-03-02T17:05:00.000Z',
	heart: null,
	...patch
});

export const trainingItem = (
	id: string,
	sets: TrainingSet[],
	patch: Partial<TrainingItem> = {}
): TrainingItem => ({
	id,
	exerciseId: 'barbell-back-squat',
	name: 'Barbell back squat',
	group: null,
	mode: 'reps',
	perSide: false,
	restSec: 120,
	note: null,
	pain: null,
	sets,
	...patch
});

export const sessionDoc = (patch: Partial<SessionDoc> = {}): SessionDoc => ({
	schemaVersion: 1,
	rev: 1,
	name: null,
	planId: null,
	planDayId: null,
	bodyWeightKg: null,
	readiness: null,
	origin: 'logged',
	activity: 'strength',
	cardio: null,
	recordedBy: null,
	distanceM: null,
	workoutEffort: null,
	heart: null,
	notes: null,
	items: [],
	energy: null,
	linkedWorkout: null,
	exported: [],
	...patch
});

/** Every field filled. */
export const fullSessionDoc = (): SessionDoc =>
	sessionDoc({
		rev: 12,
		name: 'Beine 🦵',
		planId: trainingId(900),
		planDayId: trainingId(901),
		bodyWeightKg: 78.4,
		readiness: 7,
		cardio: { easyMin: 0, moderateMin: 10, hardMin: 4.5, source: 'rating' },
		recordedBy: 'watch',
		distanceM: 1500,
		workoutEffort: 7,
		heart: {
			avg: 118,
			peak: 164,
			zoneSeconds: [600, 900, 300],
			curve: [90, 110, 140, 164],
			curveStepSec: 15,
			source: 'apple_watch'
		},
		notes: 'Gut geschlafen\nZeile 2',
		items: [
			trainingItem(
				trainingId(1),
				[
					trainingSet(trainingId(11), {
						kind: 'warmup',
						target: { kg: 40, reps: [5, 5] },
						actual: { kg: 40, reps: 5 }
					}),
					trainingSet(trainingId(12), {
						effort: 1.5,
						heart: { before: 98, peak: 155, after60: 121, samples: 14 }
					})
				],
				{ group: 'A', weightStepKg: 1.25, note: 'Low bar', pain: { score: 2, note: 'Left knee' } }
			),
			trainingItem(
				trainingId(2),
				[
					trainingSet(trainingId(21), {
						target: { seconds: 40 },
						actual: { seconds: 40, secondsRight: 38 },
						startedAt: '2026-03-02T17:20:00.000Z',
						doneAt: '2026-03-02T17:21:30.000Z'
					}),
					trainingSet(trainingId(22), { actual: null, status: 'skipped', doneAt: null })
				],
				{
					exerciseId: trainingId(800),
					name: 'Eigene Übung',
					group: 'A',
					mode: 'seconds',
					perSide: true,
					restSec: 60
				}
			)
		],
		energy: { met: 5, source: 'estimate' },
		linkedWorkout: {
			source: 'apple_health',
			externalId: 'HK-1',
			startedAt: '2026-03-02T17:00:00.000Z',
			endedAt: '2026-03-02T18:00:00.000Z',
			kcal: 320.5
		},
		exported: [{ source: 'apple_health', externalId: 'HK-2' }]
	});

export const planDoc = (patch: Partial<PlanDoc> = {}): PlanDoc => ({
	schemaVersion: 1,
	repeat: 'weekdays',
	activatedAt: '2026-03-01T08:00:00.000Z',
	templateId: 'full-body',
	days: [
		{
			id: trainingId(901),
			name: 'Tag A',
			weekdays: [1, 4],
			items: [
				{
					id: trainingId(902),
					exerciseId: 'barbell-back-squat',
					group: null,
					perSide: false,
					restSec: null,
					sets: [
						{ kind: 'warmup', count: 2, reps: [5, 5], kg: 40 },
						{ kind: 'work', count: 3, reps: [6, 8], effort: 2 }
					]
				}
			]
		}
	],
	...patch
});

export const goalDoc = (patch: Partial<GoalDoc> = {}): GoalDoc => ({
	schemaVersion: 1,
	extras: ['achilles'],
	rangeMuscles: [],
	sessionsPerWeek: 3,
	cardioMinutes: 90,
	experience: 'trained',
	targets: { quads: 10, chest: 10 },
	overridden: ['chest'],
	...patch
});

export const exerciseDoc = (patch: Partial<ExerciseDoc> = {}): ExerciseDoc => ({
	schemaVersion: 1,
	equipment: 'dumbbell',
	mode: 'reps',
	perSide: false,
	contributions: { quads: 1, glutes: 0.5 },
	alsoInvolved: ['lower-back'],
	weightStepKg: 2,
	...patch
});
