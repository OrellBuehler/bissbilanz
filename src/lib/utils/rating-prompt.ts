export const RATING_PROMPT_MIN_KCAL = 250;

export type RatingPromptEntry = {
	id: string;
	/** The logged food or recipe; null for a quick entry. */
	itemId: string | null;
	/** Calories of the entry, not of one serving. */
	kcal: number;
};

export type RatingPromptInput = {
	today: string;
	/** The day a question was last answered or put away on this device. */
	answeredOn: string | null;
	/** Items asked about before: each is asked about once. */
	asked: string[];
	/** Whether the user has rated anything yet; someone who never rates is not asked. */
	hasRatings: boolean;
	/** Foods and recipes without a rating; supplements are left out. */
	unrated: string[];
	yesterday: RatingPromptEntry[];
};

/**
 * The entry Today asks "How was it?" about, or null: yesterday's biggest unrated
 * food or recipe, at most one a day (rule in CLAUDE.md, "Ratings"). Pinned by
 * tests/fixtures/shared/rating-prompt.json.
 */
export function ratingPrompt(input: RatingPromptInput): string | null {
	if (!input.hasRatings || input.answeredOn === input.today) return null;
	let best: RatingPromptEntry | null = null;
	for (const entry of input.yesterday) {
		if (entry.itemId === null || entry.kcal < RATING_PROMPT_MIN_KCAL) continue;
		if (!input.unrated.includes(entry.itemId) || input.asked.includes(entry.itemId)) continue;
		if (
			best === null ||
			entry.kcal > best.kcal ||
			(entry.kcal === best.kcal && entry.id < best.id)
		) {
			best = entry;
		}
	}
	return best?.id ?? null;
}
