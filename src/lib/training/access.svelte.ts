import { useLiveQuery } from '$lib/db/live.svelte';
import { preferencesService } from '$lib/services/preferences-service.svelte';
import {
	DEFAULT_EFFORT_PROMPT,
	DEFAULT_EFFORT_SCALE,
	EFFORT_PROMPTS,
	EFFORT_SCALES,
	type EffortPrompt,
	type EffortScale
} from './preferences';

const known = <T extends string>(values: readonly T[], value: unknown, fallback: T): T =>
	values.includes(value as T) ? (value as T) : fallback;

/** Whether training is there and switched on, and how it asks for effort. */
export function useTrainingPreferences() {
	const query = useLiveQuery(() => preferencesService.preferences());
	const prefs = $derived(query.value);
	return {
		/** False until the cached preferences are read, and on a server without the module. */
		get available() {
			return prefs?.trainingEnabled !== undefined;
		},
		get enabled() {
			return prefs?.trainingEnabled === true;
		},
		/** Whether Today has the card with the workouts of the day. */
		get onToday() {
			return prefs?.trainingEnabled === true && prefs.showTrainingWidget === true;
		},
		get loading() {
			return query.loading;
		},
		get effortPrompt(): EffortPrompt {
			return known(EFFORT_PROMPTS, prefs?.effortPrompt, DEFAULT_EFFORT_PROMPT);
		},
		get effortScale(): EffortScale {
			return known(EFFORT_SCALES, prefs?.effortScale, DEFAULT_EFFORT_SCALE);
		}
	};
}
