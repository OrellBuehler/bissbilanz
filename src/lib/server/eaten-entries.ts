import { and, isNull, ne, or } from 'drizzle-orm';
import { foodEntries, foods } from '$lib/server/schema';

/**
 * Leaves out what a supplement log wrote: a supplement counts for its nutrients, never as a food
 * or a meal. Deleting a supplement clears `supplementId` on its past entries; its backing food
 * keeps the kind. Needs `foods` left-joined.
 */
export const isEatenEntry = () =>
	and(isNull(foodEntries.supplementId), or(isNull(foods.id), ne(foods.kind, 'supplement')));
