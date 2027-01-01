import { insert } from '../lib/diary';
import { mcp } from '../lib/mcp';
import { scenario, type Scenario, type User } from '../lib/scenario';

const DAY = '2026-03-03';
const NOBODY = '00000000-0000-4000-8000-000000000000';

// Rows written by one statement share their time and are ordered by their random
// ids, so the lists are compared with the items of a department sorted.
const sorted = {
	compare: (ts: { text: string }, go: { text: string }) => {
		const read = (text: string) => {
			const data = JSON.parse(text.split('data: ')[1]).result.structuredContent;
			for (const department of data?.departments ?? []) {
				for (const item of department.items) delete item.id;
				department.items.sort((a: unknown, b: unknown) =>
					JSON.stringify(a) < JSON.stringify(b) ? -1 : 1
				);
			}
			return JSON.stringify(data) ?? text.split('data: ')[1].replace(/"id":\d+/, '');
		};
		const [a, b] = [read(ts.text), read(go.text)];
		return a === b ? [] : [`lists differ:\n    ts ${a}\n    go ${b}`];
	}
};

const connected = async (t: Scenario, user: User) => {
	const client = mcp(t, user);
	await client.initialize();
	return client;
};

scenario('planner: the week as it is planned', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const bare = await connected(t, empty);
	await client.call('get_meal_plan', { from: DAY });
	await client.call('get_meal_plan', { to: DAY });
	await client.call('get_meal_plan', { from: '2026-03-01', to: '2026-03-04' });
	await client.call('get_meal_plan', { from: '2026-02-25', to: '2026-03-20' });
	await client.call('get_meal_plan', { from: '2026-03-20', to: '2026-03-01' });
	await client.call('get_meal_plan', { from: '2025-01-01', to: '2026-03-01' });
	await client.call('get_meal_plan', { from: '1899-12-31', to: '1900-01-01' });
	await client.call('get_meal_plan', { from: 'x' });
	await client.call('get_meal_plan', { to: 'x' });
	await client.call('get_meal_plan', { from: 'x', to: DAY });
	await client.call('get_meal_plan', { from: DAY, to: 'x' });
	await client.call('get_meal_plan', { from: '2026-02-30' });
	await client.call('get_meal_plan', {});
	await bare.call('get_meal_plan', {});
	await bare.call('get_meal_plan', { from: DAY });
});

