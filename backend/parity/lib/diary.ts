/** Months of varied diary for the statistics, the same on both sides and made from a seed. */
import type { Scenario, User } from './scenario';

export const random = (seed: number) => {
	let state = seed >>> 0 || 1;
	const next = () => {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		return (state >>> 0) / 2 ** 32;
	};
	return {
		next,
		int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
		pick: <T>(values: readonly T[]) => values[Math.floor(next() * values.length)],
		chance: (p: number) => next() < p,
		/** A value with several decimals, as real nutrition data has. */
		amount: (max: number) => Math.round(next() * max * 1000) / 1000
	};
};

export const day = (date: string, shift: number) =>
	new Date(Date.parse(`${date}T00:00:00Z`) + shift * 86_400_000).toISOString().slice(0, 10);

const instant = (date: string, hours: number) =>
	new Date(Date.parse(`${date}T00:00:00Z`) + Math.round(hours * 3_600_000)).toISOString();

export const insert = async (t: Scenario, table: string, rows: Record<string, unknown>[]) => {
	const shapes = new Map<string, Record<string, unknown>[]>();
	for (const row of rows) {
		const columns = Object.keys(row).join(',');
		shapes.set(columns, [...(shapes.get(columns) ?? []), row]);
	}
	// One statement per run of the same columns keeps the order of the rows.
	for (const [columns, items] of shapes) {
		await t.sql(
			`insert into ${table} (${columns}) select ${columns} from json_populate_recordset(null::${table}, $1::text::json)`,
			[JSON.stringify(items)]
		);
	}
};

export const preferences = async (
	t: Scenario,
	user: User,
	values: Record<string, string | number | boolean | null>
) => {
	const columns = Object.keys(values);
	await t.sql(
		`insert into user_preferences (user_id, ${columns.join(', ')})
		 values ($1, ${columns.map((_, i) => `$${i + 2}`).join(', ')})
		 on conflict (user_id) do update set ${columns.map((c) => `${c} = excluded.${c}`).join(', ')}`,
		[user.id, ...Object.values(values)]
	);
};

const EXTENDED = [
	'omega3',
	'omega6',
	'sodium',
	'caffeine',
	'saturated_fat',
	'trans_fat',
	'alcohol',
	'added_sugars',
	'vitamin_a',
	'vitamin_c',
	'vitamin_d',
	'vitamin_e',
	'vitamin_k',
	'vitamin_b1',
	'vitamin_b2',
	'vitamin_b3',
	'vitamin_b5',
	'vitamin_b6',
	'vitamin_b7',
	'vitamin_b9',
	'vitamin_b12',
	'calcium',
	'iron',
	'magnesium',
	'phosphorus',
	'potassium',
	'zinc',
	'copper',
	'manganese',
	'selenium',
	'iodine',
	'chromium',
	'molybdenum',
	'fluoride',
	'chloride'
] as const;

const LARGE: Record<string, number> = {
	sodium: 900,
	caffeine: 90,
	vitamin_a: 400,
	vitamin_b9: 150,
	calcium: 400,
	phosphorus: 300,
	potassium: 900,
	chloride: 900,
	iodine: 70,
	selenium: 30,
	magnesium: 120
};

export const QUICK_KEYS = [
	'omega3',
	'omega6',
	'sodium',
	'caffeine',
	'vitaminC',
	'vitaminD',
	'saturatedFat',
	'iron',
	'vitaminB3',
	'calcium',
	'transFat',
	'alcohol',
	'addedSugars',
	'vitaminE'
];

export type Diary = {
	foods: string[];
	recipes: string[];
	supplements: string[];
	meals: string[];
};

export type DiaryOptions = {
	seed: number;
	/** The last day written. */
	end: string;
	days: number;
	/** Share of days without any entry. */
	gaps?: number;
	/** Entries per logged day. */
	entries?: [number, number];
	mealTypes?: string[];
};

const NAMES = [
	'Ruchbrot',
	'Äpfel',
	'apfel',
	'Zürcher Müesli',
	'crème fraîche',
	'Creme',
	'Ovo 🥛',
	'Tofu',
	'Lachs',
	'Espresso',
	'Rüebli',
	'Banane',
	'Käse',
	'kase',
	'Öl',
	'Oel',
	'Linsen',
	'Reis',
	'Pasta',
	'Joghurt'
];

