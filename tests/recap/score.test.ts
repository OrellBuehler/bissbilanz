import { describe, expect, test } from 'vitest';
import { slidesFor } from '$lib/components/recap/slides';
import { buildRecap } from '$lib/recap/build';
import { cuesBetween, cuesFor } from '$lib/recap/score';
import type { Recap } from '$lib/recap/types';
import { fullDiary } from '../helpers/recap-diary';

const recap = buildRecap(fullDiary())!;
const slides = slidesFor(recap);

describe('the sounds of a slide', () => {
	test.each(slides.map(({ id, seconds }) => [id, seconds] as const))(
		'%s plays in order and within its time',
		(id, seconds) => {
			for (const shown of [false, true]) {
				const cues = cuesFor(id, recap, shown);
				expect(cues.length).toBeGreaterThan(2);
				expect(cues.map((cue) => cue.at)).toEqual(cues.map((cue) => cue.at).sort((a, b) => a - b));
				for (const { at, note = 60, level = 1, pan = 0 } of cues) {
					expect(at).toBeGreaterThanOrEqual(0);
					expect(at).toBeLessThan(seconds);
					expect(note).toBeGreaterThan(30);
					expect(note).toBeLessThan(110);
					expect(level).toBeGreaterThanOrEqual(0);
					expect(level).toBeLessThanOrEqual(1.3);
					expect(Math.abs(pan)).toBeLessThanOrEqual(1);
				}
			}
		}
	);

	test('stay few enough for a phone, however much was logged', () => {
		const busy: Recap = {
			...recap,
			newFoods: { ...recap.newFoods!, total: 6000, months: Array(12).fill(500) },
			supplements: { ...recap.supplements!, taken: 9000 },
			fasting: { ...recap.fasting!, fasts: Array.from({ length: 366 }, (_, day) => [day, 16]) }
		};
		for (const { id } of slides) {
			const cues = cuesFor(id, busy, true);
			for (const { at } of cues) expect(cuesBetween(cues, at, at + 1).length).toBeLessThan(60);
		}
	});

	test('a single thing to count still sounds', () => {
		const sparse: Recap = {
			...recap,
			newFoods: { ...recap.newFoods!, total: 1, months: [1, ...Array(11).fill(0)] },
			supplements: { ...recap.supplements!, taken: 1 },
			fasting: { ...recap.fasting!, fasts: [[3, 16]], longest: { day: 3, hours: 16 } },
			macros: { protein: 0, carbs: 0, fat: 0, fiber: 0 },
			days: { ...recap.days, streak: { days: 1, from: 0, to: 0 } }
		};
		for (const { id } of slides)
			for (const cue of cuesFor(id, sparse, true)) {
				expect(Number.isFinite(cue.at), id).toBe(true);
				expect(Number.isFinite(cue.note ?? 0), id).toBe(true);
				expect(Number.isFinite(cue.level ?? 1), id).toBe(true);
			}
	});

	test('a slide comes in with the wipe, except where nothing is wiped', () => {
		const opening = (id: string, shown = false) => cuesFor(id, recap, shown)[0].at;
		expect(opening('days')).toBe(0);
		expect(opening('cover')).toBeGreaterThan(0);
		expect(opening('weight')).toBe(0);
		expect(opening('weight', true)).toBeGreaterThan(0);
	});

	test('a weight that went up sounds like one that went down', () => {
		const changed = (changeKg: number): Recap => ({
			...recap,
			weight: { ...recap.weight!, changeKg, toKg: recap.weight!.fromKg + changeKg }
		});
		expect(cuesFor('weight', changed(4), true)).toEqual(cuesFor('weight', changed(-4), true));
	});

	test('frame by frame every sound is played once', () => {
		const cues = cuesFor('energy', recap);
		const played = Array.from({ length: 600 }, (_, frame) =>
			cuesBetween(cues, frame / 60, (frame + 1) / 60)
		).flat();
		expect(played).toEqual(cues);
	});
});
