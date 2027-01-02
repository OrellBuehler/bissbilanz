import * as m from '$lib/paraglide/messages';
import { formatNumber } from '$lib/utils/number';
import { doneSets } from './session';
import type { ItemMode, SetActual, TrainingItem, TrainingSession } from './types';

/** How the training screens write weights, sets, times and distances. */
export function clockText(seconds: number): string {
	const total = Math.max(0, Math.round(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const rest = String(total % 60).padStart(2, '0');
	return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

export const durationText = (minutes: number): string =>
	minutes < 90
		? m.training_minutes({ value: minutes })
		: m.training_hours_minutes({ hours: Math.floor(minutes / 60), minutes: minutes % 60 });

export const distanceText = (meters: number): string =>
	`${formatNumber(Math.round(meters / 10) / 100)} km`;

const signed = (kg: number) => `${kg > 0 ? '+' : '−'}${formatNumber(Math.abs(kg))} kg`;

/** Weight as a value: "80 kg", or "+10 kg" and "−15 kg" on a bodyweight exercise. */
export const weightText = (kg: number, extra: boolean): string =>
	extra ? signed(kg) : `${formatNumber(kg)} kg`;

function effortless(mode: ItemMode, actual: SetActual): string {
	if (mode === 'cardio') {
		const minutes = Math.round((actual.seconds ?? 0) / 60);
		return [
			m.training_minutes({ value: minutes }),
			actual.meters ? distanceText(actual.meters) : null
		]
			.filter(Boolean)
			.join(' · ');
	}
	if (mode === 'seconds')
		return actual.secondsRight != null && actual.secondsRight !== actual.seconds
			? `${clockText(actual.seconds ?? 0)} / ${clockText(actual.secondsRight)}`
			: clockText(actual.seconds ?? 0);
	return String(actual.reps ?? 0);
}

/** One set: "80 kg × 8", "+10 kg × 6", "0:30", "20 min · 4.2 km". */
export function setText(mode: ItemMode, actual: SetActual, extra = false): string {
	const values = effortless(mode, actual);
	if (actual.kg == null || (extra && actual.kg === 0))
		return mode === 'reps' ? m.training_reps({ count: values }) : values;
	return `${weightText(actual.kg, extra)} × ${values}`;
}

/** Sets in one line, the weight once for neighbours that share it: "80 kg × 8, 8, 7". */
export function setsText(mode: ItemMode, sets: SetActual[], extra = false): string {
	const groups: { kg: number | null; values: string[] }[] = [];
	for (const actual of sets) {
		const kg = extra && actual.kg === 0 ? null : (actual.kg ?? null);
		const last = groups.at(-1);
		const values = effortless(mode, actual);
		if (last && last.kg === kg) last.values.push(values);
		else groups.push({ kg, values: [values] });
	}
	return groups
		.map(({ kg, values }) => {
			const text = values.join(', ');
			if (kg !== null) return `${weightText(kg, extra)} × ${text}`;
			return mode === 'reps' ? m.training_reps({ count: text }) : text;
		})
		.join(' · ');
}

export const setCount = (count: number): string =>
	count === 1 ? m.training_sets_one({ count }) : m.training_sets_other({ count });

export const exerciseCount = (count: number): string =>
	count === 1 ? m.training_exercises_one({ count }) : m.training_exercises_other({ count });

/** The name of a workout: its own, its activity's, or that of its exercises. */
export function sessionTitle(
	session: TrainingSession,
	nameOf: (id: string, fallback: string) => string
): string {
	if (session.doc.name) return session.doc.name;
	if (session.doc.activity !== 'strength')
		return nameOf(session.doc.activity, session.doc.activity);
	return m.training_workout();
}

/** "Bench press, Row, Squat +2". */
export function exerciseNames(
	items: TrainingItem[],
	nameOf: (id: string, fallback: string) => string,
	max = 3
): string {
	const names = [...new Set(items.map((item) => nameOf(item.exerciseId, item.name)))];
	const more = names.length - max;
	return names.slice(0, max).join(', ') + (more > 0 ? ` +${more}` : '');
}

/** What a workout was, in one line: its exercises, or how far it went. */
export function sessionSummary(
	session: TrainingSession,
	nameOf: (id: string, fallback: string) => string
): string | undefined {
	const { doc } = session;
	if (doc.activity !== 'strength') return doc.distanceM ? distanceText(doc.distanceM) : undefined;
	return (
		exerciseNames(doc.items, nameOf) ||
		`${exerciseCount(doc.items.length)} · ${setCount(doneSets(session).length)}`
	);
}
