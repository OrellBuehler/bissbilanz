export type Point = readonly [x: number, y: number];

export function floorShares(values: number[], floor: number): number[] {
	const total = values.reduce((a, b) => a + b, 0);
	if (total <= 0) return values.map(() => 0);
	const small = values.map((value) => value > 0 && value / total < floor);
	const taken = small.filter(Boolean).length * floor;
	const rest = values.reduce((a, value, i) => (small[i] ? a : a + value), 0);
	return values.map((value, i) => (small[i] ? floor : (value / rest) * (1 - taken)));
}

type Label = { side: 'start' | 'end'; width: number };
type Area = { width: number; bottom: number };

const CAP = 10;
const CLEAR = 6;
const DOT = 14;

function heights(line: Point[], left: number, right: number): [number, number] | null {
	let low = Infinity;
	let high = -Infinity;
	for (let i = 0; i < line.length; i++) {
		const [x0, y0] = line[i];
		const [x1, y1] = line[i + 1] ?? line[i];
		if (x1 < left || x0 > right) continue;
		const at = (x: number) => (x1 === x0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0));
		const ends = [at(Math.max(left, x0)), at(Math.min(right, x1))];
		low = Math.min(low, ...ends);
		high = Math.max(high, ...ends);
	}
	return low > high ? null : [low, high];
}

export function labelSpot(line: Point[], { side, width }: Label, area: Area): Point {
	const [dotX, dotY] = line[side === 'start' ? 0 : line.length - 1];
	const edge = side === 'start' ? 0 : area.width;
	const beside = side === 'start' ? dotX + DOT : dotX - DOT;
	const reach = (x: number): [number, number] =>
		side === 'start' ? [x - CLEAR, x + width + CLEAR] : [x - width - CLEAR, x + CLEAR];
	const [top, bottom] = heights(line, ...reach(edge)) ?? [dotY, dotY];
	const above: Point = [edge, top - DOT];
	const spots: Point[] = [
		[edge, dotY - DOT],
		[edge, dotY + DOT + CAP],
		[beside, dotY + CAP / 2],
		above,
		[edge, bottom + DOT + CAP]
	];
	const free = spots.find(([x, y]) => {
		if (y - CAP < 0 || y > area.bottom) return false;
		const near = heights(line, ...reach(x));
		return near === null || near[1] < y - CAP - CLEAR || near[0] > y + CLEAR;
	});
	return free ?? [above[0], Math.max(CAP, above[1])];
}
