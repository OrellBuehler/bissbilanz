import type { RecapEntry, RecapInput } from '../../src/lib/recap/input';

const DAY_MS = 86_400_000;

export function seeded(seed: number) {
	const random = () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
		return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
	};
	const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
	return { random, gauss };
}

export const isoDay = (year: number, day: number) =>
	new Date(Date.UTC(year, 0, 1) + day * DAY_MS).toISOString().slice(0, 10);

export const at = (year: number, day: number, minute: number) =>
	new Date(Date.UTC(year, 0, 1) + day * DAY_MS + minute * 60_000).toISOString();

export const entry = (overrides: Partial<RecapEntry> & { date: string }): RecapEntry => ({
	meal: 'Lunch',
	food: 'food:rice',
	name: 'Rice',
	calories: 600,
	protein: 30,
	carbs: 70,
	fat: 20,
	fiber: 6,
	eatenAt: null,
	...overrides
});

export const emptyInput = (overrides: Partial<RecapInput> = {}): RecapInput => ({
	year: 2026,
	timeZone: 'UTC',
	waterGoalMl: 2000,
	earlier: { days: 0, foods: [] },
	entries: [],
	weights: [],
	sleep: [],
	supplements: [],
	water: [],
	fasts: [],
	...overrides
});

const CATALOG = [
	{ id: 'skyr', name: 'Skyr', meal: 'Breakfast', kcal: 130, chance: () => 0.64 },
	{
		id: 'oats',
		name: 'Oats',
		meal: 'Breakfast',
		kcal: 370,
		chance: (m: number) => [0.92, 0.9, 0.82, 0.6, 0.4, 0.3, 0.25, 0.3, 0.4, 0.5, 0.6, 0.6][m]
	},
	{ id: 'banana', name: 'Banana', meal: 'Snacks', kcal: 105, chance: () => 0.42 },
	{ id: 'gruyere', name: 'Gruyère', meal: 'Dinner', kcal: 200, chance: () => 0.36 },
	{
		id: 'strawberries',
		name: 'Strawberries',
		meal: 'Snacks',
		kcal: 60,
		chance: (m: number) => [0, 0, 0, 0.25, 0.85, 0.9, 0.6, 0.2, 0, 0, 0, 0][m]
	},
	{ id: 'chicken', name: 'Chicken breast', meal: 'Lunch', kcal: 280, chance: () => 0.31 }
];

export function fullDiary(year = 2026): RecapInput {
	const { random, gauss } = seeded(26);
	const input = emptyInput({
		year,
		earlier: { days: 200, foods: ['food:skyr', 'food:oats', 'food:banana'] }
	});
	let minted = 0;
	for (let day = 0; day < 365; day++) {
		const date = isoDay(year, day);
		const month = new Date(`${date}T00:00:00Z`).getUTCMonth();
		const weekend = [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
		const streak = day >= 103 && day <= 166;
		if (!streak && (random() > 0.87 || day === 102 || day === 167)) continue;
		const log = (
			meal: string,
			food: string | null,
			name: string | null,
			calories: number,
			minute: number
		) =>
			input.entries.push(
				entry({
					date,
					meal,
					food,
					name,
					calories,
					protein: (calories * 0.2) / 4,
					carbs: (calories * 0.45) / 4,
					fat: (calories * 0.35) / 9,
					fiber: calories * 0.012,
					eatenAt: at(year, day, minute)
				})
			);
		const times = {
			Breakfast: Math.round(456 + (weekend ? 80 : 0) + gauss() * 25),
			Lunch: Math.round(738 + gauss() * 14),
			Snacks: Math.round(950 + gauss() * 70),
			Dinner: Math.round(1146 + gauss() * 36)
		};
		for (const food of CATALOG)
			if (random() < food.chance(month))
				log(food.meal, `food:${food.id}`, food.name, food.kcal, times[food.meal as 'Lunch']);
		log('Lunch', 'quick:lunch', 'Lunch', Math.round(620 + gauss() * 80), times.Lunch);
		log(
			'Dinner',
			random() < 0.2 ? 'recipe:curry' : null,
			random() < 0.2 ? 'Curry' : null,
			Math.round(780 + gauss() * 90),
			times.Dinner
		);
		if (random() < (month === 7 ? 0.6 : 0.3)) {
			minted++;
			log('Snacks', `food:new-${minted}`, `Find ${minted}`, 90, times.Snacks);
		}
		if (day === 212) log('Dinner', 'food:cervelat', 'Cervelat', 2400, times.Dinner);
		input.water.push({ date, ml: Math.round(1900 + gauss() * 350) });
		input.sleep.push({
			date,
			minutes: Math.round(440 + (weekend ? 45 : 0) + gauss() * 30),
			bedtime: at(year, day, -45 + Math.round(gauss() * 20)),
			wakeTime: at(year, day, 400 + (weekend ? 60 : 0) + Math.round(gauss() * 15))
		});
		input.supplements.push({ date, name: 'Vitamin D' });
		if (day % 2 === 0) input.supplements.push({ date, name: 'Magnesium' });
		input.entries.push(
			entry({
				date,
				meal: 'Breakfast',
				food: 'food:vitamin-d',
				name: 'Vitamin D3',
				calories: 5,
				protein: 0,
				carbs: 0,
				fat: 0.5,
				fiber: 0,
				eatenAt: at(year, day, times.Breakfast),
				supplement: true
			})
		);
		if (day % 5 === 0)
			input.fasts.push({
				startedAt: at(year, day, -240),
				endedAt: at(year, day, day === 200 ? 1200 : 720)
			});
		if (day % 7 === 3) input.weights.push({ date, kg: 76.8 - (2.7 * day) / 364 + gauss() * 0.15 });
	}
	return input;
}
