import * as m from '$lib/paraglide/messages';

export const MAX_RATING = 5;
export const MAX_RATING_NOTE = 500;

export type RatingPatch = { rating?: number | null; ratingNote?: string | null };

export const starsLabel = (count: number): string =>
	count === 1 ? m.ledger_rating_star() : m.ledger_rating_stars({ count });

export type RatingGroup<T> = { rating: number; items: T[] };

/** Rated items by stars, best first, each group in the order given. */
export const groupByRating = <T extends { rating?: number | null }>(
	items: T[]
): RatingGroup<T>[] => {
	const groups: RatingGroup<T>[] = [];
	for (let rating = MAX_RATING; rating >= 1; rating--) {
		const rated = items.filter((item) => item.rating === rating);
		if (rated.length > 0) groups.push({ rating, items: rated });
	}
	return groups;
};