export const diary = async (t: Scenario, user: User, o: DiaryOptions): Promise<Diary> => {
	const r = random(o.seed);
	const id = (name: string) => t.id(`${user.id}:${o.seed}:${name}`);
	const stamp = '2026-02-01T08:00:00Z';

	const foods = Array.from({ length: 24 }, (_, i) => {
		const supplement = i >= 20;
		const extended = Object.fromEntries(
			EXTENDED.map((column) => [
				column,
				r.chance(supplement ? 0.12 : i % 3 === 0 ? 0.85 : 0.35)
					? r.chance(0.05)
						? 0
						: r.amount(LARGE[column] ?? 12)
					: null
			])
		);
		return {
			id: id(`food-${i}`),
			user_id: user.id,
			name: supplement ? `Präparat ${i}` : `${NAMES[i]} ${i % 7}`,
			brand: r.chance(0.3) ? 'Hofladen' : null,
			kind: supplement ? 'supplement' : 'food',
			serving_size: r.pick([100, 1, 30, 250, 0.3, 125.5]),
			serving_unit: r.pick(['g', 'g', 'ml', 'kg', 'cup', 'oz', 'tbsp', 'l']),
			calories: supplement ? 0 : i === 5 ? 0 : r.amount(620),
			protein: supplement ? 0 : r.amount(33),
			carbs: supplement ? 0 : r.amount(71),
			fat: supplement ? 0 : r.amount(41),
			fiber: supplement ? 0 : r.amount(11),
			nova_group: r.chance(0.6) ? r.int(1, 4) : null,
			is_favorite: r.chance(0.3),
			created_at: stamp,
			updated_at: stamp,
			...extended
		};
	});
	await insert(t, 'foods', foods);

	const recipes = Array.from({ length: 5 }, (_, i) => ({
		id: id(`recipe-${i}`),
		user_id: user.id,
		name: `Rezept ${['Zopf', 'Älplermagronen', 'Birchermüesli', 'Suppe', 'Curry'][i]}`,
		total_servings: r.pick([1, 3, 4, 7, 2.5]),
		is_favorite: r.chance(0.5),
		created_at: stamp,
		updated_at: stamp
	}));
	await insert(t, 'recipes', recipes);
	await insert(
		t,
		'recipe_ingredients',
		recipes.flatMap((recipe, i) =>
			Array.from({ length: r.int(1, 6) }, (_, n) => ({
				id: id(`ingredient-${i}-${n}`),
				recipe_id: recipe.id,
				food_id: foods[r.int(0, 19)].id,
				quantity: r.amount(300) + 1,
				serving_unit: r.pick(['g', 'g', 'ml', 'kg', 'cup', 'oz', 'tsp', 'lb']),
				sort_order: n
			}))
		)
	);

	const supplements = Array.from({ length: 4 }, (_, i) => ({
		id: id(`supplement-${i}`),
		user_id: user.id,
		name: ['Vitamin D3', 'Omega-3', 'Magnesium', 'Multi'][i],
		schedule_type: 'daily',
		schedule_rule: 'FREQ=DAILY'
	}));
	await insert(t, 'supplements', supplements);

	const meals = o.mealTypes ?? [
		'Breakfast',
		'Lunch',
		'Dinner',
		'Snacks',
		'Znüni',
		'zvieri',
		'Zvieri'
	];
	const [low, high] = o.entries ?? [1, 8];
	const entries: Record<string, unknown>[] = [];
	const weights: Record<string, unknown>[] = [];
	const sleep: Record<string, unknown>[] = [];
	const properties: Record<string, unknown>[] = [];
	const fasts: Record<string, unknown>[] = [];
	let weight = 60 + r.amount(40);
	for (let n = o.days - 1; n >= 0; n--) {
		const date = day(o.end, -n);
		const logged = !r.chance(o.gaps ?? 0.15);
		const count = logged ? r.int(low, high) : 0;
		for (let i = 0; i < count; i++) {
			const meal = r.pick(meals);
			const hours = r.pick([
				r.amount(23.9),
				6 + r.amount(3),
				12 + r.amount(2),
				19 + r.amount(4),
				23.99,
				0.01,
				3.5,
				25
			]);
			const base = {
				id: id(`entry-${n}-${i}`),
				user_id: user.id,
				date,
				meal_type: meal,
				servings: r.pick([1, 0.5, 2, 1.333, 0.1, 3.75, 0.001]),
				eaten_at: instant(date, hours + i / 3600),
				created_at: instant(date, hours),
				updated_at: stamp
			};
			const kind = r.next();
			if (kind < 0.5) entries.push({ ...base, food_id: foods[r.int(0, 19)].id });
			else if (kind < 0.7) entries.push({ ...base, recipe_id: r.pick(recipes).id });
			else {
				const nutrients = Object.fromEntries(
					QUICK_KEYS.filter(() => r.chance(0.25)).map((key) => [key, r.amount(LARGE[key] ?? 9)])
				);
				entries.push({
					...base,
					quick_name: r.pick(['Kebab', 'Kantine', 'Apéro', null]),
					quick_calories: r.amount(900),
					quick_protein: r.chance(0.7) ? r.amount(40) : null,
					quick_carbs: r.chance(0.7) ? r.amount(90) : null,
					quick_fat: r.chance(0.7) ? r.amount(40) : null,
					quick_fiber: r.chance(0.5) ? r.amount(9) : null,
					quick_nutrients: Object.keys(nutrients).length ? nutrients : null
				});
			}
		}
		if (logged && r.chance(0.5)) {
			const i = r.int(0, 3);
			entries.push({
				id: id(`taken-${n}`),
				user_id: user.id,
				date,
				meal_type: 'Breakfast',
				servings: 1,
				food_id: foods[20 + i].id,
				supplement_id: r.chance(0.8) ? supplements[i].id : null,
				eaten_at: instant(date, 7 + r.amount(1)),
				created_at: instant(date, 7),
				updated_at: stamp
			});
		}
		weight += r.next() - 0.52;
		if (r.chance(0.6)) {
			weights.push({
				id: id(`weight-${n}`),
				user_id: user.id,
				entry_date: date,
				weight_kg: Math.round(weight * 100) / 100,
				logged_at: instant(date, 6.5),
				created_at: stamp,
				updated_at: stamp
			});
		}
		if (r.chance(0.6)) {
			sleep.push({
				id: id(`sleep-${n}`),
				user_id: user.id,
				entry_date: date,
				duration_minutes: r.int(240, 600),
				quality: r.int(1, 10),
				bedtime: r.chance(0.8) ? instant(date, -2 + r.amount(3)) : null,
				wake_time: r.chance(0.8) ? instant(date, 5 + r.amount(3)) : null,
				logged_at: instant(date, 8),
				created_at: stamp,
				updated_at: stamp
			});
		}
		if (r.chance(0.35)) {
			properties.push({
				user_id: user.id,
				date,
				is_fasting_day: r.chance(0.2),
				notes: r.chance(0.3) ? r.pick(['Grippe', '  ', 'Ferien']) : null,
				water_ml: r.chance(0.6) ? r.pick([0, 500, 1999, 2000, 3100]) : null,
				activity_calories: r.chance(0.5) ? r.int(0, 900) : null,
				created_at: stamp,
				updated_at: stamp
			});
		}
		if (r.chance(0.12)) {
			const start = 18 + r.amount(5);
			fasts.push({
				id: id(`fast-${n}`),
				user_id: user.id,
				started_at: instant(date, start),
				ended_at: instant(date, start + r.pick([14, 16, 36, 1, 6.5])),
				target_hours: r.pick([16, 18, 36]),
				created_at: stamp,
				updated_at: stamp
			});
		}
	}
	await insert(t, 'food_entries', entries);
	await insert(t, 'weight_entries', weights);
	await insert(t, 'sleep_entries', sleep);
	await insert(t, 'day_properties', properties);
	await insert(t, 'fasting_sessions', fasts);
	// Rows without an order come as the plan reads them: give both databases the same
	// physical order and the same statistics.
	for (const table of ['food_entries', 'foods', 'recipes', 'recipe_ingredients']) {
		await t.sql(`cluster ${table} using ${table}_pkey`);
		await t.sql(`analyze ${table}`);
	}
	return {
		foods: foods.map((f) => f.id),
		recipes: recipes.map((f) => f.id),
		supplements: supplements.map((s) => s.id),
		meals
	};
};
