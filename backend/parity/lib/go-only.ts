/**
 * The workouts (`internal/training`) are in the Go server only, so there is nothing to compare
 * them with: `tests/integration-go` tests them. The TypeScript server answers as one from before
 * them, and what Go adds to answers both give is taken out here before they are compared.
 */
export const GO_ONLY_PATH = /^\/api\/training\b/;

/** An answer without the settings of the workouts, also in JSON that is a string itself. */
export const withoutWorkoutSettings = (text: string) =>
	text.replace(
		/\\*"trainingEnabled\\*": ?(?:true|false),.*?\\*"maxHeartRateSource\\*": ?(?:null|\\*"\w+\\*"),(?:\\+n *)?/g,
		''
	);

const README_LINE = / +training-sets\.csv has one row per set of every workout\.\n/;
const JSON_SECTIONS = /\s*"trainingSessions":.*?"trainingMeasurements":.*?(?=\s*"yearRecaps":)/s;

/** A file of an export without the workouts; undefined for one that holds nothing else. */
export const withoutWorkouts = (name: string, text: string) =>
	name.endsWith('csv/training-sets.csv')
		? undefined
		: text.replace(README_LINE, '').replace(JSON_SECTIONS, '');
