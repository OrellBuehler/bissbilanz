// Run from the repository root:
//   backend/tools/bun.sh --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/mealplan.ts
import planFixture from '../../../tests/fixtures/shared/meal-plan.json';
import listFixture from '../../../tests/fixtures/shared/shopping-list.json';
import { shiftDate } from '../../../src/lib/analytics/date-utils';
import * as match from '../../../src/lib/meal-plan/food-match';
import * as plan from '../../../src/lib/meal-plan/plan';
import * as shopping from '../../../src/lib/meal-plan/shopping';
import {
	DEPARTMENTS,
	ORDER_BRANDS,
	PANTRY_STAPLES,
	SHOPPING_GROUPS
} from '../../../src/lib/meal-plan/food-groups.generated';
import type { PlanFood, PlannedMeal, ShoppingPref } from '../../../src/lib/meal-plan/types';
import { randomizer, record, write } from './lib';

const r = randomizer(13);
const times = <T>(n: number, make: (i: number) => T) =>
	Array.from({ length: n }, (_, i) => make(i));
const some = <T>(min: number, max: number, make: (i: number) => T) =>
	times(min + r.int(max - min + 1), make);

const groups = [...SHOPPING_GROUPS, PANTRY_STAPLES];
const terms = groups.flatMap((g) => g.words);
const labels = groups.flatMap((g) => g.labels);
const extra = [
	'Apfel',
	'Bio',
	'Frisch',
	'Ürgemüse',
	'Chips',
	'Saft',
	'',
	'x',
	'2%',
	'Ä',
	'ÖL',
	'İstanbul',
	'ΟΔΟΣ'
];
const word = () =>
	r.pick([
		...terms.slice(0, 0),
		r.pick(terms).replace('=', ''),
		r.pick(terms).replace('=', ''),
		r.pick(extra)
	]);
const cased = (s: string) =>
	r.pick([s, s, s.toUpperCase(), s.charAt(0).toUpperCase() + s.slice(1), s.normalize('NFD')]);
const foodName = () =>
	cased(
		some(1, 3, () => word() + r.pick(['', '', 'n', 'en', 'sauce', 'xy'])).join(
			r.pick([' ', ' ', '-', ', ', '  ', '\u00a0', ''])
		)
	) + r.pick(['', '', '', ', roh', ', Raw', ' ']);
const swiss = ['Schweizer Nährwertdatenbank, BLV', 'Swiss Food Composition Database, FSVO'];
const brand = () =>
	r.pick([
		null,
		null,
		'',
		'M-Budget',
		'Coop',
		...swiss,
		...ORDER_BRANDS,
		cased(r.pick(ORDER_BRANDS)) + ' '
	]);
const someLabels = () => some(0, 2, () => cased(r.pick([r.pick(labels), 'other'])));
const food = (id: string): PlanFood => ({
	id,
	name: r.pick([foodName(), foodName(), 'Mehl', 'Milch', 'Salz', 'Karotten']),
	brand: brand(),
	servingSize: r.pick([100, 1, 450, 33.3, 0.25, 0, 2.5, 180]),
	servingUnit: r.pick(['g', 'g', 'ml', 'kg', 'l', 'cl', 'oz', 'lb', 'fl_oz', 'cup', 'tbsp', 'tsp']),
	labels: someLabels()
});
const category = () =>
	r.pick([...DEPARTMENTS, 'order:' + r.pick(ORDER_BRANDS), 'order:', 'order: ', 'sushi', '']);
const days = (from: string) => times(12, (i) => shiftDate(from, i - 2));