scenario('planner: planning, changing and dropping meals', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const client = await connected(t, user);
	const { ids } = user;
	const meal = { date: '2026-04-01', mealType: 'dinner' };
	// Meals of one call can share their millisecond and are then ordered by their
	// random ids, so each has a day of its own.
	const planned = await client.call('plan_meals', {
		meals: [
			{ ...meal, recipeId: ids.recipeFull, servings: 1.25, people: 2, cookedServings: 6 },
			{ date: '2026-04-02', mealType: 'Brunch', foodId: ids.foodUnicode },
			{ date: '2026-04-03', mealType: 'Lunch', quickName: ' Pizza ', quickCalories: 700.25 },
			{ date: '2026-04-04', mealType: 'Snacks', quickName: 'Resten' }
		]
	});
	const cook = planned.ref('meals.0.id');
	const pizza = planned.ref('meals.2.id');
	await client.call('plan_meals', {
		meals: [
			{ date: '2026-04-04', mealType: 'Lunch', recipeId: ids.recipeFull, leftoverOfId: cook },
			{ date: '2026-04-05', mealType: 'Dinner', recipeId: ids.recipeHalf, leftoverOfId: cook },
			{ date: '2026-04-06', mealType: 'Dinner', quickName: 'Pizza', leftoverOfId: pizza },
			{ date: '2026-04-07', mealType: 'Lunch', quickName: 'Sushi', leftoverOfId: pizza }
		]
	});
	await client.call('plan_meals', {
		meals: [
			{ ...meal, foodId: ids.foodFull },
			{ date: '2026-04-02', mealType: 'Zvieri', foodId: ids.foodFull }
		]
	});
	await client.call('plan_meals', {
		meals: [
			{ ...meal, date: '2026-04-03', recipeId: ids.recipeFull, leftoverOfId: ids.plannedLeftover }
		]
	});
	await client.call('plan_meals', { meals: [{ ...meal, foodId: other.ids.foodFull }] });
	await client.call('plan_meals', { meals: [{ ...meal, recipeId: NOBODY }] });
	await client.call('plan_meals', {
		meals: [{ ...meal, foodId: ids.foodFull, leftoverOfId: NOBODY }]
	});
	await client.call('plan_meals', {
		meals: [{ ...meal, foodId: ids.foodFull, leftoverOfId: other.ids.plannedFood }]
	});
	await client.call('plan_meals', { meals: [{ ...meal }] });
	await client.call('plan_meals', { meals: [{ ...meal, foodId: ids.foodFull, quickName: 'x' }] });
	await client.call('plan_meals', { meals: [{ ...meal, date: 'x', quickName: 'x' }] });
	await client.call('plan_meals', { meals: [{ ...meal, quickName: 'x', people: 1.5 }] });
	await client.call('get_meal_plan', { from: '2026-04-01' });

	await client.call('update_planned_meal', { id: cook });
	await client.call('update_planned_meal', { id: cook, servings: 2, date: '2026-04-04' });
	await client.call('update_planned_meal', { id: cook, leftoverOfId: cook });
	await client.call('update_planned_meal', { id: cook, leftoverOfId: NOBODY });
	await client.call('update_planned_meal', { id: cook, leftoverOfId: other.ids.plannedCook });
	await client.call('update_planned_meal', { id: cook, leftoverOfId: null, cookedServings: null });
	await client.call('update_planned_meal', { id: cook, foodId: ids.foodFull });
	await client.call('update_planned_meal', { id: pizza, quickName: 'Pizza Margherita' });
	await client.call('update_planned_meal', { id: pizza, quickCalories: null });
	await client.call('update_planned_meal', { id: pizza, recipeId: ids.recipeHalf });
	await client.call('update_planned_meal', { id: pizza, mealType: 'Zvieri' });
	await client.call('update_planned_meal', { id: pizza, foodId: other.ids.foodFull });
	await client.call('update_planned_meal', { id: pizza, foodId: ids.foodFull, recipeId: NOBODY });
	await client.call('update_planned_meal', { id: pizza, date: 'x' });
	await client.call('update_planned_meal', { id: NOBODY, servings: 1 });
	await client.call('update_planned_meal', { id: other.ids.plannedCook, servings: 1 });
	await client.call('update_planned_meal', {
		id: ids.plannedLeftover,
		leftoverOfId: ids.plannedCook,
		servings: 3
	});
	await client.call('update_planned_meal', {
		id: ids.plannedQuick,
		leftoverOfId: ids.plannedCook
	});
	await client.call('update_planned_meal', { id: ids.plannedLogged, servings: 4 });
	await client.call('get_meal_plan', { from: '2026-04-01' });
	await client.call('get_meal_plan', { from: DAY });

	await client.call('delete_planned_meal', { id: cook });
	await client.call('delete_planned_meal', { id: cook });
	await client.call('delete_planned_meal', { id: other.ids.plannedCook });
	await client.call('delete_planned_meal', { id: ids.plannedLogged });
	await client.call('get_meal_plan', { from: '2026-04-01' });
});

scenario('planner: the shopping list by hand', async (t) => {
	const user = await t.user();
	const other = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const bare = await connected(t, empty);
	const { ids } = user;
	await client.call('get_shopping_list');
	await bare.call('get_shopping_list');
	const added = await client.call('add_shopping_items', { items: ['2 x 450 g Chili sin Carne'] });
	for (const text of [
		'1,5 l Milch',
		'  3 Bananen 🍌 ',
		'Olivenöl',
		'500g Mehl',
		'2× Brot',
		'0 g Nichts',
		'12.5 dl Rahm'
	]) {
		await client.call('add_shopping_items', { items: [text] });
	}
	await client.call('add_shopping_items', { items: ['Zwiebeln', 'Eier', '6 Eier'] });
	await client.call('add_shopping_items', { items: ['   '] });
	await client.call('add_shopping_items', { items: ['x'.repeat(201)] });
	await client.call('add_shopping_items', { items: ['9999 kg Reis'] });
	await client.call('add_shopping_items', { items: ['ä'.repeat(200)] });
	await bare.call('add_shopping_items', { items: ['Salz', 'Salz'] });
	await client.call('get_shopping_list', {}, sorted);
	await bare.call('get_shopping_list', {}, sorted);

	const id = added.ref('items.0.id');
	await client.call('update_shopping_item', { id });
	await client.call('update_shopping_item', { id, checked: true });
	await client.call('update_shopping_item', { id, category: 'frozen' });
	await client.call('update_shopping_item', { id, category: ' drinks ', name: 'Chili' });
	await client.call('update_shopping_item', { id, name: ' Chili con Carne ' });
	await client.call('update_shopping_item', { id, amount: null, unit: null, count: null });
	await client.call('update_shopping_item', { id, amount: 2, unit: 'ml', count: 3 });
	await client.call('update_shopping_item', { id, category: '  ' });
	await client.call('update_shopping_item', { id, category: 'nonsense' });
	await client.call('update_shopping_item', { id, name: '' });
	await client.call('update_shopping_item', { id, amount: -1 });
	await client.call('update_shopping_item', { id: ids.shoppingPlanned, name: ' Sauerrahm ' });
	await client.call('update_shopping_item', { id: ids.shoppingPlanned, category: 'dairy' });
	await client.call('update_shopping_item', { id: ids.shoppingOrder, category: 'order:hof' });
	await client.call('update_shopping_item', { id: NOBODY, checked: true });
	await client.call('update_shopping_item', { id: other.ids.shoppingOwn, checked: true });
	await client.call('get_shopping_list', {}, sorted);
	await client.call('delete_shopping_item', { id });
	await client.call('delete_shopping_item', { id });
	await client.call('delete_shopping_item', { id: other.ids.shoppingOwn });
});

