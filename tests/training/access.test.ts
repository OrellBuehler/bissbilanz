import { expect, test, vi } from 'vitest';

let query: { value: unknown; loading: boolean };
vi.mock('$lib/db/live.svelte', () => ({ useLiveQuery: () => query }));

const { useTrainingPreferences } = await import('$lib/training/access.svelte');

const read = (value: unknown, loading = false) => {
	query = { value, loading };
	const { available, enabled, effortPrompt, effortScale } = useTrainingPreferences();
	return { available, enabled, effortPrompt, effortScale };
};

test('training is not offered before the preferences are read or by an older server', () => {
	const off = { available: false, enabled: false, effortPrompt: 'last', effortScale: 'left' };
	expect(read(undefined, true)).toEqual(off);
	expect(read({ locale: 'en' })).toEqual(off);
	expect(useTrainingPreferences().loading).toBe(false);
});

test('follows the switch and the way effort is asked', () => {
	expect(read({ trainingEnabled: false })).toMatchObject({ available: true, enabled: false });
	expect(read({ trainingEnabled: true, effortPrompt: 'never', effortScale: 'rpe' })).toEqual({
		available: true,
		enabled: true,
		effortPrompt: 'never',
		effortScale: 'rpe'
	});
});

test('the card on Today needs its own switch and the one of the module', () => {
	const onToday = (value: unknown) => {
		read(value);
		return useTrainingPreferences().onToday;
	};
	expect(onToday({ trainingEnabled: true })).toBe(false);
	expect(onToday({ trainingEnabled: true, showTrainingWidget: false })).toBe(false);
	expect(onToday({ trainingEnabled: false, showTrainingWidget: true })).toBe(false);
	expect(onToday({ trainingEnabled: true, showTrainingWidget: true })).toBe(true);
});

test('a value of a newer server reads as the default', () => {
	expect(
		read({ trainingEnabled: true, effortPrompt: 'sometimes', effortScale: 'smileys' })
	).toMatchObject({ effortPrompt: 'last', effortScale: 'left' });
});
