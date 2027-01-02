/**
 * The documents of the workout module, as the server stores them and every client
 * keeps them. A document is replaced as a whole, so a field belongs here from the
 * day any build may write it. `null` and an absent key mean the same. A field added after
 * all raises TRAINING_SCHEMA_VERSION: every save carries the version of its build, so the
 * server can keep what an older one leaves out.
 */

export const TRAINING_SCHEMA_VERSION = 1;

export const sessionOriginValues = ['logged', 'imported'] as const;
export const itemModeValues = ['reps', 'seconds', 'cardio'] as const;
export const setKindValues = ['warmup', 'work'] as const;
export const setStatusValues = ['open', 'done', 'skipped'] as const;
export const intensityValues = ['easy', 'moderate', 'hard'] as const;
export const cardioSourceValues = ['heart', 'rating', 'type'] as const;
export const recordedByValues = ['watch', 'health'] as const;
export const heartSourceValues = ['strap', 'apple_watch', 'watch', 'unknown'] as const;
export const energySourceValues = ['estimate', 'manual'] as const;
export const healthSourceValues = ['apple_health', 'health_connect'] as const;
export const planRepeatValues = ['weekdays', 'rotation'] as const;
export const mainGoalValues = [
	'muscle',
	'strength',
	'endurance',
	'health',
	'cut',
	'mobility',
	'maintain'
] as const;
export const goalExtraValues = ['achilles', 'knee', 'range'] as const;
export const experienceValues = ['new', 'trained'] as const;
export const measurementKindValues = ['knee_to_wall', 'straight_leg_raise'] as const;
export const bodySideValues = ['left', 'right'] as const;

export type SessionOrigin = (typeof sessionOriginValues)[number];
export type ItemMode = (typeof itemModeValues)[number];
export type SetKind = (typeof setKindValues)[number];
export type SetStatus = (typeof setStatusValues)[number];
export type Intensity = (typeof intensityValues)[number];
export type CardioSource = (typeof cardioSourceValues)[number];
export type MainGoal = (typeof mainGoalValues)[number];
export type MeasurementKind = (typeof measurementKindValues)[number];
export type BodySide = (typeof bodySideValues)[number];

/** A slug of the shipped catalogue, or the UUID of one of the user's own exercises. */
export type ExerciseId = string;
/** An id of `training-data`'s muscle groups. */
export type MuscleId = string;

export type SetTarget = {
	kg?: number | null;
	/** Lowest and highest repetitions. */
	reps?: number[] | null;
	seconds?: number | null;
	meters?: number | null;
	intensity?: Intensity | null;
};

export type SetActual = {
	/** Extra weight on a bodyweight exercise; negative is assistance. */
	kg?: number | null;
	reps?: number | null;
	seconds?: number | null;
	secondsRight?: number | null;
	meters?: number | null;
};

export type SetHeart = {
	before: number | null;
	peak: number | null;
	after60: number | null;
	samples: number;
};

export type TrainingSet = {
	id: string;
	kind: SetKind;
	target: SetTarget | null;
	actual: SetActual | null;
	/** Repetitions left, 0 to 5 in half steps; 5 means 5 or more. */
	effort: number | null;
	status: SetStatus;
	/** Known for timed sets only. */
	startedAt: string | null;
	doneAt: string | null;
	heart: SetHeart | null;
};

export type TrainingItem = {
	id: string;
	exerciseId: ExerciseId;
	/** Kept so a workout still reads after its exercise is gone. */
	name: string;
	/** Items with the same group form a superset. */
	group: string | null;
	mode: ItemMode;
	perSide: boolean;
	restSec: number;
	/** The step of the weight buttons; without one the exercise's own. */
	weightStepKg?: number | null;
	note: string | null;
	/** Stored and shown, read by no rule. */
	pain: { score: number; note: string | null } | null;
	sets: TrainingSet[];
};

export type CardioMinutes = {
	easyMin: number;
	moderateMin: number;
	hardMin: number;
	source: CardioSource;
};

