import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';

/**
 * The tab of the phone tab bar that Training takes, a choice of this device. "more"
 * leaves the bar as it is and Training under More.
 */
export const TRAINING_TAB_CHOICES = ['foods', 'insights', 'more'] as const;
export type TrainingTab = (typeof TRAINING_TAB_CHOICES)[number];

const STORAGE_KEY = 'training_tab_v1';

function load(): TrainingTab | null {
	if (!browser) return null;
	try {
		const stored = localStorage.getItem(STORAGE_KEY) as TrainingTab | null;
		return stored && TRAINING_TAB_CHOICES.includes(stored) ? stored : null;
	} catch (err) {
		Sentry.captureException(err, { level: 'warning', extra: { context: 'training-tab.load' } });
		return null;
	}
}

let choice = $state<TrainingTab | null>(load());

export const getTrainingTab = (): TrainingTab => choice ?? 'more';

export function setTrainingTab(next: TrainingTab): void {
	choice = next;
	if (!browser) return;
	try {
		localStorage.setItem(STORAGE_KEY, next);
	} catch (err) {
		Sentry.captureException(err, { level: 'warning', extra: { context: 'training-tab.set' } });
	}
}
