import { describe, expect, test } from 'vitest';
import { slidesFor } from '$lib/components/recap/slides';
import { buildRecap } from '$lib/recap/build';
import { fullDiary } from '../helpers/recap-diary';

const recap = buildRecap(fullDiary())!;
const ids = (from: typeof recap) => slidesFor(from).map((slide) => slide.id);

describe('the slides of a year', () => {
	test('a full diary gets all of them, from the cover to the statement', () => {
		const all = ids(recap);
		expect(all).toHaveLength(15);
		expect(new Set(all).size).toBe(15);
		expect([all[0], all.at(-1)]).toEqual(['cover', 'statement']);
	});

	test('a section without data has no slide', () => {
		const sections = {
			foods: 'foods',
			clock: 'clock',
			newFoods: 'new',
			feast: 'feast',
			water: 'water',
			fasting: 'fasting',
			supplements: 'supplements',
			sleep: 'sleep',
			weight: 'weight'
		};
		for (const [section, id] of Object.entries(sections))
			expect(ids({ ...recap, [section]: null }), section).toEqual(
				ids(recap).filter((slide) => slide !== id)
			);
	});
});
