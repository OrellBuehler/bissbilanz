/** When the app asks how many repetitions were left. */
export const EFFORT_PROMPTS = ['last', 'every', 'never'] as const;
export type EffortPrompt = (typeof EFFORT_PROMPTS)[number];
export const DEFAULT_EFFORT_PROMPT: EffortPrompt = 'last';

/** How effort is shown: repetitions left, or the same value as RPE. */
export const EFFORT_SCALES = ['left', 'rpe'] as const;
export type EffortScale = (typeof EFFORT_SCALES)[number];
export const DEFAULT_EFFORT_SCALE: EffortScale = 'left';

/** Muscle groups that stay out of the way until they are switched on. */
export const DEFAULT_HIDDEN_MUSCLES = [
	'rotator-cuff',
	'forearms',
	'hip-flexors',
	'tibialis',
	'neck',
	'pelvic-floor'
];

/** Optional hints; a listed one is on. */
export const TRAINING_NOTES = ['low_food', 'readiness', 'range_tests'] as const;
export const DEFAULT_TRAINING_NOTES = ['low_food'];

export const MAX_HEART_RATE_SOURCES = ['entered', 'estimated'] as const;
export type MaxHeartRateSource = (typeof MAX_HEART_RATE_SOURCES)[number];