export type SessionHeart = {
	avg: number;
	peak: number;
	zoneSeconds: number[] | null;
	curve: number[] | null;
	curveStepSec: number;
	source: (typeof heartSourceValues)[number];
};

export type LinkedWorkout = {
	source: (typeof healthSourceValues)[number];
	externalId: string;
	startedAt: string;
	endedAt: string;
	kcal: number;
};

export type SessionDoc = {
	schemaVersion: number;
	/** +1 for every accepted event. */
	rev: number;
	name: string | null;
	planId: string | null;
	planDayId: string | null;
	bodyWeightKg: number | null;
	/** How recovered the user felt at the start, 0 to 10. */
	readiness: number | null;
	origin: SessionOrigin;
	/** `strength` or an id of the cardio activities; an open list. */
	activity: string;
	cardio: CardioMinutes | null;
	recordedBy: (typeof recordedByValues)[number] | null;
	distanceM: number | null;
	/** Effort of the whole workout, 1 to 10. */
	workoutEffort: number | null;
	heart: SessionHeart | null;
	notes: string | null;
	items: TrainingItem[];
	energy: { met: number; source: (typeof energySourceValues)[number] } | null;
	linkedWorkout: LinkedWorkout | null;
	exported: { source: (typeof healthSourceValues)[number]; externalId: string }[];
};

export type PlanSet = {
	kind: SetKind;
	count: number;
	reps?: number[] | null;
	seconds?: number | null;
	meters?: number | null;
	intensity?: Intensity | null;
	kg?: number | null;
	effort?: number | null;
};

export type PlanItem = {
	id: string;
	exerciseId: ExerciseId;
	group: string | null;
	perSide: boolean;
	restSec: number | null;
	sets: PlanSet[];
};

export type PlanDay = {
	id: string;
	name: string;
	/** Sunday 0 to Saturday 6. */
	weekdays: number[];
	items: PlanItem[];
};

export type PlanDoc = {
	schemaVersion: number;
	repeat: (typeof planRepeatValues)[number];
	/** The active plan is the one with the latest value. */
	activatedAt: string | null;
	templateId: string | null;
	days: PlanDay[];
};

export type GoalDoc = {
	schemaVersion: number;
	extras: (typeof goalExtraValues)[number][];
	rangeMuscles: MuscleId[];
	sessionsPerWeek: number;
	cardioMinutes: number | null;
	experience: (typeof experienceValues)[number];
	/** Weekly sets per muscle, worked out when the period was saved. */
	targets: Record<MuscleId, number>;
	overridden: MuscleId[];
};

export type ExerciseDoc = {
	schemaVersion: number;
	equipment: string;
	mode: ItemMode;
	perSide: boolean;
	/** 1 for a target muscle, 0.5 for a helper. */
	contributions: Record<MuscleId, number>;
	/** Named, but counted as 0 sets. */
	alsoInvolved: MuscleId[];
	weightStepKg: number | null;
};

export type MeasurementDoc = {
	schemaVersion: number;
	note: string | null;
};

type Stamps = { createdAt?: string; updatedAt?: string };

export type TrainingSession = Stamps & {
	id: string;
	/** The local day the workout belongs to. */
	date: string;
	startedAt: string;
	/** null while the workout runs; every total ignores such a row. */
	endedAt: string | null;
	netKcal: number | null;
	doc: SessionDoc;
};

export type TrainingPlan = Stamps & { id: string; name: string; archived: boolean; doc: PlanDoc };

export type TrainingGoal = Stamps & {
	id: string;
	startDate: string;
	endDate: string | null;
	mainGoal: MainGoal;
	doc: GoalDoc;
};

export type TrainingExercise = Stamps & {
	id: string;
	name: string;
	archived: boolean;
	doc: ExerciseDoc;
};

export type TrainingMeasurement = Stamps & {
	id: string;
	kind: MeasurementKind;
	date: string;
	side: BodySide | null;
	value: number;
	doc: MeasurementDoc;
};
