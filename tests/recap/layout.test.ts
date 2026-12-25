import { describe, expect, test } from 'vitest';
import { shortName } from '$lib/recap/format';
import { floorShares, labelSpot, type Point } from '$lib/recap/layout';

describe('floorShares', () => {
	test('keeps the shares when every one is large enough', () => {
		expect(floorShares([1, 2, 1], 0.1)).toEqual([0.25, 0.5, 0.25]);
	});

	test('lifts a small share to the floor and takes it from the others in proportion', () => {
		const shares = floorShares([30, 60, 9, 1], 0.1);
		expect(shares[2]).toBe(0.1);
		expect(shares[3]).toBe(0.1);
		expect(shares[0]).toBeCloseTo(0.8 / 3);
		expect(shares[1]).toBeCloseTo(1.6 / 3);
		expect(shares.reduce((a, b) => a + b)).toBeCloseTo(1);
	});

	test('gives nothing to a value of zero', () => {
		expect(floorShares([3, 0], 0.1)).toEqual([1, 0]);
		expect(floorShares([0, 0], 0.1)).toEqual([0, 0]);
	});
});

describe('labelSpot', () => {
	const area = { width: 300, bottom: 180 };
	const width = 60;

	function gap(line: Point[], side: 'start' | 'end') {
		const [x, y] = labelSpot(line, { side, width }, area);
		const [left, right] = side === 'start' ? [x, x + width] : [x - width, x];
		let nearest = Infinity;
		for (let px = left; px <= right; px++) {
			const next = line.findIndex(([lx]) => lx >= px);
			if (next < 0 || (next === 0 && line[0][0] > px)) continue;
			const [x1, y1] = line[next];
			const [x0, y0] = line[Math.max(0, next - 1)];
			const at = x1 === x0 ? y1 : y0 + ((y1 - y0) * (px - x0)) / (x1 - x0);
			nearest = Math.min(nearest, at > y ? at - y : at < y - 10 ? y - 10 - at : 0);
		}
		expect(y - 10).toBeGreaterThanOrEqual(0);
		expect(y).toBeLessThanOrEqual(area.bottom);
		return nearest;
	}

	const lines: Record<string, Point[]> = {
		'a steep fall': [
			[6, 30],
			[240, 40],
			[294, 172]
		],
		'a steep rise': [
			[6, 172],
			[60, 40],
			[294, 30]
		],
		'a gentle fall': [
			[6, 90],
			[294, 120]
		],
		'a flat line': [
			[6, 100],
			[294, 100]
		],
		'a dip at the end': [
			[6, 60],
			[230, 60],
			[260, 170],
			[294, 60]
		]
	};
	for (const [name, line] of Object.entries(lines))
		test(`keeps both labels off ${name}`, () => {
			expect(gap(line, 'start')).toBeGreaterThanOrEqual(6);
			expect(gap(line, 'end')).toBeGreaterThanOrEqual(6);
		});

	test('sits above the last point when the line leaves room there', () => {
		expect(labelSpot(lines['a flat line'], { side: 'end', width }, area)).toEqual([300, 86]);
	});
});

describe('shortName', () => {
	test('leaves a short name alone', () => {
		expect(shortName('Skyr', 10)).toBe('Skyr');
	});

	test('cuts a long one at a word', () => {
		expect(shortName('Greek yoghurt, natural, 10% fat', 24)).toBe('Greek yoghurt, natural…');
	});

	test('cuts inside a word that has no break', () => {
		expect(shortName('Kohlrabischnitzelauflauf', 10)).toBe('Kohlrabis…');
	});

	test('does not split an emoji', () => {
		expect(shortName('🍌🍌🍌🍌', 3)).toBe('🍌🍌…');
	});
});
