import { clamp, easeInOutTime } from './motion';
import type { Recap } from './types';

export type Voice =
	'tick' | 'pluck' | 'bell' | 'pad' | 'thud' | 'whoosh' | 'crunch' | 'drop' | 'cowbell' | 'rattle';

export type Cue = {
	at: number;
	voice: Voice;
	note?: number;
	level?: number;
	pan?: number;
	length?: number;
};

type Chord = { root: number; tones: number[] };

const D: Chord = { root: 50, tones: [2, 4, 6, 9] };
const EM: Chord = { root: 52, tones: [4, 7, 11, 2] };
const FM: Chord = { root: 54, tones: [6, 9, 1, 4] };
const G: Chord = { root: 55, tones: [7, 9, 11, 2] };
const A: Chord = { root: 57, tones: [9, 1, 4] };
const BM: Chord = { root: 47, tones: [11, 2, 6, 9] };

const range = (count: number) => Array.from({ length: Math.max(0, count) }, (_, i) => i);

const scatter = (i: number) => {
	const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
	return x - Math.floor(x);
};

function ladder({ tones }: Chord, from: number, count: number): number[] {
	const notes: number[] = [];
	for (let note = from; notes.length < count; note++)
		if (tones.includes(note % 12)) notes.push(note);
	return notes;
}

function accent(at: number, chord: Chord, level = 1): Cue[] {
	return [
		{ at, voice: 'pad', note: chord.root, level: 0.8 * level, length: 6 },
		...ladder(chord, chord.root + 7, 3).map((note): Cue => ({
			at,
			voice: 'pad',
			note,
			level: 0.5 * level,
			length: 5
		})),
		...ladder(chord, 69, 4).map((note, i): Cue => ({
			at: at + i * 0.065,
			voice: 'bell',
			note,
			level: (0.5 + i * 0.08) * level,
			pan: (i - 1.5) * 0.25
		}))
	];
}

const WIPE: Cue = { at: 0, voice: 'whoosh', note: 74, level: 0.55, pan: 0.35, length: 0.7 };

const bite = (at: number): Cue => ({ at, voice: 'crunch', level: 1, pan: 0.3 });

function weekly<T>(days: readonly T[]): T[][] {
	return range(Math.ceil(days.length / 7)).map((week) => days.slice(week * 7, week * 7 + 7));
}

