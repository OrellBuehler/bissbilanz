import { KCAL_PER_KG_FAT } from '$lib/analytics/constants.generated';
import type { RecapEntry, RecapInput } from './input';
import { activeWeeks, isHabit, MIN_EARLIER_DAYS, MIN_LOGGED_DAYS, type Habit } from './relevance';
import { RECAP_VERSION, type Recap, type RecapReason, type RecapTypeKey } from './types';

const DAY_MS = 86_400_000;
const MINUTES_PER_DAY = 1440;
const MAIN_MEALS = ['Breakfast', 'Lunch', 'Dinner'];

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const mean = (values: number[]) => (values.length ? sum(values) / values.length : 0);
const round1 = (value: number) => Math.round(value * 10) / 10;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const between = (value: number, low: number, high: number) => clamp01((value - low) / (high - low));

function quantile(values: number[], q: number): number {
	const sorted = [...values].sort((a, b) => a - b);
	const at = (sorted.length - 1) * q;
	const low = Math.floor(at);
	return sorted[low] + ((sorted[low + 1] ?? sorted[low]) - sorted[low]) * (at - low);
}
const median = (values: number[]) => quantile(values, 0.5);

function longestRun(days: Iterable<number>): { days: number; from: number; to: number } {
	let best = { days: 0, from: 0, to: 0 };
	let from = -1;
	let previous = -2;
	for (const day of [...new Set(days)].sort((a, b) => a - b)) {
		if (day !== previous + 1) from = day;
		previous = day;
		if (day - from + 1 > best.days) best = { days: day - from + 1, from, to: day };
	}
	return best;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const item of items) {
		const k = key(item);
		const group = groups.get(k);
		if (group) group.push(item);
		else groups.set(k, [item]);
	}
	return groups;
}

function calendar(year: number, timeZone: string) {
	const start = Date.UTC(year, 0, 1);
	const total = Math.round((Date.UTC(year + 1, 0, 1) - start) / DAY_MS);
	const clock = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	});
	const index = (date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - start) / DAY_MS);
	const utc = (day: number) => new Date(start + day * DAY_MS);
	return {
		total,
		index,
		inYear: (day: number) => day >= 0 && day < total,
		month: (day: number) => utc(day).getUTCMonth(),
		isWeekend: (day: number) => [0, 6].includes(utc(day).getUTCDay()),
		local: (instant: string | null | undefined): { day: number; minute: number } | null => {
			const date = instant ? new Date(instant) : null;
			if (!date || Number.isNaN(date.getTime())) return null;
			const part = Object.fromEntries(clock.formatToParts(date).map((p) => [p.type, p.value]));
			return {
				day: index(`${part.year}-${part.month}-${part.day}`),
				minute: Number(part.hour) * 60 + Number(part.minute)
			};
		}
	};
}
type Calendar = ReturnType<typeof calendar>;

type Dated<T> = T & { day: number };
const dated = <T extends { date: string }>(rows: T[], cal: Calendar): Dated<T>[] =>
	rows
		.map((row) => ({ ...row, day: cal.index(row.date) }))
		.filter((row) => cal.inYear(row.day))
		.sort((a, b) => a.day - b.day);

type Eaten = Dated<RecapEntry>;

const MEAL_WORDS = new Set(
	['breakfast', 'brunch', 'lunch', 'dinner', 'supper', 'snack', 'snacks', 'meal'].concat(
		['frühstück', 'zmorge', 'znüni', 'mittagessen', 'zmittag', 'zvieri'],
		['abendessen', 'znacht', 'abendbrot', 'zwischenmahlzeit', 'essen', 'mahlzeit']
	)
);

const isNamedFood = (entry: Eaten): boolean => {
	if (entry.food === null || !entry.name) return false;
	if (!entry.food.startsWith('quick:')) return true;
	const name = entry.name.trim().toLowerCase();
	return name !== entry.meal.toLowerCase() && !MEAL_WORDS.has(name);
};

