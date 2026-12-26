import { describe, test, expect } from 'vitest';
import { computeCaffeineSleepCutoff } from '$lib/analytics/caffeine-sleep';

// localHourTs encodes the hour in the runtime-local timezone (via setHours), so
// reading it back through the function with the same runtime tz round-trips
// regardless of where the test runs.
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

function makeSleepData(date: string, quality: number, duration: number) {
	return { date, sleepQuality: quality, sleepDurationMinutes: duration };
}

function localHourTs(date: string, localHour: number): string {
	const d = new Date(`${date}T00:00:00`);
	d.setHours(localHour);
	return d.toISOString();
}

describe('computeCaffeineSleepCutoff', () => {
	test('late caffeine with a clear, repeated sleep penalty yields a personal cutoff', () => {
		// 8 early days (last dose 08:00–11:00) followed by good sleep, 8 late days
		// (18:00–21:00) followed by poor sleep. The split has ≥5 nights a side and
		// survives the Bonferroni correction over the candidates tested.
		const caffeineEntries: { date: string; eatenAt: string; caffeine: number }[] = [];
		const sleepData: ReturnType<typeof makeSleepData>[] = [];
		for (let i = 0; i < 16; i++) {
			const day = `2024-01-${String(i + 1).padStart(2, '0')}`;
			const next = `2024-01-${String(i + 2).padStart(2, '0')}`;
			const late = i % 2 === 1;
			caffeineEntries.push({
				date: day,
				eatenAt: localHourTs(day, late ? 18 + (i % 4) : 8 + (i % 4)),
				caffeine: 100
			});
			sleepData.push(
				makeSleepData(next, late ? 3 + (i % 3) * 0.3 : 8 - (i % 3) * 0.3, late ? 300 : 480)
			);
		}
		const result = computeCaffeineSleepCutoff(caffeineEntries, sleepData, TZ);
		expect(result.estimatedCutoffHour).not.toBeNull();
		expect(result.estimatedCutoffHour!).toBeGreaterThanOrEqual(12);
		expect(result.estimatedCutoffHour!).toBeLessThanOrEqual(18);
		expect(result.comparisons).toBeGreaterThan(0);
		expect(result.pValue!).toBeLessThan(0.05);
		// The dose-based time is there beside it.
		expect(result.usualCutoffMinutes).toBe(19 * 60);
	});

	test('three nights a side is not enough to override the dose-based time', () => {
		const caffeineEntries = [
			{ date: '2024-01-01', eatenAt: localHourTs('2024-01-01', 19), caffeine: 100 },
			{ date: '2024-01-02', eatenAt: localHourTs('2024-01-02', 20), caffeine: 100 },
			{ date: '2024-01-03', eatenAt: localHourTs('2024-01-03', 21), caffeine: 100 },
			{ date: '2024-01-07', eatenAt: localHourTs('2024-01-07', 8), caffeine: 100 },
			{ date: '2024-01-08', eatenAt: localHourTs('2024-01-08', 9), caffeine: 100 },
			{ date: '2024-01-09', eatenAt: localHourTs('2024-01-09', 10), caffeine: 100 }
		];
		const sleepData = [
			makeSleepData('2024-01-02', 3, 300),
			makeSleepData('2024-01-03', 2, 280),
			makeSleepData('2024-01-04', 3, 290),
			makeSleepData('2024-01-08', 8, 480),
			makeSleepData('2024-01-09', 9, 500),
			makeSleepData('2024-01-10', 8, 490)
		];
		const result = computeCaffeineSleepCutoff(caffeineEntries, sleepData, TZ);
		expect(result.estimatedCutoffHour).toBeNull();
		expect(result.comparisons).toBe(0);
		expect(result.usualDoseMg).toBe(100);
		expect(result.usualCutoffMinutes).toBe(19 * 60);
	});

	test('early caffeine with no sleep impact gives null cutoff', () => {
		const caffeineEntries = [
			{ date: '2024-01-01', eatenAt: '2024-01-01T08:00:00+00:00', caffeine: 100 },
			{ date: '2024-01-02', eatenAt: '2024-01-02T09:00:00+00:00', caffeine: 100 },
			{ date: '2024-01-03', eatenAt: '2024-01-03T10:00:00+00:00', caffeine: 100 }
		];
		const sleepData = [
			makeSleepData('2024-01-02', 8, 480),
			makeSleepData('2024-01-03', 8, 480),
			makeSleepData('2024-01-04', 8, 480)
		];
		const result = computeCaffeineSleepCutoff(caffeineEntries, sleepData, TZ);
		expect(result.estimatedCutoffHour).toBeNull();
	});

	test('no caffeine data returns null cutoff and empty hourly impact', () => {
		const sleepData = [makeSleepData('2024-01-02', 8, 480), makeSleepData('2024-01-03', 7, 450)];
		const result = computeCaffeineSleepCutoff([], sleepData, TZ);
		expect(result.estimatedCutoffHour).toBeNull();
		expect(result.hourlyImpact).toHaveLength(0);
		expect(result.sampleSize).toBe(0);
	});

	test('hourlyImpact groups by last caffeine hour', () => {
		const hour = 14;
		// caffeine on day D → sleep on day D+1
		const caffeineEntries = [
			{ date: '2024-01-01', eatenAt: localHourTs('2024-01-01', hour), caffeine: 100 },
			{ date: '2024-01-02', eatenAt: localHourTs('2024-01-02', hour), caffeine: 100 }
		];
		const sleepData = [makeSleepData('2024-01-02', 7, 420), makeSleepData('2024-01-03', 7, 420)];
		const result = computeCaffeineSleepCutoff(caffeineEntries, sleepData, TZ);
		expect(result.hourlyImpact).toHaveLength(1);
		expect(result.hourlyImpact[0].hour).toBe(hour);
		expect(result.hourlyImpact[0].count).toBe(2);
	});

	test('skips caffeine entries without eatenAt', () => {
		const caffeineEntries = [
			{ date: '2024-01-01', eatenAt: null, caffeine: 100 },
			{ date: '2024-01-02', eatenAt: localHourTs('2024-01-02', 8), caffeine: 100 }
		];
		const sleepData = [makeSleepData('2024-01-03', 8, 480)];
		const result = computeCaffeineSleepCutoff(caffeineEntries, sleepData, TZ);
		expect(result.hourlyImpact).toHaveLength(1);
	});

	test('counts back from an assumed 23:00 when no night has a bedtime', () => {
		const result = computeCaffeineSleepCutoff([], [makeSleepData('2024-01-02', 8, 480)], 'UTC');
		expect(result.bedtimeAssumed).toBe(true);
		expect(result.bedtimeMinutes).toBe(23 * 60);
		expect(result.doseCutoffs).toEqual([
			{ maxMg: 100, cutoffMinutes: 19 * 60 },
			{ maxMg: 200, cutoffMinutes: 14 * 60 },
			{ maxMg: null, cutoffMinutes: 11 * 60 }
		]);
		expect(result.usualDoseMg).toBeNull();
		expect(result.usualCutoffMinutes).toBeNull();
	});

	test('takes the median bedtime across midnight, in local time', () => {
		const nights = [
			{ ...makeSleepData('2024-01-02', 8, 480), bedtime: '2024-01-01T22:30:00Z' },
			{ ...makeSleepData('2024-01-03', 8, 480), bedtime: '2024-01-02T23:30:00Z' },
			{ ...makeSleepData('2024-01-04', 8, 480), bedtime: null }
		];
		const zurich = computeCaffeineSleepCutoff([], nights, 'Europe/Zurich');
		expect(zurich.bedtimeAssumed).toBe(false);
		expect(zurich.bedtimeMinutes).toBe(0);
		expect(zurich.doseCutoffs.map((dose) => dose.cutoffMinutes)).toEqual([
			20 * 60,
			15 * 60,
			12 * 60
		]);
		expect(computeCaffeineSleepCutoff([], nights, 'UTC').bedtimeMinutes).toBe(23 * 60);
	});

	test('reads the last 14 nights that have a bedtime', () => {
		const nights = Array.from({ length: 20 }, (_, i) => ({
			date: `2024-01-${String(i + 1).padStart(2, '0')}`,
			sleepQuality: null,
			sleepDurationMinutes: null,
			bedtime: i === 19 ? null : `2024-01-01T${i < 12 ? '20' : '22'}:00:00Z`
		}));
		// Nights 6 to 19: seven at 20:00, seven at 22:00.
		expect(computeCaffeineSleepCutoff([], nights, 'UTC').bedtimeMinutes).toBe(21 * 60);
	});

	test('wraps the cutoffs of a late bedtime at midnight', () => {
		const night = [{ ...makeSleepData('2024-01-02', 8, 480), bedtime: '2024-01-02T03:00:00Z' }];
		expect(
			computeCaffeineSleepCutoff([], night, 'UTC').doseCutoffs.map((dose) => dose.cutoffMinutes)
		).toEqual([23 * 60, 18 * 60, 15 * 60]);
	});

	test('the usual dose is the median of the last entry of each day', () => {
		const doses = (mgs: number[]) =>
			mgs.flatMap((mg, i) => {
				const date = `2024-01-0${i + 1}`;
				return [
					{ date, eatenAt: `${date}T15:00:00Z`, caffeine: mg },
					{ date, eatenAt: `${date}T08:00:00Z`, caffeine: 400 }
				];
			});
		const usual = (mgs: number[]) => {
			const { usualDoseMg, usualCutoffMinutes } = computeCaffeineSleepCutoff(doses(mgs), [], 'UTC');
			return [usualDoseMg, usualCutoffMinutes! / 60];
		};
		expect(usual([60, 100, 180])).toEqual([100, 19]);
		expect(usual([60, 100.6, 180])).toEqual([101, 14]);
		expect(usual([200])).toEqual([200, 14]);
		expect(usual([180, 240])).toEqual([210, 11]);
	});

	test('two entries at the same minute give the larger dose in any order', () => {
		const at = '2024-01-01T09:00:00Z';
		const pair = [
			{ date: '2024-01-01', eatenAt: at, caffeine: 20 },
			{ date: '2024-01-01', eatenAt: at, caffeine: 120 }
		];
		expect(computeCaffeineSleepCutoff(pair, [], 'UTC').usualDoseMg).toBe(120);
		expect(computeCaffeineSleepCutoff(pair.reverse(), [], 'UTC').usualDoseMg).toBe(120);
	});

	test('confidence reflects sample size', () => {
		const result = computeCaffeineSleepCutoff([], [], TZ);
		expect(result.confidence).toBe('insufficient');
	});
});