const SCORES: Record<string, (recap: Recap, weightShown: boolean) => Cue[]> = {
	cover: () => [
		{ at: 0.1, voice: 'whoosh', note: 62, level: 0.6, pan: -0.6, length: 0.55 },
		{ at: 0.25, voice: 'whoosh', note: 65, level: 0.6, pan: 0.6, length: 0.55 },
		{ at: 0.55, voice: 'thud', note: 45, level: 0.8, pan: -0.25 },
		{ at: 0.7, voice: 'thud', note: 42, level: 0.9, pan: 0.25 },
		bite(1.35),
		...range(9).map((i): Cue => ({
			at: 1.6 + i * 0.09 + scatter(i) * 0.05,
			voice: 'tick',
			note: 93 - i * 1.5,
			level: 0.4 - i * 0.03,
			pan: 0.3 + (scatter(i + 20) - 0.5) * 0.9
		})),
		...accent(2.1, D)
	],

	days: ({ days }) => {
		const { map, total, streak } = days;
		const notes = ladder(G, 62, 12);
		const weeks = weekly([...map]);
		return [
			...weeks.map((week, i): Cue => {
				const day = i * 7;
				const logged = week.filter((mark) => mark === '1').length / week.length;
				const month = Math.min(11, Math.floor((day / total) * 12));
				return {
					at: 0.7 + (2.6 * (day + 5)) / (total + 9),
					voice: 'pluck',
					note: notes[month],
					level: 0.5 * logged,
					pan: ((day % 30.5) / 30.5 - 0.5) * 1.1
				};
			}),
			...(streak.days > 1
				? [
						...ladder(G, 79, 7).map((note, i): Cue => ({
							at: 3.45 + i * 0.075,
							voice: 'pluck',
							note,
							level: 0.3 + i * 0.03,
							pan: -0.5 + i * 0.16
						})),
						...accent(4, G)
					]
				: accent(3.4, G))
		];
	},

	energy: () => {
		const climb = (p: number) => 0.6 + 5.2 * easeInOutTime(p);
		const bell = (at: number, note: number, level: number, pan: number): Cue => ({
			at,
			voice: 'cowbell',
			note,
			level,
			pan
		});
		return [
			bell(0.75, 73, 0.3, -0.7),
			bell(1.05, 76, 0.22, -0.5),
			bell(1.3, 73, 0.2, -0.75),
			...range(44).map((i): Cue => ({
				at: climb((i + 0.5) / 44),
				voice: 'tick',
				note: i % 2 ? 67 : 72,
				level: 0.34,
				pan: -0.5 + i / 44
			})),
			...ladder(A, 57, 7).map((note, i): Cue => ({
				at: climb((i + 0.5) / 7),
				voice: 'pluck',
				note,
				level: 0.6,
				pan: -0.4 + i * 0.13
			})),
			bell(5.55, 73, 0.5, 0.35),
			bell(5.8, 76, 0.42, 0.1),
			bell(6.05, 73, 0.32, 0.5),
			bell(6.45, 81, 0.24, 0.25),
			...accent(5.6, A)
		];
	},

	foods: ({ foods }) => {
		if (!foods) return [];
		const last = foods.items[0].weeks.length - 1;
		const at = (week: number) => 0.8 + 6.2 * easeInOutTime(week / Math.max(1, last));
		const leaders = range(last + 1).map((week) =>
			foods.items.reduce(
				(best, item, i) => (item.weeks[week] > foods.items[best].weeks[week] ? i : best),
				0
			)
		);
		const takeovers = range(last + 1).filter(
			(week) => week > 0 && leaders[week] !== leaders[week - 1]
		);
		const notes = ladder(BM, 71, 12);
		return [
			...range(last + 1).map((week): Cue => ({
				at: at(week),
				voice: 'tick',
				note: week % 4 ? 76 : 83,
				level: week % 4 ? 0.3 : 0.45,
				pan: week % 2 ? 0.25 : -0.25
			})),
			...takeovers.map((week, i): Cue => ({
				at: at(week),
				voice: 'pluck',
				note: notes[Math.min(i, notes.length - 1)],
				level: 0.7
			})),
			...ladder(BM, 66, 3).map((note, i): Cue => ({
				at: 6.95 + i * 0.1,
				voice: 'pluck',
				note,
				level: 0.6
			})),
			...accent(7.25, BM, 1.1)
		];
	},

	macros: ({ macros }) => {
		const grams = [macros.protein, macros.carbs, macros.fat, macros.fiber].sort((a, b) => b - a);
		const most = Math.max(...grams, 1);
		const notes = [43, 47, 50, 55];
		return [
			...grams.flatMap((amount, i): Cue[] => {
				const start = 0.5 + i * 0.55;
				const weight = 0.45 + 0.55 * Math.sqrt(amount / most);
				return [
					{
						at: start + 0.35,
						voice: 'whoosh',
						note: 58 + i * 4,
						level: 0.4 * weight,
						length: 0.7
					},
					{ at: start + 1.05, voice: 'thud', note: notes[i], level: weight },
					{ at: start + 1.05, voice: 'pluck', note: notes[i] + 12, level: 0.7 * weight }
				];
			}),
			...accent(3.75, G, 0.9)
		];
	},

	clock: ({ clock, days }) => {
		if (!clock) return [];
		const { points } = clock;
		const steps = Math.min(34, points.length);
		const notes = ladder(EM, 71, 8);
		return [
			...range(steps).map((i): Cue => {
				const [day, minute] = points[Math.floor((i * points.length) / steps)];
				return {
					at: 0.6 + 3.6 * easeInOutTime((day + 5) / (days.total + 10)),
					voice: i % 2 ? 'tick' : 'pluck',
					note: notes[Math.floor((minute / 1440) * 8) % 8] + (i % 2 ? 12 : 0),
					level: i % 2 ? 0.35 : 0.42,
					pan: Math.sin((minute / 1440) * Math.PI * 2) * 0.8
				};
			}),
			{ at: 4.6, voice: 'bell', note: 83, level: 0.7, pan: -0.2 },
			...accent(5, EM)
		];
	},

	new: ({ newFoods }) => {
		if (!newFoods) return [];
		const { months, total, peakMonth } = newFoods;
		const pace = Math.min(0.018, 2.6 / total);
		const every = Math.ceil(total / 44);
		const notes = ladder(A, 61, 10);
		const most = Math.max(...months);
		const blocks = months.flatMap((count, month) =>
			range(count).map((height) => ({ month, height }))
		);
		return [
			...blocks.flatMap(({ month, height }, i): Cue[] =>
				i % every
					? []
					: [
							{
								at: 0.92 + i * pace,
								voice: 'pluck',
								note: notes[Math.floor((height / most) * 9)],
								level: 0.42,
								pan: (month / 11 - 0.5) * 1.4
							}
						]
			),
			{ at: 3.6, voice: 'bell', note: 81, level: 0.6, pan: (peakMonth / 11 - 0.5) * 1.2 },
			...accent(4, A)
		];
	},

	feast: ({ feast }) => {
		if (!feast) return [];
		const { daily, calories, items } = feast;
		const eaten = items.reduce((sum, item) => sum + item.calories, 0);
		return [
			...weekly(daily).map((week, i): Cue => ({
				at: 0.2 + (2 * (i * 7 + 8)) / (daily.length + 16),
				voice: 'tick',
				note: 62 + 14 * clamp(Math.max(...week) / calories),
				level: 0.36,
				pan: (i / 52 - 0.5) * 1.2
			})),
			...range(12).map((i): Cue => ({
				at: 1.15 + i * 0.08,
				voice: 'thud',
				note: 45,
				level: 0.12 + i * 0.045
			})),
			{ at: 2.15, voice: 'thud', note: 38, level: 1 },
			{ at: 2.15, voice: 'pluck', note: 62, level: 0.8 },
			...accent(2.5, D),
			...items.map((_, i): Cue => ({
				at: 3.05 + i * 0.22,
				voice: 'rattle',
				note: 88,
				level: 0.7,
				pan: 0.3
			})),
			...range(calories - eaten > 10 ? 1 : 0).map((): Cue => ({
				at: 4.45,
				voice: 'rattle',
				note: 88,
				level: 0.7,
				pan: 0.3
			})),
			{ at: 4.75, voice: 'bell', note: 90, level: 0.55, pan: 0.2 },
			{ at: 4.87, voice: 'bell', note: 93, level: 0.6, pan: 0.2 }
		];
	},

	water: () => {
		const notes = ladder(FM, 73, 12);
		return [
			...range(4).map((i): Cue => ({
				at: 0.4 + i * 0.65,
				voice: 'whoosh',
				note: 57 + i * 3,
				level: 0.45,
				pan: i % 2 ? 0.4 : -0.4,
				length: 1.1
			})),
			...range(30).map((i): Cue => ({
				at: 0.45 + 2.7 * easeInOutTime((i + scatter(i)) / 30),
				voice: 'drop',
				note: notes[Math.floor(i / 3 + scatter(i + 50) * 2.9)],
				level: 0.35 + 0.3 * scatter(i + 90),
				pan: (scatter(i + 7) - 0.5) * 1.6
			})),
			{ at: 3.1, voice: 'bell', note: 85, level: 0.45, pan: 0.5 },
			...accent(3.6, FM)
		];
	},

	fasting: ({ fasting }) => {
		if (!fasting) return [];
		const { fasts, longest } = fasting;
		const steps = Math.min(40, fasts.length);
		const notes = ladder(EM, 55, 14);
		return [
			...range(steps).map((i): Cue => {
				const index = Math.floor((i * fasts.length) / steps);
				return {
					at: 0.75 + (index * 2.4) / fasts.length,
					voice: 'pluck',
					note: notes[Math.round((1 - fasts[index][1] / longest.hours) * 13)],
					level: 0.5,
					pan: (index / fasts.length - 0.5) * 1.2
				};
			}),
			{ at: 3.5, voice: 'pluck', note: 52, level: 0.9 },
			...accent(3.75, EM)
		];
	},

	supplements: ({ supplements }) => {
		if (!supplements) return [];
		const steps = Math.min(64, supplements.taken);
		return [
			...range(steps).map((i): Cue => ({
				at: 0.85 + (i * 3.1) / steps + scatter(i) * 0.03,
				voice: 'rattle',
				note: 86 + scatter(i + 30) * 10,
				level: 0.35 + 0.35 * scatter(i + 60),
				pan: (scatter(i + 11) - 0.5) * 1.6
			})),
			...accent(4.05, G)
		];
	},

	sleep: () => {
		const notes = ladder(BM, 74, 7);
		return [
			{ at: 0.4, voice: 'whoosh', note: 55, level: 0.35, pan: -0.3, length: 1.5 },
			{ at: 2, voice: 'whoosh', note: 52, level: 0.35, pan: 0.3, length: 1.6 },
			...[0, 2, 4, 3, 5, 4, 6, 5, 3, 1].map((step, i): Cue => ({
				at: 0.55 + i * 0.3,
				voice: 'bell',
				note: notes[step],
				level: 0.36,
				pan: -0.6 + i * 0.13
			})),
			...accent(3.9, BM, 0.75)
		];
	},

	weight: ({ weight }, shown) => {
		if (!weight) return [];
		if (!shown)
			return [
				{ at: 0.2, voice: 'pluck', note: 67, level: 0.6 },
				{ at: 0.38, voice: 'pluck', note: 74, level: 0.6 }
			];
		const known = weight.eaten !== null && weight.burned !== null;
		return [
			...(known
				? ([
						{ at: 0.35, voice: 'whoosh', note: 62, level: 0.5, pan: -0.5, length: 0.5 },
						{ at: 0.55, voice: 'whoosh', note: 65, level: 0.5, pan: -0.5, length: 0.5 },
						{ at: 0.8, voice: 'thud', note: 45, level: 0.7 },
						{ at: 1, voice: 'thud', note: 42, level: 0.7 },
						bite(1.9)
					] satisfies Cue[])
				: []),
			...range(20).map((i): Cue => ({
				at: 1.6 + 2 * easeInOutTime((i + 0.5) / 20),
				voice: 'tick',
				note: 79,
				level: 0.25,
				pan: -0.6 + i * 0.06
			})),
			...accent(3.5, G)
		];
	},

	type: ({ type }) => [
		...ladder(A, 57, 13).map((note, i): Cue => ({
			at: 0.15 + i * 0.065,
			voice: 'pluck',
			note,
			level: 0.4,
			pan: (scatter(i) - 0.5) * 1.2
		})),
		...range(9).map((i): Cue => ({
			at: 1.05 + i * 0.08,
			voice: 'thud',
			note: 45,
			level: 0.15 + i * 0.06
		})),
		{ at: 1.8, voice: 'thud', note: 38, level: 1 },
		...accent(1.8, D, 1.15),
		...type.reasons.map((_, i): Cue => ({
			at: 2.5 + i * 0.35,
			voice: 'pluck',
			note: ladder(D, 74, 6)[Math.min(i, 5)],
			level: 0.6
		}))
	],

	statement: () => [
		...range(26).map((i): Cue => ({
			at: 0.3 + 1.8 * easeInOutTime((i + 0.5) / 26),
			voice: 'rattle',
			note: i % 2 ? 80 : 84,
			level: 0.5,
			pan: i % 2 ? 0.2 : -0.2
		})),
		...accent(2.2, D, 1.1),
		{ at: 2.75, voice: 'bell', note: 86, level: 0.5, pan: 0.2 },
		{ at: 3.1, voice: 'bell', note: 90, level: 0.4, pan: -0.2 }
	]
};

export function cuesFor(slide: string, recap: Recap, weightShown = false): Cue[] {
	const wiped = slide !== 'cover' && !(slide === 'weight' && weightShown);
	const cues = SCORES[slide]?.(recap, weightShown) ?? [];
	return (wiped ? [WIPE, ...cues] : cues).sort((a, b) => a.at - b.at);
}

export const cuesBetween = (cues: Cue[], from: number, to: number): Cue[] =>
	cues.filter(({ at }) => at >= from && at < to);