function buildFoods(eaten: Eaten[], cal: Calendar): Recap['foods'] {
	const named = eaten.filter(isNamedFood);
	const weekCount = Math.ceil(cal.total / 7);
	const items = [...groupBy(named, (e) => e.food!).values()].map((rows) => {
		const weeks = Array.from({ length: weekCount }, () => 0);
		for (const row of rows) weeks[Math.floor(row.day / 7)]++;
		for (let w = 1; w < weekCount; w++) weeks[w] += weeks[w - 1];
		return { name: rows.at(-1)!.name!, count: rows.length, weeks };
	});
	items.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
	if (items.filter((item) => item.count >= 10).length < 5) return null;

	const shown = new Set(items.slice(0, 8));
	for (let w = 3; w < weekCount; w += 4) {
		[...items]
			.sort((a, b) => b.weeks[w] - a.weeks[w])
			.slice(0, 6)
			.forEach((item) => item.weeks[w] > 0 && shown.add(item));
	}

	const winner = items[0];
	let overtook: { name: string; month: number } | null = null;
	for (let w = weekCount - 1; w >= 4 && !overtook; w--) {
		const leader = items.reduce((a, b) => (b.weeks[w] > a.weeks[w] ? b : a), winner);
		if (leader !== winner)
			overtook = { name: leader.name, month: cal.month(Math.min(w * 7 + 6, cal.total - 1)) };
	}
	return { items: items.filter((item) => shown.has(item)), overtook };
}

type TimedMeal = { day: number; meal: string; minute: number };

function timedMeals(eaten: Eaten[], cal: Calendar): TimedMeal[] {
	const first = new Map<string, TimedMeal>();
	for (const entry of eaten) {
		const local = cal.local(entry.eatenAt);
		if (!local || local.day !== entry.day) continue;
		const key = `${entry.day}|${entry.meal}`;
		const known = first.get(key);
		if (!known || local.minute < known.minute)
			first.set(key, { day: entry.day, meal: entry.meal, minute: local.minute });
	}
	return [...groupBy([...first.values()], (m) => String(m.day)).values()].flatMap((meals) => {
		const main = meals
			.filter((m) => MAIN_MEALS.includes(m.meal))
			.map((m) => m.minute)
			.sort((a, b) => a - b);
		const bulk = main.some((minute, i) => i > 0 && minute - main[i - 1] < 15);
		return bulk ? [] : meals;
	});
}

function buildClock(timed: TimedMeal[]): Recap['clock'] {
	if (timed.length < 100) return null;
	const groups = [...groupBy(timed, (m) => m.meal)].sort((a, b) => b[1].length - a[1].length);
	const meals = groups.map(([meal, rows]) => {
		const minutes = rows.map((r) => r.minute);
		const minute = median(minutes);
		return {
			meal,
			count: rows.length,
			minute: Math.round(minute),
			spread: Math.round(
				quantile(
					minutes.map((m) => Math.abs(m - minute)),
					2 / 3
				)
			)
		};
	});
	const order = new Map(groups.map(([meal], i) => [meal, i]));
	const candidates = meals
		.map((m, i) => ({ ...m, i }))
		.filter((m) => m.meal !== 'Snacks' && m.count >= 40)
		.sort((a, b) => a.spread - b.spread);
	return {
		points: timed
			.sort((a, b) => a.day - b.day || a.minute - b.minute)
			.map((m) => [m.day, m.minute, order.get(m.meal)!]),
		meals,
		punctual: candidates[0]?.i ?? null
	};
}

