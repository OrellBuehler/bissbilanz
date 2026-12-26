import * as Sentry from '@sentry/sveltekit';
import type { WorkoutState } from './workout-session';

/**
 * The running workout in localStorage, one per user of this browser. An unreadable one
 * is put aside under another key, never deleted: it may hold an hour of sets.
 */
export type WorkoutDraft = {
	state: WorkoutState;
	/** When it was last sent to the server, as an instant in milliseconds. */
	uploadedAt: number | null;
	/** The `rev` of that copy, null until it is stored. Another one there is a change made elsewhere. */
	uploadedRev: number | null;
};

const PREFIX = 'training_session_v1_';
const UNREADABLE_PREFIX = 'training_session_unreadable_';

export const draftKey = (userId: string) => `${PREFIX}${userId}`;

const isDraft = (value: unknown): value is WorkoutDraft => {
	const state = (value as WorkoutDraft | null)?.state;
	return (
		!!state &&
		typeof state.id === 'string' &&
		!Number.isNaN(Date.parse(state.startedAt)) &&
		Array.isArray(state.doc?.items)
	);
};

export function readDraft(userId: string): WorkoutDraft | null {
	const key = draftKey(userId);
	const raw = localStorage.getItem(key);
	if (raw === null) return null;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (isDraft(parsed)) return parsed;
	} catch (err) {
		Sentry.captureException(err, { level: 'warning', extra: { context: 'training.readDraft' } });
	}
	localStorage.setItem(`${UNREADABLE_PREFIX}${userId}_${Date.now()}`, raw);
	localStorage.removeItem(key);
	Sentry.captureMessage('Unreadable workout draft put aside', { level: 'warning' });
	return null;
}

export function writeDraft(userId: string, draft: WorkoutDraft): void {
	localStorage.setItem(draftKey(userId), JSON.stringify(draft));
}

export function removeDraft(userId: string): void {
	localStorage.removeItem(draftKey(userId));
}

/** Every workout kept in this browser, on sign-out, account deletion or a change of user. */
export function clearWorkoutDrafts(): void {
	if (typeof localStorage === 'undefined') return;
	const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
	for (const key of keys)
		if (key?.startsWith(PREFIX) || key?.startsWith(UNREADABLE_PREFIX)) localStorage.removeItem(key);
}