scenario('planner: building the shopping list from the plan', async (t) => {
	const user = await t.user();
	const empty = await t.user({ empty: true });
	const client = await connected(t, user);
	const bare = await connected(t, empty);
	const { ids } = user;
	const range = { from: '2026-03-03', to: '2026-03-08' };
	await client.call('create_shopping_list', range, sorted);
	await client.call('create_shopping_list', range, sorted);
	await client.call('get_shopping_list', {}, sorted);
	// Two rows of one thing, as two devices make them, and a ticked one.
	const row = {
		user_id: user.id,
		name: 'Skyr Natur',
		key: 'skyr natur',
		amount: 100,
		unit: 'g',
		category: 'chilled',
		from_plan: true,
		uses: []
	};
	await insert(t, 'shopping_items', [
		{ ...row, id: t.id('a'), created_at: '2026-03-01T00:00:00Z', updated_at: '2026-03-01Z' },
		{
			...row,
			id: t.id('b'),
			key: 'gone',
			name: 'gone',
			checked: true,
			created_at: '2026-03-01T00:00:01Z',
			updated_at: '2026-03-01Z'
		}
	]);
	await client.call('create_shopping_list', range, sorted);
	await client.call('plan_meals', {
		meals: [
			{ date: '2026-03-05', mealType: 'Lunch', foodId: ids.foodUnicode, servings: 3, people: 4 },
			{ date: '2026-03-05', mealType: 'Dinner', recipeId: ids.recipeHalf, cookedServings: 5 },
			{ date: '2026-03-06', mealType: 'Dinner', foodId: ids.foodMax, servings: 1000 },
			{ date: '2026-03-06', mealType: 'Lunch', quickName: 'Fondue' }
		]
	});
	await client.call('create_shopping_list', range, sorted);
	await client.call('get_shopping_list', {}, sorted);
	await client.call('create_shopping_list', { from: '2026-04-01', to: '2026-04-07' }, sorted);
	// The leftovers of the period's dish are eaten after it.
	await client.call('create_shopping_list', { from: '2026-03-03', to: '2026-03-03' }, sorted);
	await client.call('update_shopping_item', {
		id: ids.shoppingPlanned,
		category: 'frozen',
		name: 'Sauerrahm'
	});
	const own = await client.call('add_shopping_items', { items: ['200 g Skyr Natur'] });
	await client.call('update_shopping_item', { id: own.ref('items.0.id'), category: 'bakery' });
	await client.call('create_shopping_list', range, sorted);
	await client.call('create_shopping_list', { from: '2026-03-04' }, sorted);
	await client.call('create_shopping_list', { to: '2999-01-01' }, sorted);
	await client.call('create_shopping_list', { from: '2026-03-08', to: '2026-03-01' }, sorted);
	await client.call('create_shopping_list', { from: 'x' }, sorted);
	await client.call('create_shopping_list', { from: 'x', to: '2026-03-08' }, sorted);
	await client.call('create_shopping_list', {}, sorted);
	await bare.call('create_shopping_list', {}, sorted);
});