function buildNewFoods(
	eaten: Eaten[],
	earlier: RecapInput['earlier'],
	cal: Calendar
): Recap['newFoods'] {
	const firstYear = earlier.days < MIN_EARLIER_DAYS;
	const known = new Set(firstYear ? [] : earlier.foods);
	const stored = eaten.filter((e) => e.food && !e.food.startsWith('quick:') && e.name);
	const firsts = [...groupBy(stored, (e) => e.food!)]
		.filter(([key]) => !known.has(key))
		.map(([, rows]) => ({
			name: rows.at(-1)!.name!,
			month: cal.month(rows[0].day),
			count: rows.length
		}));
	if (firsts.length < 20) return null;
	const months = Array.from({ length: 12 }, () => 0);
	for (const food of firsts) months[food.month]++;
	const opening = firstYear ? months.findIndex((n) => n > 0) : -1;
	const contest = months.map((n, m) => (m === opening ? 0 : n));
	const peak = Math.max(...contest) > 0 ? contest.indexOf(Math.max(...contest)) : opening;
	return {
		kind: firstYear ? 'different' : 'new',
		total: firsts.length,
		months,
		peakMonth: peak,
		examples: firsts
			.filter((food) => food.month === peak)
			.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
			.slice(0, 2)
			.map((food) => food.name)
	};
}

function buildFeast(eaten: Eaten[], daily: number[]): Recap['feast'] {
	const plausible = daily.map((kcal) => (kcal <= 12_000 ? kcal : 0));
	const day = plausible.indexOf(Math.max(...plausible));
	if (plausible[day] <= 0) return null;
	const items = [
		...groupBy(
			eaten.filter((e) => e.day === day),
			(e) => e.food ?? ''
		).values()
	]
		.map((rows) => ({ name: rows[0].name, calories: Math.round(sum(rows.map((r) => r.calories))) }))
		.filter((item) => item.calories > 0)
		.sort((a, b) => b.calories - a.calories)
		.slice(0, 6);
	return { day, calories: Math.round(plausible[day]), items, daily: daily.map(Math.round) };
}

function buildWater(rows: Dated<{ ml: number }>[], goalMl: number, cal: Calendar): Recap['water'] {
	const weeks = Array.from({ length: Math.ceil(cal.total / 7) }, () => [] as number[]);
	for (const row of rows) weeks[Math.floor(row.day / 7)].push(row.ml);
	const totalMl = sum(rows.map((r) => r.ml));
	return {
		totalMl: Math.round(totalMl),
		averageMl: Math.round(totalMl / rows.length),
		days: rows.length,
		goalDays: rows.filter((r) => r.ml >= goalMl).length,
		goalMl,
		weeks: weeks.map((week) => (week.length ? Math.round(mean(week)) : null))
	};
}

function buildFasting(fasts: { day: number; hours: number }[]): Recap['fasting'] {
	const longest = fasts.reduce((a, b) => (b.hours > a.hours ? b : a));
	const hours = sum(fasts.map((f) => f.hours));
	return {
		count: fasts.length,
		hours: Math.round(hours),
		longest: { day: longest.day, hours: round1(longest.hours) },
		averageHours: round1(hours / fasts.length),
		fasts: fasts.map((f) => [f.day, round1(f.hours)])
	};
}

function buildSupplements(rows: Dated<{ name: string }>[]): Recap['supplements'] {
	return {
		taken: rows.length,
		days: new Set(rows.map((r) => r.day)).size,
		items: [...groupBy(rows, (r) => r.name)]
			.map(([name, taken]) => ({ name, days: new Set(taken.map((r) => r.day)).size }))
			.sort((a, b) => b.days - a.days || a.name.localeCompare(b.name))
			.slice(0, 5),
		streak: longestRun(rows.map((r) => r.day)).days
	};
}

