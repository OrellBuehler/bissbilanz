import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';

type RatingPromptState = { answeredOn: string | null; asked: string[] };

const STORAGE = 'bissbilanz_rating_prompt_v1';
const MAX_ASKED = 500;

function load(): RatingPromptState {
	const empty = { answeredOn: null, asked: [] };
	if (!browser) return empty;
	try {
		const parsed = JSON.parse(localStorage.getItem(STORAGE) ?? 'null');
		if (!parsed || typeof parsed !== 'object') return empty;
		return {
			answeredOn: typeof parsed.answeredOn === 'string' ? parsed.answeredOn : null,
			asked: Array.isArray(parsed.asked)
				? parsed.asked.filter((id: unknown): id is string => typeof id === 'string')
				: []
		};
	} catch (err) {
		Sentry.captureException(err, { level: 'warning', extra: { context: 'rating-prompt.load' } });
		return empty;
	}
}

export const ratingPromptState = $state<RatingPromptState>(load());

/** The question about this food or recipe was answered or put away: no other one today. */
export function settleRatingPrompt(itemId: string, today: string): void {
	ratingPromptState.answeredOn = today;
	ratingPromptState.asked = [
		...ratingPromptState.asked.filter((id) => id !== itemId),
		itemId
	].slice(-MAX_ASKED);
	if (!browser) return;
	try {
		localStorage.setItem(STORAGE, JSON.stringify(ratingPromptState));
	} catch (err) {
		Sentry.captureException(err, { level: 'warning', extra: { context: 'rating-prompt.save' } });
	}
}
