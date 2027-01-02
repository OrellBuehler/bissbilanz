const ALL_SECTION_KEYS = [
	'fasting',
	'water',
	'activity',
	'notes',
	'day-properties',
	'chart',
	'streaks',
	'favorites',
	'recipe-suggestions',
	'supplements',
	'weight',
	'meal-breakdown',
	'top-foods',
	'sleep',
	'summary',
	'daylog'
];

// Sections that sit at the top of the day on mobile; when a stored order
// predates them they go first, every other new key slots in before the day log.
const LEADING_SECTION_KEYS = ['fasting', 'day-properties'];

// Water, activity and notes used to render together as the 'day-properties'
// card. That key stays in the order as a placeholder for clients that predate
// the split; the separate cards slot in right before it when missing.
const DAY_DETAIL_SECTION_KEYS = ['water', 'activity', 'notes'];

// The workout card: kept where the user put it, but only added for those who use
// workouts (`withTrainingSection`), so that nobody else's order has it.
const TRAINING_SECTION_KEY = 'training';

export const normalizeSectionOrder = (order: string[]): string[] => {
	const known = [...ALL_SECTION_KEYS, TRAINING_SECTION_KEY];
	const result = order.filter((k, i) => known.includes(k) && order.indexOf(k) === i);
	let leadingInsertAt = 0;
	for (const key of ALL_SECTION_KEYS) {
		if (!result.includes(key)) {
			if (DAY_DETAIL_SECTION_KEYS.includes(key)) {
				const anchor = result.indexOf('day-properties');
				if (anchor >= 0) {
					result.splice(anchor, 0, key);
					continue;
				}
			}
			if (LEADING_SECTION_KEYS.includes(key) || DAY_DETAIL_SECTION_KEYS.includes(key)) {
				result.splice(leadingInsertAt++, 0, key);
				continue;
			}
			const daylogIndex = result.indexOf('daylog');
			if (daylogIndex >= 0) {
				result.splice(daylogIndex, 0, key);
			} else {
				result.push(key);
			}
		}
	}
	return result;
};

// The orders an account starts with: the column default of
// user_preferences.widget_order and DEFAULT_PREFERENCES.widgetOrder on the
// server. Kept here so Today can tell an untouched layout from a chosen one.
const COLUMN_DEFAULT_ORDER = ['chart', 'favorites', 'supplements', 'weight', 'daylog'];
const PREFERENCES_DEFAULT_ORDER = [
	'fasting',
	'water',
	'activity',
	'notes',
	'day-properties',
	'chart',
	'favorites',
	'recipe-suggestions',
	'supplements',
	'weight',
	'meal-breakdown',
	'top-foods',
	'sleep',
	'summary',
	'daylog'
];
export const DEFAULT_SECTION_ORDERS: readonly string[][] = [
	COLUMN_DEFAULT_ORDER,
	PREFERENCES_DEFAULT_ORDER
];

/**
 * Today's section order in the Ledger layout: the meals follow the headline,
 * as in the mobile apps, unless the user arranged the sections themselves.
 */
export const todaySectionOrder = (order: string[]): string[] => {
	const normalized = normalizeSectionOrder(order);
	const untouched = DEFAULT_SECTION_ORDERS.some(
		(defaults) => normalizeSectionOrder(defaults).join() === normalized.join()
	);
	if (!untouched) return normalized;
	return ['daylog', ...normalized.filter((key) => key !== 'daylog')];
};

/** The order with the workout card, which follows the activity until the user moves it. */
export const withTrainingSection = (order: string[]): string[] => {
	if (order.includes(TRAINING_SECTION_KEY)) return order;
	return order.toSpliced(order.indexOf('activity') + 1 || order.length, 0, TRAINING_SECTION_KEY);
};