function buildSleep(rows: Dated<RecapInput['sleep'][number]>[], cal: Calendar): Recap['sleep'] {
	const minutes = (nights: typeof rows) => nights.map((n) => n.minutes);
	const weekend = rows.filter((n) => cal.isWeekend(n.day));
	const week = rows.filter((n) => !cal.isWeekend(n.day));
	const longest = rows.reduce((a, b) => (b.minutes > a.minutes ? b : a));
	const totalMinutes = sum(minutes(rows));

	const sinceNoon = (minute: number) => (minute + MINUTES_PER_DAY / 2) % MINUTES_PER_DAY;
	const bedtimes = rows.flatMap((n) => {
		const local = cal.local(n.bedtime);
		return local ? [sinceNoon(local.minute)] : [];
	});
	const wakeTimes = rows.flatMap((n) => {
		const local = cal.local(n.wakeTime);
		return local ? [local.minute] : [];
	});
	const enough = (times: number[]) => times.length >= rows.length * 0.6;
	return {
		nights: rows.length,
		totalMinutes: Math.round(totalMinutes),
		averageMinutes: Math.round(totalMinutes / rows.length),
		weekendExtraMinutes:
			weekend.length >= 8 && week.length >= 8
				? Math.round(mean(minutes(weekend)) - mean(minutes(week)))
				: null,
		longest: { day: longest.day, minutes: Math.round(longest.minutes) },
		bars: rows.map((n) => [n.day, Math.round(n.minutes)]),
		bedtime: enough(bedtimes) ? Math.round(sinceNoon(median(bedtimes))) : null,
		wakeTime: enough(wakeTimes) ? Math.round(median(wakeTimes)) : null
	};
}

function buildWeight(
	rows: Dated<{ kg: number }>[],
	daily: number[],
	cal: Calendar
): Recap['weight'] {
	const first = rows[0].day;
	const last = rows.at(-1)!.day;
	const from = mean(rows.filter((r) => r.day <= first + 13).map((r) => r.kg));
	const to = mean(rows.filter((r) => r.day >= last - 13).map((r) => r.kg));

	const span = last - first + 1;
	const logged = daily.slice(first, last + 1).filter((kcal) => kcal > 0);
	const typical = logged.length ? median(logged) : 0;
	const complete = logged.filter((kcal) => kcal >= typical * 0.4);
	const eaten = mean(complete);
	const burned = eaten - ((to - from) * KCAL_PER_KG_FAT) / Math.max(1, span - 14);
	const known = span >= 90 && complete.length >= span * 0.7 && burned >= 1000 && burned <= 6000;
	return {
		fromKg: round1(from),
		toKg: round1(to),
		changeKg: round1(round1(to) - round1(from)),
		fromMonth: cal.month(first),
		points: rows.map((r) => [r.day, round1(r.kg)]),
		eaten: known ? Math.round(eaten) : null,
		burned: known ? Math.round(burned) : null
	};
}

function buildType(
	eaten: Eaten[],
	timed: TimedMeal[],
	recap: Pick<Recap, 'days' | 'foods' | 'clock'>,
	daily: number[],
	cal: Calendar
): Recap['type'] {
	const named = eaten.filter(isNamedFood);
	const counts = [...groupBy(named, (e) => e.food!).values()]
		.map((rows) => rows.length)
		.sort((a, b) => b - a);
	const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

	const regular = recap.clock?.punctual != null ? recap.clock.meals[recap.clock.punctual] : null;
	const near = regular
		? share(
				timed.filter((m) => m.meal === regular.meal && Math.abs(m.minute - regular.minute) <= 30)
					.length,
				regular.count
			)
		: 0;
	const topFive = share(sum(counts.slice(0, 5)), named.length);
	const cooked = share(named.filter((e) => e.food!.startsWith('recipe:')).length, named.length);
	const kcal = (weekend: boolean) =>
		mean(daily.filter((value, day) => value > 0 && cal.isWeekend(day) === weekend));
	const swing = kcal(false) > 0 && kcal(true) > 0 ? kcal(true) / kcal(false) - 1 : 0;
	const percent = (value: number) => Math.round(value * 100);

	const candidates: { key: RecapTypeKey; score: number; reason: RecapReason | null }[] = [
		{
			key: 'clockwork',
			score: between(near, 0.5, 0.95),
			reason: regular && {
				kind: 'punctual',
				meal: regular.meal,
				percent: percent(near),
				minute: regular.minute
			}
		},
		{
			key: 'explorer',
			score: between(share(counts.length, recap.days.logged), 0.4, 1.4),
			reason: { kind: 'explorer', foods: counts.length }
		},
		{
			key: 'loyalist',
			score: between(topFive, 0.25, 0.65),
			reason: { kind: 'loyalist', percent: percent(topFive) }
		},
		{
			key: 'cook',
			score: between(cooked, 0.08, 0.4),
			reason: { kind: 'cook', percent: percent(cooked) }
		},
		{
			key: 'weekender',
			score: between(Math.abs(swing), 0.08, 0.35),
			reason: { kind: 'weekender', percent: percent(Math.abs(swing)), more: swing > 0 }
		}
	];
	const best = candidates.reduce((a, b) => (b.score > a.score ? b : a));
	const reasons = [best.reason].filter((r) => r !== null);
	const favourite = [...groupBy(named, (e) => e.food!).values()]
		.map((rows) => ({ name: rows.at(-1)!.name!, days: new Set(rows.map((r) => r.day)).size }))
		.sort((a, b) => b.days - a.days)[0];
	if (favourite)
		reasons.push({
			kind: 'topFood',
			name: favourite.name,
			percent: percent(share(favourite.days, recap.days.logged))
		});
	reasons.push({ kind: 'streak', days: recap.days.streak.days });
	return { key: best.key, reasons };
}

