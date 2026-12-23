import type { Activity, TrainingRules } from './catalog';
import type { CardioMinutes, Intensity, SessionDoc } from './types';

/**
 * Easy, moderate and hard minutes of a workout, and its calories net of rest.
 * Worked out once when a workout is saved and stored with it. Pinned by
 * `tests/fixtures/shared/training-cardio.json` (Kotlin `training/Cardio.kt`, which
 * iOS calls).
 */
type CardioPart = {
	activityId: string;
	seconds: number;
	meters: number | null;
	intensity: Intensity | null;
};

export type CardioInput = {
	startedAt: string;
	endedAt: string | null;
	doc: Pick<SessionDoc, 'activity' | 'items' | 'distanceM' | 'workoutEffort' | 'bodyWeightKg'>;
};

export type CardioData = { activityById: Map<string, Activity>; rules: TrainingRules };

export const STRENGTH = 'strength';

export function intensityOfRating(rating: number, rules: TrainingRules): Intensity {
	if (rating >= rules.cardio.hardFromRating) return 'hard';
	return rating <= rules.cardio.easyUpToRating ? 'easy' : 'moderate';
}

const durationSec = (session: CardioInput) =>
	session.endedAt
		? Math.max(0, Math.round((Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 1000))
		: 0;

function cardioParts(session: CardioInput, rules: TrainingRules): CardioPart[] {
	const { doc } = session;
	if (doc.activity !== STRENGTH) {
		const rating = doc.workoutEffort ?? null;
		return [
			{
				activityId: doc.activity,
				seconds: durationSec(session),
				meters: doc.distanceM ?? null,
				intensity: rating === null ? null : intensityOfRating(rating, rules)
			}
		];
	}
	return doc.items
		.filter((item) => item.mode === 'cardio')
		.flatMap((item) =>
			item.sets
				.filter((set) => set.status === 'done')
				.map((set) => ({
					activityId: item.exerciseId,
					seconds: set.actual?.seconds ?? 0,
					meters: set.actual?.meters ?? null,
					intensity: set.target?.intensity ?? null
				}))
		);
}

const isStroll = (part: CardioPart, rules: TrainingRules) =>
	part.meters !== null &&
	part.seconds > 0 &&
	rules.cardio.strollActivities.includes(part.activityId) &&
	(part.meters / part.seconds) * 3.6 < rules.cardio.strollBelowKmh;

/** null for a workout without cardio, and for one that still runs. */
export function cardioMinutes(session: CardioInput, data: CardioData): CardioMinutes | null {
	const { rules } = data;
	if (!session.endedAt) return null;
	const parts = cardioParts(session, rules);
	if (parts.length === 0) return null;
	const seconds: Record<Intensity, number> = { easy: 0, moderate: 0, hard: 0 };
	for (const part of parts) {
		if (isStroll(part, rules)) continue;
		const met = data.activityById.get(part.activityId)?.met ?? 0;
		const byType: Intensity = met >= rules.cardio.hardFromMet ? 'hard' : 'moderate';
		seconds[part.intensity ?? byType] += part.seconds;
	}
	return {
		easyMin: Math.round(seconds.easy / 60),
		moderateMin: Math.round(seconds.moderate / 60),
		hardMin: Math.round(seconds.hard / 60),
		source: parts.some((part) => part.intensity !== null) ? 'rating' : 'type'
	};
}

/**
 * Calories above resting: (MET − 1) × kg × hours, cardio by its activity and effort,
 * everything else of a strength workout as lifting. `null` without a body weight.
 */
export function sessionEnergy(
	session: CardioInput,
	data: CardioData
): { netKcal: number; met: number } | null {
	const kg = session.doc.bodyWeightKg ?? null;
	const total = durationSec(session);
	if (kg === null || total <= 0) return null;
	const { rules } = data;
	const metOf = (part: CardioPart) => {
		const activity = data.activityById.get(part.activityId) ?? data.activityById.get('other');
		if (!activity) return rules.strengthMet;
		return part.intensity ? activity.metByEffort[part.intensity] : activity.met;
	};
	let left = total;
	let metSeconds = 0;
	for (const part of cardioParts(session, rules)) {
		const seconds = Math.min(left, part.seconds);
		metSeconds += seconds * metOf(part);
		left -= seconds;
	}
	metSeconds += left * rules.strengthMet;
	const met = Math.round((metSeconds / total) * 100) / 100;
	return { netKcal: Math.round(((metSeconds - total) / 3600) * kg), met };
}