const world = () => {
	const from = shiftDate('2026-12-28', 7 * (r.int(5) - 2));
	const to = shiftDate(from, r.pick([0, 6, 13]));
	const foods = times(1 + r.int(8), (i) => food(`f${i}`));
	const recipes = some(0, 3, (i) => ({
		id: `r${i}`,
		name: r.pick(['Curry', 'Chili', 'Suppe']),
		totalServings: r.pick([4, 1, 3, 0, 2.5]),
		ingredients: some(0, 5, () => {
			const of = r.pick([...foods, { id: 'gone', servingUnit: 'g' }]);
			return {
				foodId: of.id,
				quantity: r.pick([200, 0.5, 1, 33.33, 0, 1.5]),
				servingUnit: r.pick([of.servingUnit, 'g', 'ml', 'tbsp'])
			};
		})
	}));
	const meals: PlannedMeal[] = [];
	for (let i = 0, n = r.int(10); i < n; i++) {
		const cooked = meals.filter((m) => m.leftoverOfId === null);
		const leftover = cooked.length > 0 && r.chance(0.2) ? r.pick(cooked) : null;
		const kind = r.pick(['food', 'food', 'recipe', 'recipe', 'quick']);
		const known = () => r.pick([null, 0, 410.4, 33.33, 520, 0.05]);
		meals.push({
			id: `m${i}`,
			date: r.pick(days(from)),
			mealType: r.pick(['Breakfast', 'Dinner']),
			foodId: leftover
				? leftover.foodId
				: kind === 'food'
					? r.pick([...foods.map((f) => f.id), 'gone'])
					: null,
			recipeId: leftover
				? leftover.recipeId
				: kind === 'recipe'
					? r.pick([...recipes.map((x) => x.id), 'gone'])
					: null,
			servings: r.pick([1, 1, 2, 0.5, 1.3, 0.33]),
			people: r.pick([1, 1, 2, 3]),
			cookedServings: leftover ? null : r.pick([null, null, 4, 1.5, 0, 7.77]),
			leftoverOfId: leftover ? leftover.id : null,
			quickName: kind === 'quick' ? 'Takeaway' : null,
			quickCalories: kind === 'quick' ? r.pick([null, 0, 600]) : null,
			quickProtein: kind === 'quick' ? r.pick([null, 20]) : null,
			quickCarbs: null,
			quickFat: null,
			quickFiber: null,
			name: 'x',
			calories: known(),
			protein: known(),
			carbs: known(),
			fat: known(),
			fiber: known(),
			logged: r.chance(0.1)
		});
	}
	const keys = () =>
		r.pick([
			match.nameKey(match.shoppingName(r.pick(foods))),
			match.brandKey(r.pick(foods).brand ?? 'coop')
		]);
	const prefs: ShoppingPref[] = some(0, 4, () => ({
		key: keys(),
		name: r.pick([null, null, 'Rüebli', '']),
		category: r.pick([null, category()]),
		pantry: r.pick([null, null, true, false])
	}));
	return { from, to, meals, foods, recipes, prefs };
};

/** A list as a device would hold it: what was built for another state of the plan. */
const rebuild = () => {
	const before = world();
	const built = shopping.rebuildShoppingList({
		...before,
		today: before.from,
		items: [],
		ids: times(40, (i) => `i${i}`)
	}).create;
	const after = {
		...before,
		from: shiftDate(before.from, r.pick([0, 0, 0, 3, 7])),
		meals: before.meals
			.filter(() => r.chance(0.85))
			.map((meal) =>
				r.chance(0.25)
					? { ...meal, servings: r.pick([1, 2, 5]), date: r.pick(days(before.from)) }
					: meal
			)
	};
	after.to = shiftDate(after.from, r.pick([6, 13, 2]));
	const items = built.map((item) => ({ ...item, checked: r.chance(0.35) }));
	for (const item of [...items]) {
		if (r.chance(0.15)) items.push({ ...item, id: `${item.id}-dup`, checked: r.chance(0.3) });
		if (r.chance(0.05)) items.push({ ...item, id: `${item.id}-own`, fromPlan: false });
	}
	return {
		...after,
		today: shiftDate(after.from, r.pick([0, -3, 3, 10])),
		items: r.chance(0.3) ? items.reverse() : items,
		ids: times(40, (i) => `n${i}`)
	};
};

const texts = () =>
	r.pick([
		'',
		' ',
		'500 g Mehl',
		'1,5 l Milch',
		'2.25 kg x',
		'3x Milch',
		'3 x Milch',
		'3× Eier',
		'2 Zitronen',
		'2Zitronen',
		'12345 g x',
		'0 g Salz',
		'5 dl Rahm',
		'200 G Butter',
		'200g Butter',
		'1 L  Saft',
		'4 xylitol',
		'100 gramm Mehl',
		'1.234 g a',
		'2 g',
		'7 \u212Ag Mehl',
		'½ Zitrone',
		'2 x',
		'x 2',
		`${r.int(2000)} ${r.pick(['g', 'ml', 'kg', 'x', ''])} ${word()}`,
		`${r.int(30)}${r.pick([',', '.'])}${r.int(100)}${r.pick(['', ' '])}${r.pick(['g', 'dl', 'l', '×'])} ${word()}`,
		foodName()
	]);

// The items go to the database field by field, so the order of their keys, which
// the original takes from its spreads, is not kept.
const ordered = ({
	id,
	name,
	key,
	amount,
	unit,
	count,
	category,
	fromPlan,
	uses,
	checked
}: any) => ({
	id,
	name,
	key,
	amount,
	unit,
	count,
	category,
	fromPlan,
	uses,
	checked
});
const rebuilt = (input: Parameters<typeof shopping.rebuildShoppingList>[0]) => {
	const changes = shopping.rebuildShoppingList(input);
	return { ...changes, create: changes.create.map(ordered), update: changes.update.map(ordered) };
};
const own = (text: string, id: string, prefs: ShoppingPref[]) => {
	const item = shopping.ownShoppingItem(text, id, prefs);
	return item && ordered(item);
};

const w = planFixture as any;
const s = listFixture as any;