export function buildRecap(input: RecapInput): Recap | null {
	const cal = calendar(input.year, input.timeZone);
	const entries = dated(input.entries, cal);
	const eaten = entries.filter((e) => !e.supplement);
	const loggedDays = new Set(eaten.map((e) => e.day));
	if (loggedDays.size < MIN_LOGGED_DAYS) return null;

	const weeks = activeWeeks(loggedDays);
	const relevant = <T extends { day: number }>(habit: Habit, rows: T[]): T[] | null =>
		isHabit(
			habit,
			rows.map((r) => r.day),
			weeks
		)
			? rows
			: null;

	const daily = Array.from({ length: cal.total }, () => 0);
	for (const entry of entries) if (loggedDays.has(entry.day)) daily[entry.day] += entry.calories;
	const counted = entries.filter((e) => loggedDays.has(e.day));
	const total = (key: 'calories' | 'protein' | 'carbs' | 'fat' | 'fiber') =>
		Math.round(sum(counted.map((e) => e[key])));

	const days: Recap['days'] = {
		logged: loggedDays.size,
		total: cal.total,
		map: Array.from({ length: cal.total }, (_, d) => (loggedDays.has(d) ? '1' : '0')).join(''),
		streak: longestRun(loggedDays)
	};
	const timed = timedMeals(eaten, cal);
	const clock = buildClock(timed);
	const foods = buildFoods(eaten, cal);

	const water = relevant(
		'water',
		dated(input.water, cal).filter((r) => r.ml > 0)
	);
	const sleep = relevant('sleep', dated(input.sleep, cal));
	const supplements = relevant('supplements', dated(input.supplements, cal));
	const weight = relevant('weight', dated(input.weights, cal));
	const fasting = relevant(
		'fasting',
		input.fasts
			.map((f) => ({
				day: cal.local(f.endedAt)?.day ?? -1,
				hours: (Date.parse(f.endedAt) - Date.parse(f.startedAt)) / 3_600_000
			}))
			.filter((f) => cal.inYear(f.day) && f.hours >= 1)
			.sort((a, b) => a.day - b.day)
	);

	return {
		version: RECAP_VERSION,
		year: input.year,
		days,
		meals: new Set(eaten.map((e) => `${e.day}|${e.meal}`)).size,
		energy: { calories: total('calories'), average: Math.round(total('calories') / days.logged) },
		macros: {
			protein: total('protein'),
			carbs: total('carbs'),
			fat: total('fat'),
			fiber: total('fiber')
		},
		foods,
		clock,
		newFoods: buildNewFoods(eaten, input.earlier, cal),
		feast: buildFeast(eaten, daily),
		water: water && buildWater(water, input.waterGoalMl, cal),
		fasting: fasting && buildFasting(fasting),
		supplements: supplements && buildSupplements(supplements),
		sleep: sleep && buildSleep(sleep, cal),
		weight: weight && buildWeight(weight, daily, cal),
		type: buildType(eaten, timed, { days, foods, clock }, daily, cal)
	};
}
