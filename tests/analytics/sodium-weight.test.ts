import { describe, test, expect } from 'vitest';
import { computeSodiumWeightCorrelation, SODIUM_CDRR_MG } from '$lib/analytics/sodium-weight';
import { MIN_NUTRIENT_COVERAGE } from '$lib/analytics/constants.generated';
import { sodiumCeilingMg } from '$lib/analytics/nutrient-reference-sets';

function makeConsecutiveDays(count: number, startDate: string): string[] {
	const dates: string[] = [];
	const base = new Date(startDate + 'T00:00:00Z');
	for (let i = 0; i < count; i++) {
		const d = new Date(base);
		d.setUTCDate(d.getUTCDate() + i);
		dates.push(d.toISOString().slice(0, 10));
	}
	return dates;
}

describe('computeSodiumWeightCorrelation', () => {
	test('detects positive correlation with high sodium followed by weight spike', () => {
		const dates = makeConsecutiveDays(15, '2026-03-01');

		// Alternate high/low sodium days
		const dailyNutrients = dates.map((date, i) => ({
			date,
			sodium: i % 2 === 0 ? 4000 : 1000
		}));

		// Weight increases after high sodium days (d+1 after even index)
		const weights = dates.map((date, i) => ({
			date,
			weightKg: 80 + (i % 2 === 1 ? 0.5 : 0)
		}));

		const result = computeSodiumWeightCorrelation(dailyNutrients, weights);

		expect(result.sampleSize).toBeGreaterThan(0);
		expect(result.correlation.r).toBeGreaterThan(0);
		expect(result.highSodiumDays).toBeGreaterThan(0);
		expect(result.avgWeightDeltaAfterHighSodium).not.toBeNull();
		expect(result.avgWeightDeltaAfterHighSodium!).toBeGreaterThan(0);
	});

	test('reports correct avgSodium', () => {
		const dates = makeConsecutiveDays(10, '2026-03-01');
		const dailyNutrients = dates.map((date) => ({ date, sodium: 2000 }));
		const weights = dates.map((date) => ({ date, weightKg: 75 }));

		const result = computeSodiumWeightCorrelation(dailyNutrients, weights);

		expect(result.avgSodium).toBeCloseTo(2000);
	});

	test('returns insufficient confidence with too little data', () => {
		const dates = makeConsecutiveDays(4, '2026-03-01');
		const dailyNutrients = dates.map((date) => ({ date, sodium: 2000 }));
		const weights = dates.map((date) => ({ date, weightKg: 75 }));

		const result = computeSodiumWeightCorrelation(dailyNutrients, weights);

		expect(result.confidence).toBe('insufficient');
		expect(result.correlation.pValue).toBeNull();
	});

	test('handles empty input gracefully', () => {
		const result = computeSodiumWeightCorrelation([], []);

		expect(result.sampleSize).toBe(0);
		expect(result.confidence).toBe('insufficient');
		expect(result.avgSodium).toBe(0);
		expect(result.avgWeightDeltaAfterHighSodium).toBeNull();
	});

	test('counts high sodium days correctly', () => {
		const dates = makeConsecutiveDays(10, '2026-03-01');
		const dailyNutrients = dates.map((date, i) => ({
			date,
			sodium: i < 4 ? 3000 : 1500
		}));
		const weights = dates.map((date) => ({ date, weightKg: 78 }));

		const result = computeSodiumWeightCorrelation(dailyNutrients, weights);

		expect(result.highSodiumDays).toBe(4);
		expect(result.ceilingMg).toBe(SODIUM_CDRR_MG);
	});

	test('counts high sodium days against the given ceiling', () => {
		const dates = makeConsecutiveDays(10, '2026-03-01');
		const dailyNutrients = dates.map((date, i) => ({
			date,
			sodium: i < 4 ? 3000 : i < 7 ? 2100 : 1500
		}));
		const weights = dates.map((date) => ({ date, weightKg: 78 }));

		const swiss = computeSodiumWeightCorrelation(
			dailyNutrients,
			weights,
			MIN_NUTRIENT_COVERAGE,
			2000
		);
		expect(swiss).toMatchObject({ highSodiumDays: 7, ceilingMg: 2000 });

		const few = computeSodiumWeightCorrelation(
			dailyNutrients.slice(0, 3),
			weights,
			MIN_NUTRIENT_COVERAGE,
			2000
		);
		expect(few).toMatchObject({ confidence: 'insufficient', highSodiumDays: 3, ceilingMg: 2000 });
	});
});

describe('sodiumCeilingMg', () => {
	test('is the sodium ceiling of the active reference set', () => {
		expect(sodiumCeilingMg('us')).toBe(2300);
		expect(sodiumCeilingMg('ch')).toBe(2000);
		expect(sodiumCeilingMg('custom', { sodium: 1500 })).toBe(1500);
		expect(sodiumCeilingMg('custom', { sodium: 0 })).toBe(2300);
		expect(sodiumCeilingMg(null)).toBe(2300);
	});
});