const skyr: PlanFood = {
	id: 'f',
	name: 'Skyr',
	brand: null,
	servingSize: 180,
	servingUnit: 'g',
	labels: []
};
const twice = (first: number, second: number) => ({
	from: '2026-12-28',
	to: '2027-01-03',
	foods: [skyr],
	recipes: [],
	prefs: [],
	meals: [first, second].map((servings, i) => ({
		id: `m${i}`,
		date: '2026-12-28',
		mealType: 'Dinner',
		foodId: 'f',
		recipeId: null,
		servings,
		people: 1,
		cookedServings: null,
		leftoverOfId: null,
		logged: false,
		name: 'Skyr'
	})) as PlannedMeal[]
});
/** The meal is bigger now than what was ticked off for it. */
const more = (had: number, servings: number) => ({
	...twice(servings, 1),
	meals: twice(servings, 1).meals.slice(0, 1),
	today: '2026-12-28',
	ids: ['n0'],
	items: [
		{
			...shopping.rebuildShoppingList({
				...twice(had, 1),
				meals: twice(had, 1).meals.slice(0, 1),
				today: '2026-12-28',
				items: [],
				ids: ['i0']
			}).create[0],
			checked: true
		}
	]
});

write('mealplan', {
	weekStart: record(
		plan.weekStart,
		times(150, (i) => [shiftDate('2024-12-20', i * 7 + r.int(9))] as [string])
	),
	isoWeek: record(plan.isoWeek, [
		...w.calendar.map((c: any) => [c.date] as [string]),
		...times(150, (i) => [shiftDate('2019-12-25', i * 17)] as [string])
	]),
	week: record(plan.planWeek, [
		...w.weeks.map((c: any) => [c.meals, c.date] as [PlannedMeal[], string]),
		...times(60, () => {
			const made = world();
			return [made.meals, made.from] as [PlannedMeal[], string];
		})
	]),
	cooked: record(
		(meals: PlannedMeal[]) =>
			meals.map((m) => [plan.eatenServings(meals, m), plan.leftoverRest(meals, m)]),
		[
			...w.leftovers.map((c: any) => [c.meals] as [PlannedMeal[]]),
			...times(60, () => [world().meals] as [PlannedMeal[]])
		]
	),
	words: record(
		(name: string, brandName: string | null, list: string[]) => {
			const of = { name, brand: brandName, labels: list };
			const shoppingName = match.shoppingName(of);
			return [
				match.normalizeText(name),
				shoppingName,
				match.departmentOf(of),
				match.isPantryStaple(of)
			];
		},
		[
			...s.departments.map((c: any) => [c.name, null, c.labels] as [string, null, string[]]),
			...terms.map((term: string) => [term.replace('=', ''), null, []] as [string, null, string[]]),
			...times(500, () => [foodName(), brand(), someLabels()] as [string, string | null, string[]])
		]
	),
	category: record(
		(of: PlanFood, prefs: ShoppingPref[]) => {
			const map = new Map(prefs.map((p) => [p.key, p]));
			const found = match.shoppingCategory(of, map);
			return [found, match.knownCategory(found), match.orderBrand(found)];
		},
		times(300, () => {
			const of = food('f');
			const prefs = some(0, 2, () => ({
				key: r.pick([match.nameKey(match.shoppingName(of)), match.brandKey(of.brand ?? '')]),
				name: null,
				category: r.pick([null, category()]),
				pantry: null
			}));
			return [of, prefs] as [PlanFood, ShoppingPref[]];
		})
	),
	known: record(
		(c: string) => [match.knownCategory(c), match.orderBrand(c)],
		times(60, () => [category()] as [string])
	),
	needs: record(shopping.shoppingNeeds, [
		...s.needs.map((c: any) => [c.input] as [any]),
		[twice(1, 2)],
		[twice(1, 0.5)],
		...times(120, () => [world()] as [any])
	]),
	rebuild: record(rebuilt, [
		...s.rebuilds.map((c: any) => [c.input] as [any]),
		[more(1, 3)],
		[more(1, 2.5)],
		...times(150, () => [rebuild()] as [any])
	]),
	groups: record(shopping.groupShoppingItems, [
		...s.groups.map((c: any) => [c.items] as [any]),
		...times(
			40,
			() =>
				[
					some(0, 12, (i) => ({
						id: `${i}`,
						name: 'x',
						key: 'x',
						amount: null,
						unit: null,
						count: null,
						category: category(),
						fromPlan: false,
						uses: [],
						checked: false
					}))
				] as [any]
		)
	]),
	parse: record(shopping.parseShoppingText, [
		...s.parse.map((c: any) => [c.text] as [string]),
		...times(500, () => [texts()] as [string])
	]),
	own: record(
		own,
		times(
			100,
			() =>
				[
					texts(),
					'id',
					r.chance(0.5)
						? []
						: [{ key: match.nameKey('Mehl'), name: null, category: 'frozen', pantry: null }]
				] as [string, string, ShoppingPref[]]
		)
	)
});
