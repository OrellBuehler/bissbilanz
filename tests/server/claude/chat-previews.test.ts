import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../../helpers/mock-db';

const { db, queueResults, setResult, reset } = createMockDB();

vi.mock('$lib/server/db', () => ({ getDB: () => db }));

const { buildActionPreview, describeValue } = await import('$lib/server/claude/chat/previews');

const ID = '6f1c0f0e-0c1e-4a52-9d4e-6f4d2a0a7a01';
const OTHER = '0b0f6d9e-7b6e-4b61-9d52-3a1d1f6c9b02';
const context = (locale: 'en' | 'de' = 'en') => ({
	userId: 'u',
	locale,
	today: async () => '2026-11-19'
});
const preview = (name: string, input: Record<string, unknown>, locale: 'en' | 'de' = 'en') =>
	buildActionPreview(name, input, context(locale));

beforeEach(() => reset());

describe('confirmation previews', () => {
	test('delete_entry names the entry, its meal, day and calories and pins the date', async () => {
		queueResults([
			[
				{
					name: 'Greek yogurt',
					date: '2026-11-18',
					mealType: 'Breakfast',
					servings: 2,
					calories: 120
				}
			]
		]);
		expect(await preview('delete_entry', { entryId: ID })).toEqual({
			input: { entryId: ID, date: '2026-11-18' },
			preview: {
				summary: 'Delete “Greek yogurt” from Breakfast on 18 Nov 2026',
				details: ['2 servings · 120 kcal']
			}
		});
		queueResults([
			[{ name: 'Lasagne', date: '2026-11-18', mealType: 'Dinner', servings: 1, calories: null }]
		]);
		expect(await preview('delete_entry', { entryId: ID, date: '2026-11-01' }, 'de')).toEqual({
			input: { entryId: ID, date: '2026-11-18' },
			preview: { summary: '„Lasagne“ aus Dinner am 18.11.2026 löschen', details: [] }
		});
		queueResults([[]]);
		expect(await preview('delete_entry', { entryId: ID })).toEqual({ error: 'Entry not found' });
		expect(await preview('delete_entry', { entryId: 'nope' })).toMatchObject({
			error: expect.stringContaining('Invalid arguments: entryId')
		});
		expect(await preview('delete_entry', { entryId: ID, extra: 1 })).toMatchObject({
			error: expect.stringContaining('Invalid arguments')
		});
	});

	test('copy_entries resolves the target day once, when the card is built', async () => {
		queueResults([
			[
				{ name: 'Oats', mealType: 'Breakfast' },
				{ name: 'Apple', mealType: 'Snacks' }
			]
		]);
		expect(await preview('copy_entries', { fromDate: '2026-11-18' })).toEqual({
			input: { fromDate: '2026-11-18', toDate: '2026-11-19' },
			preview: {
				summary: 'Copy 2 entries from 18 Nov 2026 to 19 Nov 2026',
				details: ['Oats (Breakfast)', 'Apple (Snacks)']
			}
		});
		queueResults([[]]);
		expect(await preview('copy_entries', { fromDate: '2026-11-18', toDate: '2026-11-20' })).toEqual(
			{
				error: 'There are no entries on 2026-11-18 to copy'
			}
		);
		expect(await preview('copy_entries', { fromDate: 'yesterday' })).toHaveProperty('error');
	});

	test('delete_food and delete_recipe mention the entries a forced delete removes', async () => {
		queueResults([[{ name: 'Skyr', brand: 'Arla' }], [{ count: 3 }]]);
		expect(await preview('delete_food', { foodId: ID, force: true })).toEqual({
			input: { foodId: ID, force: true },
			preview: { summary: 'Delete the food “Skyr” and its 3 diary entries', details: ['Arla'] }
		});
		queueResults([[{ name: 'Skyr', brand: null }]]);
		expect(await preview('delete_food', { foodId: ID })).toEqual({
			input: { foodId: ID },
			preview: { summary: 'Delete the food “Skyr”', details: [] }
		});
		queueResults([[]]);
		expect(await preview('delete_food', { foodId: ID })).toEqual({ error: 'Food not found' });

		queueResults([[{ name: 'Chili' }], [{ count: 2 }]]);
		expect(await preview('delete_recipe', { recipeId: ID, force: true })).toMatchObject({
			preview: { summary: 'Delete the recipe “Chili” and its 2 diary entries', details: [] }
		});
		queueResults([[{ name: 'Chili' }], [{ count: 0 }]]);
		expect(await preview('delete_recipe', { recipeId: ID, force: true }, 'de')).toMatchObject({
			preview: { summary: 'Rezept „Chili“ löschen', details: [] }
		});
		queueResults([[]]);
		expect(await preview('delete_recipe', { recipeId: ID })).toEqual({ error: 'Recipe not found' });
		expect(await preview('delete_recipe', {})).toHaveProperty('error');
		expect(await preview('delete_food', {})).toHaveProperty('error');
	});

	test('merge_foods shows the keeper, the merged foods and every override', async () => {
		queueResults([
			[
				{ id: ID, name: 'Greek yogurt' },
				{ id: OTHER, name: 'Greek Yoghurt 0%' }
			]
		]);
		const overrides = { name: 'Skyr', calories: 63, servingUnit: 'g' };
		expect(
			await preview('merge_foods', { keeperId: ID, sourceIds: [OTHER, ID], overrides })
		).toEqual({
			input: { keeperId: ID, sourceIds: [OTHER, ID], overrides },
			preview: {
				summary: 'Merge 2 foods into “Greek yogurt”',
				details: [
					'Merged food: name becomes Skyr',
					'Merged food: calories becomes 63',
					'Merged food: servingUnit becomes g',
					'“Greek Yoghurt 0%” is merged in and then deleted'
				]
			}
		});
		queueResults([[{ id: ID, name: 'Greek yogurt' }]]);
		expect(await preview('merge_foods', { keeperId: ID, sourceIds: [OTHER] })).toEqual({
			error: 'Food not found'
		});
		expect(await preview('merge_foods', { keeperId: ID, sourceIds: [] })).toHaveProperty('error');
	});

	test('supplements, weight, sleep and day details', async () => {
		queueResults([[{ name: 'Vitamin D' }]]);
		expect(await preview('delete_supplement', { supplementId: ID })).toEqual({
			input: { supplementId: ID },
			preview: { summary: 'Delete the supplement “Vitamin D”', details: [] }
		});
		queueResults([[]]);
		expect(await preview('delete_supplement', { supplementId: ID })).toEqual({
			error: 'Supplement not found'
		});
		queueResults([[{ name: 'Zinc' }]]);
		expect(await preview('unlog_supplement', { supplementId: ID })).toEqual({
			input: { supplementId: ID, date: '2026-11-19' },
			preview: { summary: 'Mark “Zinc” as not taken on 19 Nov 2026', details: [] }
		});
		queueResults([[]]);
		expect(await preview('unlog_supplement', { supplementId: ID, date: '2026-11-01' })).toEqual({
			error: 'Supplement not found'
		});
		expect(await preview('unlog_supplement', {})).toHaveProperty('error');
		expect(await preview('delete_supplement', {})).toHaveProperty('error');

		queueResults([[{ weightKg: 72.35, date: '2026-11-17' }]]);
		expect(await preview('delete_weight', { weightId: ID }, 'de')).toEqual({
			input: { weightId: ID },
			preview: { summary: 'Gewichtseintrag vom 17.11.2026 (72.4 kg) löschen', details: [] }
		});
		queueResults([[]]);
		expect(await preview('delete_weight', { weightId: ID })).toEqual({
			error: 'Weight entry not found'
		});
		expect(await preview('delete_weight', {})).toHaveProperty('error');

		queueResults([[{ date: '2026-11-18', minutes: 445 }]]);
		expect(await preview('delete_sleep', { id: ID })).toEqual({
			input: { id: ID },
			preview: { summary: 'Delete the sleep entry of 18 Nov 2026', details: ['7 h 25 min'] }
		});
		queueResults([[]]);
		expect(await preview('delete_sleep', { id: ID })).toEqual({ error: 'Sleep entry not found' });
		expect(await preview('delete_sleep', { id: 'x' })).toHaveProperty('error');

		expect(await preview('delete_day_properties', { date: '2026-11-18' })).toEqual({
			input: { date: '2026-11-18' },
			preview: { summary: 'Clear water, activity, fasting and notes of 18 Nov 2026', details: [] }
		});
		expect(await preview('delete_day_properties', {})).toHaveProperty('error');
	});

	test('delete_fast names its start in the user’s time zone, its length and target', async () => {
		queueResults([
			[
				{
					startedAt: new Date('2026-11-18T19:00:00Z'),
					endedAt: new Date('2026-11-19T11:30:00Z'),
					targetHours: 16,
					timeZone: 'Europe/Zurich'
				}
			]
		]);
		expect(await preview('delete_fast', { fastId: ID })).toEqual({
			input: { fastId: ID },
			preview: {
				summary: 'Delete the fast started 18 Nov 2026, 20:00',
				details: ['16 h 30 min, target 16 h']
			}
		});
		queueResults([
			[
				{
					startedAt: new Date('2026-11-18T19:00:00Z'),
					endedAt: new Date('2026-11-19T07:00:00Z'),
					targetHours: 14,
					timeZone: null
				}
			]
		]);
		expect(await preview('delete_fast', { fastId: ID }, 'de')).toEqual({
			input: { fastId: ID },
			preview: {
				summary: 'Fastenzeit vom 18.11.2026, 19:00 löschen',
				details: ['12 h 0 min, Ziel 14 h']
			}
		});
		queueResults([[]]);
		expect(await preview('delete_fast', { fastId: ID })).toEqual({ error: 'Fast not found' });
		expect(await preview('delete_fast', { fastId: ID, force: true })).toHaveProperty('error');
	});

	test('delete_reminder says what the reminder is for, when and on which days', async () => {
		queueResults([[{ kind: 'meal', mealType: 'Lunch', time: '12:00', weekdays: [5, 1, 3] }]]);
		expect(await preview('delete_reminder', { reminderId: ID })).toEqual({
			input: { reminderId: ID },
			preview: { summary: 'Delete the Lunch reminder at 12:00', details: ['Mon, Wed, Fri'] }
		});
		queueResults([
			[{ kind: 'weight', mealType: null, time: '07:30', weekdays: [0, 1, 2, 3, 4, 5, 6] }]
		]);
		expect(await preview('delete_reminder', { reminderId: ID }, 'de')).toEqual({
			input: { reminderId: ID },
			preview: { summary: 'Gewichtserinnerung um 07:30 löschen', details: ['Jeden Tag'] }
		});
		queueResults([[{ kind: 'sleep', mealType: null, time: '22:00', weekdays: [0] }]]);
		expect(await preview('delete_reminder', { reminderId: ID })).toMatchObject({
			preview: { summary: 'Delete the sleep reminder at 22:00', details: ['Sun'] }
		});
		queueResults([[]]);
		expect(await preview('delete_reminder', { reminderId: ID })).toEqual({
			error: 'Reminder not found'
		});
		expect(await preview('delete_reminder', {})).toHaveProperty('error');
	});

	test('delete_meal_type counts the entries and reminders that keep its name', async () => {
		queueResults([[{ name: 'Pre-workout' }], [{ count: 0 }], [{ count: 12 }], [{ count: 1 }]]);
		expect(await preview('delete_meal_type', { mealTypeId: ID })).toEqual({
			input: { mealTypeId: ID },
			preview: {
				summary: 'Delete the meal type “Pre-workout”',
				details: [
					'12 diary entries keep “Pre-workout” as their meal',
					'1 reminders for “Pre-workout” keep notifying'
				]
			}
		});
		queueResults([[{ name: 'Brunch' }], [{ count: 0 }], [{ count: 0 }], [{ count: 0 }]]);
		expect(await preview('delete_meal_type', { mealTypeId: ID }, 'de')).toEqual({
			input: { mealTypeId: ID },
			preview: { summary: 'Mahlzeitentyp „Brunch“ löschen', details: [] }
		});
		queueResults([[{ name: 'Brunch' }], [{ count: 1 }], [{ count: 0 }], [{ count: 0 }]]);
		expect(await preview('delete_meal_type', { mealTypeId: ID })).toEqual({
			error:
				'Meal type is used in favorites meal timeframes and cannot be deleted. Change favoriteMealTimeframes with update_preferences first.'
		});
		queueResults([[]]);
		expect(await preview('delete_meal_type', { mealTypeId: ID })).toEqual({
			error: 'Meal type not found'
		});
		expect(await preview('delete_meal_type', { mealTypeId: 'x' })).toHaveProperty('error');
	});

	test('update_preferences shows every setting as stored and the time windows it replaces', async () => {
		queueResults([
			[{ userId: 'u', waterGoalMl: 2500, showChartWidget: true, visibleNutrients: ['sodium'] }],
			[
				{ mealType: 'Breakfast', startMinute: 360, endMinute: 600 },
				{ mealType: 'Gym', startMinute: 690, endMinute: 840 }
			],
			[{ id: ID, name: 'Gym' }]
		]);
		expect(
			await preview('update_preferences', {
				waterGoalMl: null,
				showChartWidget: false,
				mealOrder: ['gym', 'breakfast', 'Gym'],
				favoriteMealTimeframes: [
					{ mealType: 'breakfast', startTime: '07:00', endTime: '09:30' },
					{ mealType: 'GYM', startTime: '17:00', endTime: '18:00' }
				]
			})
		).toEqual({
			input: {
				waterGoalMl: null,
				showChartWidget: false,
				mealOrder: ['Gym', 'Breakfast'],
				favoriteMealTimeframes: [
					{ mealType: 'Breakfast', customMealTypeId: null, startTime: '07:00', endTime: '09:30' },
					{ mealType: 'Gym', customMealTypeId: ID, startTime: '17:00', endTime: '18:00' }
				]
			},
			preview: {
				summary: 'Change your settings',
				details: [
					'waterGoalMl: back to the default (2,000)',
					'showChartWidget: true → false',
					'mealOrder: Gym, Breakfast',
					'Favourite time windows: the current 2 are replaced by these 2:',
					'1. Breakfast 07:00–09:30',
					'2. Gym 17:00–18:00',
					'Current windows, which are removed:',
					'1. Breakfast 06:00–10:00',
					'2. Gym 11:30–14:00'
				]
			}
		});
		queueResults([[], [], []]);
		expect(
			await preview(
				'update_preferences',
				{ favoriteMealTimeframes: [], startPage: 'favorites' },
				'de'
			)
		).toEqual({
			input: { favoriteMealTimeframes: [], startPage: 'favorites' },
			preview: {
				summary: 'Deine Einstellungen ändern',
				details: ['Favoriten-Zeitfenster: alle 0 werden entfernt', 'startPage: favorites']
			}
		});
		queueResults([[], [{ mealType: 'Brunch', startMinute: 600, endMinute: 660 }], []]);
		expect(await preview('update_preferences', { favoriteMealTimeframes: [] })).toMatchObject({
			preview: {
				details: [
					'Favourite time windows: all 1 are removed',
					'Current windows, which are removed:',
					'1. Brunch 10:00–11:00'
				]
			}
		});
		queueResults([[], [], []]);
		expect(await preview('update_preferences', { favoriteMealTimeframes: 'all' })).toMatchObject({
			preview: { details: ['favoriteMealTimeframes: all'] }
		});
	});

	test('update_preferences names the nutrients and insights a replaced list removes', async () => {
		queueResults([
			[
				{ userId: 'u', visibleNutrients: ['sodium', 'sugar'], pinnedInsights: ['tef', 'dii-score'] }
			],
			[],
			[]
		]);
		expect(
			await preview('update_preferences', {
				visibleNutrients: ['sugar', 'iron', 'iron'],
				pinnedInsights: ['tef', 'dii-score']
			})
		).toEqual({
			input: { visibleNutrients: ['sugar', 'iron'], pinnedInsights: ['tef', 'dii-score'] },
			preview: {
				summary: 'Change your settings',
				details: [
					'visibleNutrients: sugar, iron',
					'visibleNutrients: removes sodium',
					'pinnedInsights: tef, dii-score'
				]
			}
		});
		queueResults([[], [], []]);
		const defaults = await preview('update_preferences', { visibleNutrients: ['iron'] }, 'de');
		expect(defaults).toMatchObject({
			preview: { details: ['visibleNutrients: iron', expect.any(String)] }
		});
		expect('preview' in defaults && defaults.preview.details[1]).toMatch(
			/^visibleNutrients: entfernt saturatedFat, .*, salt$/
		);
	});

	test('update_preferences names the custom reference values a replaced map removes', async () => {
		const row = { userId: 'u', customNutrientReferences: { iron: 18, zinc: 12 } };
		queueResults([[row], [], []]);
		expect(
			await preview('update_preferences', { customNutrientReferences: { iron: 20 } })
		).toMatchObject({
			preview: {
				details: ['customNutrientReferences: iron 20', 'customNutrientReferences: removes zinc']
			}
		});
		queueResults([[row], [], []]);
		expect(await preview('update_preferences', { customNutrientReferences: null })).toMatchObject({
			preview: { details: [expect.stringContaining('iron 18 zinc 12')] }
		});
		queueResults([[row], [], []]);
		expect(
			await preview('update_preferences', { customNutrientReferences: { iron: 18, zinc: 9 } })
		).toMatchObject({
			preview: { details: ['customNutrientReferences: iron 18 zinc 9'] }
		});
	});

	test('update_preferences refuses meals the card cannot place, before asking', async () => {
		queueResults([[], [], [{ id: ID, name: 'Gym' }]]);
		expect(await preview('update_preferences', { mealOrder: ['Elevenses'] })).toEqual({
			error: expect.stringContaining('Unknown meal type "Elevenses"')
		});
		queueResults([[], [], [{ id: ID, name: 'Gym' }]]);
		expect(
			await preview('update_preferences', {
				favoriteMealTimeframes: [
					{ mealType: 'Lunch', customMealTypeId: ID, startTime: '12:00', endTime: '13:00' }
				]
			})
		).toEqual({
			error: `mealType "Lunch" does not match customMealTypeId ${ID}, which is "Gym"`
		});
	});

	test('reads the lists an update_preferences call replaces, defaults without a row', async () => {
		const { loadPreferenceLists } = await import('$lib/server/claude/chat/previews');
		queueResults([
			[
				{
					visibleNutrients: ['iron'],
					pinnedInsights: ['tef'],
					customNutrientReferences: { iron: 18, zinc: 12 }
				}
			],
			[]
		]);
		expect(await loadPreferenceLists('u')).toEqual({
			visibleNutrients: ['iron'],
			pinnedInsights: ['tef'],
			customNutrientReferences: ['iron', 'zinc']
		});
		expect(await loadPreferenceLists('u')).toMatchObject({
			visibleNutrients: expect.arrayContaining(['sodium', 'vitaminC']),
			pinnedInsights: [],
			customNutrientReferences: []
		});
	});

	test('update_meal_type lists what a rename carries and what keeps the old name', async () => {
		queueResults([
			[{ name: 'Pre-workout', sortOrder: 3 }],
			[{ count: 2 }],
			[{ count: 1 }],
			[{ count: 1 }],
			[{ count: 12 }]
		]);
		expect(
			await preview('update_meal_type', { mealTypeId: ID, name: 'Pre-training', sortOrder: 5 })
		).toEqual({
			input: { mealTypeId: ID, name: 'Pre-training', sortOrder: 5 },
			preview: {
				summary: 'Change the meal type “Pre-workout”',
				details: [
					'name: Pre-workout → Pre-training',
					'sortOrder: 3 → 5',
					'2 meal reminders are renamed to “Pre-training”',
					'1 favourite time windows move to “Pre-training”',
					'“Pre-training” keeps the place of “Pre-workout” in the meal order',
					'12 diary entries keep “Pre-workout” as their meal'
				]
			}
		});
		queueResults([
			[{ name: 'Pre-workout', sortOrder: 3 }],
			[{ count: 0 }],
			[{ count: 0 }],
			[{ count: 0 }],
			[{ count: 0 }]
		]);
		expect(await preview('update_meal_type', { mealTypeId: ID, name: 'Gym' }, 'de')).toEqual({
			input: { mealTypeId: ID, name: 'Gym' },
			preview: {
				summary: 'Mahlzeitentyp „Pre-workout“ ändern',
				details: ['name: Pre-workout → Gym']
			}
		});
		queueResults([[{ name: 'Gym', sortOrder: 3 }]]);
		expect(await preview('update_meal_type', { mealTypeId: ID, sortOrder: 1 })).toMatchObject({
			preview: { details: ['sortOrder: 3 → 1'] }
		});
		queueResults([[]]);
		expect(await preview('update_meal_type', { mealTypeId: ID, name: 'Gym' })).toEqual({
			error: 'Meal type not found'
		});
		expect(await preview('update_meal_type', { mealTypeId: 'x' })).toEqual({
			error: 'Invalid arguments: mealTypeId: Invalid UUID'
		});
	});

	test('update_food lists every field in full, with the current value', async () => {
		const nutrients = Object.fromEntries(
			Array.from({ length: 24 }, (_, index) => [`nutrient${index}`, index + 0.125])
		);
		const ingredientsText = 'oats, '.repeat(400).trim();
		queueResults([
			[{ id: ID, name: 'Skyr', calories: 60, servingSize: 100, imageUrl: null }],
			[{ id: OTHER, name: 'Oats' }],
			[],
			[],
			[]
		]);
		const input = {
			foodId: ID,
			...nutrients,
			calories: 63,
			brand: null,
			labels: ['skyr'],
			ingredientsText
		};
		const built = await preview('update_food', input);
		expect(built).toMatchObject({ input, preview: { summary: 'Change the food “Skyr”' } });
		const details = (built as { preview: { details: string[] } }).preview.details;
		expect(details).toHaveLength(28);
		expect(details).toContain('calories: 60 → 63');
		expect(details).toContain('nutrient23: 23.125');
		expect(details).toContain('brand: —');
		expect(details).toContain('labels: skyr');
		expect(details).toContain(`ingredientsText: ${ingredientsText}`);
	});

	test('update_food says what happens to the photo', async () => {
		const card = async (current: string | null, next: string | null) => {
			reset();
			queueResults([[{ id: ID, name: 'Skyr', imageUrl: current }], [], [], [], []]);
			const built = await preview('update_food', { foodId: ID, imageUrl: next });
			return (built as { preview: { details: string[] } }).preview.details;
		};
		expect(await card('/uploads/a.webp', '/uploads/b.webp')).toEqual([
			'Photo: replaced, the current photo is deleted'
		]);
		expect(await card('/uploads/a.webp', null)).toEqual([
			'Photo: removed, the current photo is deleted'
		]);
		expect(await card(null, '/uploads/b.webp')).toEqual(['Photo: added']);
		expect(await card('/uploads/a.webp', '/uploads/a.webp')).toEqual(['Photo: unchanged']);
	});

	test('update_recipe lists every new ingredient and step and what is deleted', async () => {
		const ingredients = Array.from({ length: 12 }, (_, index) => ({
			foodId: OTHER,
			quantity: 10 + index,
			servingUnit: 'g'
		}));
		queueResults([
			[{ id: ID, name: 'Porridge', totalServings: 2, imageUrl: '/uploads/cover.webp' }],
			[{ count: 3 }],
			[{ imageUrl: '/uploads/s1.webp' }, { imageUrl: null }, { imageUrl: '/uploads/s3.webp' }],
			[{ id: OTHER, name: 'Oats' }],
			[{ id: ID, name: 'Porridge' }],
			[],
			[]
		]);
		const built = await preview('update_recipe', {
			recipeId: ID,
			totalServings: 3,
			imageUrl: null,
			ingredients,
			includeRecipes: [
				{ recipeId: ID, servings: 2 },
				{ recipeId: ID, grams: 150 },
				{ recipeId: ID }
			],
			steps: [{ text: 'Boil the oats' }, { text: 'Serve', imageUrl: '/uploads/s1.webp' }]
		});
		expect(built).toMatchObject({ preview: { summary: 'Change the recipe “Porridge”' } });
		expect((built as { preview: { details: string[] } }).preview.details).toEqual([
			'totalServings: 2 → 3',
			'Photo: removed, the current photo is deleted',
			'Ingredients: the current 3 are replaced by these 12:',
			...ingredients.map((item, index) => `${index + 1}. ${item.quantity} g “Oats”`),
			'Adds the ingredients of 3 recipes:',
			'1. 2 servings of “Porridge”',
			'2. 150 g of “Porridge”',
			'3. “Porridge”',
			'Steps: the current 3 are replaced by these 2:',
			'1. Boil the oats',
			'2. Serve (with photo)',
			'1 photos of the current steps are deleted'
		]);
	});

	test('update_recipe states that clearing the steps deletes them and their photos', async () => {
		queueResults([
			[{ id: ID, name: 'Porridge' }],
			[{ count: 0 }],
			[{ imageUrl: '/uploads/s1.webp' }, { imageUrl: null }],
			[{ id: ID, name: 'Porridge' }],
			[],
			[],
			[]
		]);
		expect(await preview('update_recipe', { recipeId: ID, steps: [] }, 'de')).toMatchObject({
			preview: {
				summary: 'Rezept „Porridge“ ändern',
				details: ['Schritte: alle 2 Schritte werden gelöscht, mit ihren 1 Fotos']
			}
		});
		reset();
		queueResults([[{ id: ID, name: 'Porridge' }], [{ count: 1 }], [], [], [], [], []]);
		expect(
			await preview('update_recipe', { recipeId: ID, steps: ['loose text'], ingredients: [] })
		).toMatchObject({
			preview: {
				details: [
					'Steps: the current 0 are replaced by these 1:',
					'1. loose text',
					'ingredients: cleared'
				]
			}
		});
	});

	test('update_supplement lists every ingredient, existing or new', async () => {
		queueResults([
			[{ id: ID, name: 'Multi', isActive: true }],
			[{ count: 2 }],
			[{ id: OTHER, name: 'Vitamin D' }],
			[],
			[],
			[]
		]);
		expect(
			await preview('update_supplement', {
				supplementId: ID,
				isActive: false,
				reminderTimes: ['08:00', '20:00'],
				ingredients: [
					{ foodId: OTHER, servings: 2 },
					{ food: { name: 'Zinc', ingredientsText: '10 mg', zinc: 10 } },
					{ foodId: OTHER, food: { name: 'Both' } }
				]
			})
		).toMatchObject({
			preview: {
				summary: 'Change the supplement “Multi”',
				details: [
					'isActive: true → false',
					'reminderTimes: 08:00, 20:00',
					'Ingredients: the current 2 are replaced by these 3:',
					'1. 2 × “Vitamin D”',
					'2. 1 × new food “Zinc”: ingredientsText 10 mg zinc 10',
					'3. “Vitamin D” food name Both'
				]
			}
		});
		reset();
		queueResults([[]]);
		expect(await preview('update_supplement', { supplementId: ID, ingredients: [] })).toEqual({
			error: 'Supplement not found'
		});
		expect(await preview('update_food', { foodId: 'x' })).toMatchObject({
			error: expect.stringContaining('foodId')
		});
	});

	test('update_supplement shows the schedule rule the supplement runs on now', async () => {
		queueResults([
			[
				{
					id: ID,
					name: 'Zinc',
					scheduleType: 'every_other_day',
					scheduleDays: null,
					scheduleRule: null
				}
			],
			[{ count: 0 }]
		]);
		expect(
			await preview('update_supplement', {
				supplementId: ID,
				scheduleRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH'
			})
		).toMatchObject({
			preview: {
				summary: 'Change the supplement “Zinc”',
				details: ['scheduleRule: FREQ=DAILY;INTERVAL=2 → FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH']
			}
		});
	});

	test('set_day_properties names each cleared field with what it held', async () => {
		queueResults([
			[
				{
					date: '2026-11-18',
					isFastingDay: true,
					notes: 'Ran 5 km',
					waterMl: 1500,
					activityCalories: null,
					activityNote: 'Run'
				}
			]
		]);
		expect(
			await preview('set_day_properties', {
				date: '2026-11-18',
				notes: null,
				waterMl: 2000,
				activityCalories: null,
				activityNote: '',
				isFastingDay: false
			})
		).toEqual({
			input: {
				date: '2026-11-18',
				notes: null,
				waterMl: 2000,
				activityCalories: null,
				activityNote: '',
				isFastingDay: false
			},
			preview: {
				summary: 'Change the day details of 18 Nov 2026',
				details: [
					'notes: cleared (was Ran 5 km)',
					'waterMl: 1,500 → 2,000',
					'activityCalories: —',
					'activityNote: cleared (was Run)',
					'isFastingDay: true → false'
				]
			}
		});
		queueResults([[]]);
		expect(
			await preview('set_day_properties', { date: '2026-11-18', notes: null }, 'de')
		).toMatchObject({
			preview: { summary: 'Tagesdetails vom 18.11.2026 ändern', details: ['notes: —'] }
		});
		expect(await preview('set_day_properties', { date: 'today' })).toEqual({
			error: 'Invalid arguments: date: Invalid date'
		});
	});

	test('set_food_labels and set_recipe_labels show the labels a clear removes', async () => {
		queueResults([
			[{ id: ID, name: 'Banana' }],
			[{ label: 'banana' }, { label: 'fruit' }],
			[],
			[],
			[],
			[]
		]);
		expect(await preview('set_food_labels', { foodId: ID, labels: [] })).toEqual({
			input: { foodId: ID, labels: [] },
			preview: {
				summary: 'Change the labels of the food “Banana”',
				details: ['labels: cleared (was banana, fruit)']
			}
		});
		reset();
		queueResults([[{ id: ID, name: 'Soup' }], [], [], [], [], []]);
		expect(await preview('set_recipe_labels', { recipeId: ID, labels: ['soup'] }, 'de')).toEqual({
			input: { recipeId: ID, labels: ['soup'] },
			preview: { summary: 'Labels des Rezepts „Soup“ ändern', details: ['labels: soup'] }
		});
		reset();
		queueResults([[]]);
		expect(await preview('set_food_labels', { foodId: ID, labels: [] })).toEqual({
			error: 'Food not found'
		});
		expect(await preview('set_recipe_labels', { recipeId: 'x', labels: [] })).toMatchObject({
			error: expect.stringContaining('recipeId')
		});
	});

	test('looks day details and labels up only for valid dates and ids', async () => {
		const { loadAssistantLabels, loadDayDetails } =
			await import('$lib/server/claude/chat/previews');
		setResult([{ label: 'should not be read' }]);
		expect(await loadDayDetails('u', 'today')).toBeNull();
		expect(await loadDayDetails('u', 7)).toBeNull();
		expect(await loadAssistantLabels('u', 'foods', 'x')).toEqual([]);
		expect(await loadAssistantLabels('u', 'recipes', undefined)).toEqual([]);
		reset();
		queueResults([[{ label: 'soup' }], []]);
		expect(await loadAssistantLabels('u', 'recipes', ID)).toEqual(['soup']);
		expect(await loadDayDetails('u', '2026-11-18')).toBeNull();
	});

	test('a cleared food field names what it held', async () => {
		queueResults([[{ id: ID, name: 'Skyr', brand: 'Arla', barcode: null }], [], [], [], []]);
		expect(await preview('update_food', { foodId: ID, brand: null, barcode: null })).toMatchObject({
			preview: { details: ['brand: cleared (was Arla)', 'barcode: —'] }
		});
	});

	test('a call that needs more than 200 lines goes back to the model to split', async () => {
		const overrides = Object.fromEntries(
			Array.from({ length: 200 }, (_, index) => [`field${index}`, index])
		);
		queueResults([
			[
				{ id: ID, name: 'Greek yogurt' },
				{ id: OTHER, name: 'Greek Yoghurt 0%' }
			]
		]);
		expect(await preview('merge_foods', { keeperId: ID, sourceIds: [OTHER], overrides })).toEqual({
			error:
				'This change needs 201 lines to show the user, more than the 200 a confirmation holds. Split it into smaller calls and confirm each one.'
		});
		reset();
		queueResults([
			[
				{ id: ID, name: 'Greek yogurt' },
				{ id: OTHER, name: 'Greek Yoghurt 0%' }
			]
		]);
		const fits = Object.fromEntries(Object.entries(overrides).slice(0, 199));
		const built = await preview('merge_foods', {
			keeperId: ID,
			sourceIds: [OTHER],
			overrides: fits
		});
		expect((built as { preview: { details: string[] } }).preview.details).toHaveLength(200);
	});

	test('any other write gets a generic card with every field', async () => {
		setResult([]);
		expect(
			await preview('log_food', { quickName: 'Pizza', quickCalories: 900, mealType: 'Dinner' })
		).toEqual({
			input: { quickName: 'Pizza', quickCalories: 900, mealType: 'Dinner' },
			preview: {
				summary: 'Allow: Logging food',
				details: ['quickName: Pizza', 'quickCalories: 900', 'mealType: Dinner']
			}
		});
		expect(await preview('update_goals', {})).toEqual({
			input: {},
			preview: { summary: 'Allow: Updating goals', details: [] }
		});
		setResult([]);
		expect(
			await preview('create_recipe', {
				name: 'Bowl',
				ingredients: [{ foodId: OTHER, quantity: 1, servingUnit: 'g' }, 'extra'],
				steps: []
			})
		).toMatchObject({
			preview: {
				details: [
					'name: Bowl',
					'ingredients (2):',
					`1. ${OTHER} quantity 1 servingUnit g`,
					'2. extra',
					'steps: cleared'
				]
			}
		});
	});

	test('describes values readably', () => {
		const names = new Map([[ID, 'Skyr']]);
		expect(describeValue(null, names, 'en')).toBe('—');
		expect(describeValue([], names, 'en')).toBe('—');
		expect(describeValue(ID, names, 'en')).toBe('“Skyr”');
		expect(describeValue(true, names, 'en')).toBe('true');
		expect(describeValue(1.234567, names, 'de')).toBe('1.234567');
		expect(describeValue(0.1234567, names, 'en')).toBe('0.123457');
		expect(describeValue({ foodId: ID, servings: 2, skip: undefined }, names, 'en')).toBe(
			'“Skyr” servings 2'
		);
		expect(describeValue('x'.repeat(5000), names, 'en')).toHaveLength(5000);
		expect(describeValue(['a'.repeat(300), ID], names, 'en')).toBe(`${'a'.repeat(300)}, “Skyr”`);
	});
});
