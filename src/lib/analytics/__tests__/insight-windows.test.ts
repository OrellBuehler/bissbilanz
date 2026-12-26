import { describe, expect, it } from 'vitest';
import {
	INSIGHT_KINDS,
	INSIGHT_WINDOWS,
	insightWindowDays,
	insightsLoadDays,
	isRoughEstimate
} from '../insight-windows';
import { INSIGHT_CARD_IDS } from '$lib/insights/card-ids';

describe('insightWindowDays', () => {
	it('lets plain summaries follow the range', () => {
		for (const range of [7, 30, 90]) {
			expect(insightWindowDays('dii-score', range)).toBe(range);
			expect(insightWindowDays('nutrient-adequacy', range)).toBe(range);
		}
	});

	it('widens insights that need more days than a short range holds', () => {
		expect(insightWindowDays('sodium-weight', 7)).toBe(14);
		expect(insightWindowDays('caffeine-sleep', 7)).toBe(14);
		expect(insightWindowDays('weekday-weekend', 7)).toBe(28);
		expect(insightWindowDays('food-diversity', 30)).toBe(49);
		expect(insightWindowDays('sodium-weight', 30)).toBe(30);
		expect(insightWindowDays('food-diversity', 90)).toBe(90);
	});

	it('keeps the TDEE model on its own 28 days and the plateau test on 14, whatever the range', () => {
		for (const range of [7, 30, 90]) {
			expect(insightWindowDays('adaptive-tdee', range)).toBe(28);
			expect(insightWindowDays('plateau-detection', range)).toBe(14);
			expect(insightWindowDays('weight-forecast', range)).toBe(28);
		}
	});

	it('covers every web insight card', () => {
		for (const id of INSIGHT_CARD_IDS) expect(INSIGHT_KINDS).toContain(id);
	});
});

describe('insightsLoadDays', () => {
	it('loads the widest window an insight needs', () => {
		expect(insightsLoadDays(7)).toBe(49);
		expect(insightsLoadDays(30)).toBe(49);
		expect(insightsLoadDays(90)).toBe(90);
	});
});

describe('isRoughEstimate', () => {
	it('shows a summary from three days as a rough estimate', () => {
		expect(isRoughEstimate('tef', 'insufficient', 2)).toBe(false);
		expect(isRoughEstimate('tef', 'insufficient', 3)).toBe(true);
		expect(isRoughEstimate('tef', 'low', 7)).toBe(false);
	});

	it('gives the omega card the nutrient-adequacy tier over the range', () => {
		expect(INSIGHT_WINDOWS['omega-ratio'].roughFloor).toBe(
			INSIGHT_WINDOWS['nutrient-adequacy'].roughFloor
		);
		expect(isRoughEstimate('omega-ratio', 'insufficient', 2)).toBe(false);
		expect(isRoughEstimate('omega-ratio', 'insufficient', 3)).toBe(true);
		expect(insightWindowDays('omega-ratio', 30)).toBe(30);
	});

	it('counts weeks for food diversity and the smaller side for weekday/weekend', () => {
		expect(isRoughEstimate('food-diversity', 'insufficient', 2)).toBe(true);
		expect(isRoughEstimate('weekday-weekend', 'insufficient', 1)).toBe(false);
		expect(isRoughEstimate('weekday-weekend', 'insufficient', 2)).toBe(true);
	});

	it('never relaxes the correlations', () => {
		for (const kind of INSIGHT_KINDS) {
			if (INSIGHT_WINDOWS[kind].roughFloor !== null) continue;
			expect(isRoughEstimate(kind, 'insufficient', 6)).toBe(false);
		}
		expect(INSIGHT_WINDOWS['food-sleep'].roughFloor).toBeNull();
		expect(INSIGHT_WINDOWS['caloric-lag'].roughFloor).toBeNull();
	});
});
