/**
 * Generates tests/fixtures/sync/: what the Go server returns for every synced
 * entity, read from a seeded Postgres, plus the variants a later server may legally send
 * (new fields, new extensible-enum values) and the spec's minimal shape (optional fields
 * left out). The web, Kotlin and Swift suites decode and apply these files.
 *
 *   bun run api:fixtures:sync         rewrite the files
 *   bun run api:fixtures:sync:check   fail when a committed file is stale (also part of the
 *                                     integration tests against the Go server, so CI runs it)
 *
 * See docs/api-stability.md ("Sync fixtures").
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The preferences response carries the assistant capability, which `$lib/server/env`
// derives from these variables at module load (and Bun reads a local .env). Generate
// as an unconfigured server so the output never depends on the machine.
vi.hoisted(() => {
	for (const key of Object.keys(process.env)) {
		if (/^(ANTHROPIC_|OPENROUTER_|CLAUDE_)/.test(key)) delete process.env[key];
	}
});
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { RequestEvent } from '@sveltejs/kit';
import { format, resolveConfig } from 'prettier';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations
} from './helpers';
import {
	DAY,
	EDITED_AT,
	NEXT_DAY,
	PREV_DAY,
	ids,
	seedSyncWorld,
	seedWorkouts
} from './sync-fixtures-seed';
import {
	componentSchema,
	undocumentedPaths,
	withFutureFields,
	withoutOptionalFields
} from './sync-fixtures-spec';
import { expectResponseContract } from '../helpers/contract';
import { sessionDoc } from '../helpers/training';
import { apiPaths } from '../../src/lib/server/openapi';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Who = 'user' | 'empty';
type Request = {
	who?: Who;
	path?: Record<string, string>;
	query?: Record<string, string>;
	/** The queued edit's time (`X-Client-Edited-At`); EDITED_AT when not given. */
	editedAt?: string;
	body?: Json;
};
type CaseSpec = {
	name: string;
	request: Request | ((previous: FixtureCase[]) => Request);
	removedIds?: string[];
};
type FileSpec = {
	file: string;
	method: Method;
	path: string;
	schema?: string;
	items?: string[];
	item?: string;
	unordered?: boolean;
	phase: 'delete' | 'read' | 'write';
	cases: CaseSpec[];
};
type FixtureCase = {
	name: string;
	variant: 'server' | 'future' | 'sparse';
	request: Request;
	status: number;
	headers?: Record<string, string>;
	count: number;
	removedIds?: string[];
	body: Json;
};

const UPDATE = process.env.UPDATE_SYNC_FIXTURES === '1';
const OUT_DIR = resolve(process.cwd(), 'tests/fixtures/sync');
const MANIFEST = 'sync-manifest.json';
const SERVER_NOW = '2026-03-02T18:00:05.000Z';
/** Every seeded or requested time lies before this; any later one was stamped by the server. */
const SERVER_STAMPED_AFTER = Date.parse('2026-06-01T00:00:00.000Z');
/** Response headers clients act on, kept in the fixture when the server sends them. */
const RECORDED_HEADERS = ['x-sync-conflict', 'retry-after'];
const TIMESTAMP_KEY = /(At|^bedtime|^wakeTime)$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEEDED_IDS = new Set(Object.values(ids));

const files: FileSpec[] = [
	{
		file: 'sync-response-delete-api-entries-id.json',
		method: 'DELETE',
		path: '/api/entries/{id}',
		phase: 'delete',
		cases: [
			{ name: 'deleted', request: { path: { id: ids.entryDeleted } } },
			{ name: 'already_deleted', request: { path: { id: ids.entryDeleted } } }
		]
	},
	{
		file: 'sync-response-delete-api-foods-id.json',
		method: 'DELETE',
		path: '/api/foods/{id}',
		phase: 'delete',
		cases: [
			{ name: 'deleted', request: { path: { id: ids.foodDeleted } } },
			{ name: 'already_deleted', request: { path: { id: ids.foodDeleted } } }
		]
	},
	{
		file: 'sync-response-get-api-foods.json',
		method: 'GET',
		path: '/api/foods',
		items: ['foods'],
		phase: 'read',
		cases: [
			{
				name: 'delta_first_page',
				request: { query: { modifiedSince: '1970-01-01T00:00:00.000Z', limit: '3' } },
				removedIds: [ids.foodDeleted]
			},
			{
				name: 'delta_next_page',
				request: (previous) => ({
					query: {
						after: String((previous[0].body as { nextCursor: string }).nextCursor),
						limit: '3'
					}
				})
			},
			{ name: 'list', request: {}, removedIds: [ids.foodDeleted] },
			{ name: 'barcode', request: { query: { barcode: '7610000000017' } } },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-foods-ids.json',
		method: 'GET',
		path: '/api/foods/ids',
		items: ['ids'],
		phase: 'read',
		cases: [
			{ name: 'ids', request: {}, removedIds: [ids.foodDeleted] },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-foods-id.json',
		method: 'GET',
		path: '/api/foods/{id}',
		item: 'food',
		phase: 'read',
		cases: [
			{ name: 'all_nutrients', request: { path: { id: ids.foodFull } } },
			{ name: 'unicode', request: { path: { id: ids.foodUnicode } } },
			{ name: 'max_numbers', request: { path: { id: ids.foodMax } } }
		]
	},
	{
		file: 'sync-response-get-api-recipes.json',
		method: 'GET',
		path: '/api/recipes',
		items: ['recipes'],
		phase: 'read',
		cases: [
			{ name: 'list', request: {} },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-recipes-id.json',
		method: 'GET',
		path: '/api/recipes/{id}',
		item: 'recipe',
		phase: 'read',
		cases: [
			{ name: 'ingredients_and_steps', request: { path: { id: ids.recipeFull } } },
			{ name: 'half_serving', request: { path: { id: ids.recipeHalf } } }
		]
	},
	{
		file: 'sync-response-get-api-entries.json',
		method: 'GET',
		path: '/api/entries',
		items: ['entries'],
		unordered: true,
		phase: 'read',
		cases: [
			{ name: 'day', request: { query: { date: DAY } }, removedIds: [ids.entryDeleted] },
			{ name: 'previous_day', request: { query: { date: PREV_DAY } } },
			{ name: 'empty', request: { who: 'empty', query: { date: DAY } } }
		]
	},
	{
		file: 'sync-response-get-api-entries-range.json',
		method: 'GET',
		path: '/api/entries/range',
		items: ['entries'],
		unordered: true,
		phase: 'read',
		cases: [
			{
				name: 'two_days',
				request: { query: { startDate: PREV_DAY, endDate: DAY } },
				removedIds: [ids.entryDeleted]
			},
			{ name: 'empty', request: { who: 'empty', query: { startDate: PREV_DAY, endDate: DAY } } }
		]
	},
	{
		file: 'sync-response-get-api-meal-types.json',
		method: 'GET',
		path: '/api/meal-types',
		items: ['mealTypes'],
		phase: 'read',
		cases: [
			{ name: 'custom', request: {} },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-goals.json',
		method: 'GET',
		path: '/api/goals',
		item: 'goals',
		phase: 'read',
		cases: [
			{ name: 'set', request: {} },
			{ name: 'unset', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-preferences.json',
		method: 'GET',
		path: '/api/preferences',
		item: 'preferences',
		phase: 'read',
		cases: [
			{ name: 'custom', request: {} },
			{ name: 'defaults', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-weight.json',
		method: 'GET',
		path: '/api/weight',
		schema: 'WeightEntriesResponse',
		items: ['entries'],
		phase: 'read',
		cases: [
			{ name: 'list', request: {} },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-sleep.json',
		method: 'GET',
		path: '/api/sleep',
		items: ['entries'],
		phase: 'read',
		cases: [
			{ name: 'list', request: {} },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-fasts.json',
		method: 'GET',
		path: '/api/fasts',
		items: ['sessions'],
		phase: 'read',
		cases: [
			{ name: 'list', request: {} },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-meal-plan.json',
		method: 'GET',
		path: '/api/meal-plan',
		items: ['meals'],
		phase: 'read',
		cases: [
			{ name: 'week', request: { query: { from: PREV_DAY, to: '2026-03-08' } } },
			{
				name: 'empty',
				request: { who: 'empty', query: { from: PREV_DAY, to: '2026-03-08' } }
			}
		]
	},
	{
		file: 'sync-response-get-api-shopping.json',
		method: 'GET',
		path: '/api/shopping',
		items: ['items'],
		phase: 'read',
		cases: [
			{ name: 'list', request: {} },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-supplements.json',
		method: 'GET',
		path: '/api/supplements',
		items: ['supplements'],
		phase: 'read',
		cases: [
			{ name: 'all', request: { query: { all: 'true' } } },
			{ name: 'active', request: {} },
			{ name: 'empty', request: { who: 'empty', query: { all: 'true' } } }
		]
	},
	{
		file: 'sync-response-get-api-supplements-date-checklist.json',
		method: 'GET',
		path: '/api/supplements/{date}/checklist',
		items: ['checklist'],
		phase: 'read',
		cases: [
			{ name: 'day', request: { path: { date: DAY } } },
			{ name: 'empty', request: { who: 'empty', path: { date: DAY } } }
		]
	},
	{
		file: 'sync-response-get-api-supplements-history.json',
		method: 'GET',
		path: '/api/supplements/history',
		items: ['history'],
		phase: 'read',
		cases: [
			{ name: 'range', request: { query: { from: PREV_DAY, to: DAY } } },
			{ name: 'empty', request: { who: 'empty', query: { from: PREV_DAY, to: DAY } } }
		]
	},
	{
		file: 'sync-response-get-api-day-properties.json',
		method: 'GET',
		path: '/api/day-properties',
		schema: 'DayPropertiesResponse',
		item: 'properties',
		phase: 'read',
		cases: [
			{ name: 'day', request: { query: { date: DAY } } },
			{ name: 'fasting_day', request: { query: { date: PREV_DAY } } },
			{ name: 'unset', request: { who: 'empty', query: { date: DAY } } }
		]
	},
	{
		file: 'sync-response-get-api-day-properties-range.json',
		method: 'GET',
		path: '/api/day-properties',
		schema: 'DayPropertiesRangeResponse',
		items: ['data'],
		phase: 'read',
		cases: [
			{ name: 'range', request: { query: { startDate: PREV_DAY, endDate: DAY } } },
			{ name: 'empty', request: { who: 'empty', query: { startDate: PREV_DAY, endDate: DAY } } }
		]
	},
	{
		file: 'sync-response-get-api-favorites.json',
		method: 'GET',
		path: '/api/favorites',
		items: ['foods', 'recipes'],
		phase: 'read',
		cases: [
			{ name: 'foods_and_recipes', request: {} },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-reminders.json',
		method: 'GET',
		path: '/api/reminders',
		items: ['reminders'],
		phase: 'read',
		cases: [
			{ name: 'list', request: {} },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-post-api-entries.json',
		method: 'POST',
		path: '/api/entries',
		item: 'entry',
		phase: 'write',
		cases: [
			{
				name: 'food_entry',
				request: {
					body: {
						foodId: ids.foodMin,
						mealType: 'breakfast',
						servings: 2,
						date: DAY,
						eatenAt: '2026-03-02T09:00:00+01:00'
					}
				}
			},
			{
				name: 'quick_entry',
				request: {
					body: {
						mealType: 'Snacks',
						servings: 1,
						date: DAY,
						quickName: 'Gipfeli 🥐',
						quickCalories: 250,
						quickProtein: 5,
						quickCarbs: 26,
						quickFat: 14,
						quickFiber: null,
						quickNutrients: { sugar: 4.5 },
						eatenAt: '2026-03-02T16:00:00.000Z'
					}
				}
			},
			{
				name: 'planned_entry',
				request: {
					body: {
						recipeId: ids.recipeFull,
						mealType: 'Dinner',
						servings: 1.5,
						date: NEXT_DAY,
						plannedMealId: ids.plannedCook,
						eatenAt: '2026-03-03T18:30:00.000Z'
					}
				}
			},
			{
				name: 'recipe_entry',
				request: {
					body: {
						recipeId: ids.recipeHalf,
						mealType: 'Brunch',
						servings: 0.25,
						date: DAY,
						notes: 'Rest',
						eatenAt: '2026-03-02T10:30:00.000Z'
					}
				}
			},
			// Only a root-level error: a field error is sent as `{ field: { _errors } }`, which
			// `details: Record<string, string[]>` cannot accept (its description documents it).
			{ name: 'invalid', request: { body: { mealType: 'Lunch', servings: 1, date: DAY } } }
		]
	},
	{
		file: 'sync-response-patch-api-entries-id.json',
		method: 'PATCH',
		path: '/api/entries/{id}',
		item: 'entry',
		phase: 'write',
		cases: [
			{
				name: 'servings_and_cleared_notes',
				request: { path: { id: ids.entryFood }, body: { servings: 2, notes: null } }
			},
			{
				name: 'supplement_entry',
				request: { path: { id: ids.entrySupplement }, body: { servings: 2 } }
			}
		]
	},
	{
		file: 'sync-response-post-api-foods.json',
		method: 'POST',
		path: '/api/foods',
		item: 'food',
		phase: 'write',
		cases: [
			{
				name: 'extended_nutrients',
				request: {
					body: {
						name: 'Haferdrink 🌾',
						brand: 'Oatly',
						servingSize: 250,
						servingUnit: 'ml',
						calories: 115,
						protein: 2.5,
						carbs: 16.5,
						fat: 3.75,
						fiber: 2,
						calcium: 300,
						vitaminB12: 0.95,
						barcode: '7394376616228',
						nutriScore: 'b',
						novaGroup: 3,
						additives: ['en:e460'],
						ingredientsText: 'Wasser, Hafer 10%',
						categoriesTags: ['en:plant-based-milks']
					}
				}
			},
			{
				name: 'minimal',
				request: {
					body: {
						name: 'Apfel',
						servingSize: 1,
						servingUnit: 'g',
						calories: 0.52,
						protein: 0,
						carbs: 0.14,
						fat: 0,
						fiber: 0.024
					}
				}
			}
		]
	},
	{
		file: 'sync-response-patch-api-foods-id.json',
		method: 'PATCH',
		path: '/api/foods/{id}',
		item: 'food',
		phase: 'write',
		cases: [
			{
				name: 'cleared_brand',
				request: { path: { id: ids.foodUnicode }, body: { brand: null, isFavorite: true } }
			},
			{
				name: 'rated',
				request: {
					path: { id: ids.foodUnicode },
					body: { rating: 1, ratingNote: 'Zu süss' }
				}
			},
			{
				name: 'cleared_rating',
				request: {
					path: { id: ids.foodUnicode },
					body: { rating: null, ratingNote: null }
				}
			}
		]
	},
	{
		file: 'sync-response-post-api-recipes.json',
		method: 'POST',
		path: '/api/recipes',
		item: 'recipe',
		phase: 'write',
		cases: [
			{
				name: 'with_steps',
				request: {
					body: {
						name: 'Bircher 🍎',
						totalServings: 2,
						cookedWeight: 400,
						ingredients: [
							{ foodId: ids.foodFull, quantity: 300, servingUnit: 'g' },
							{ foodId: ids.foodMin, quantity: 1, servingUnit: 'cup' }
						],
						steps: [{ text: 'Mischen' }, { text: 'Kühlen', imageUrl: null }]
					}
				}
			}
		]
	},
	{
		file: 'sync-response-post-api-weight.json',
		method: 'POST',
		path: '/api/weight',
		item: 'entry',
		phase: 'write',
		cases: [{ name: 'create', request: { body: { weightKg: 71.9, entryDate: '2026-03-03' } } }]
	},
	{
		file: 'sync-response-post-api-sleep.json',
		method: 'POST',
		path: '/api/sleep',
		item: 'entry',
		phase: 'write',
		cases: [
			{
				name: 'create',
				request: {
					body: {
						durationMinutes: 420,
						quality: 6,
						entryDate: '2026-03-03',
						bedtime: '2026-03-02T23:30:00+01:00',
						wakeTime: '2026-03-03T06:30:00+01:00',
						wakeUps: 0,
						notes: null
					}
				}
			}
		]
	},
	{
		file: 'sync-response-post-api-supplements-id-log.json',
		method: 'POST',
		path: '/api/supplements/{id}/log',
		item: 'log',
		phase: 'write',
		cases: [
			{
				name: 'logged',
				request: { path: { id: ids.supplementDaily }, body: { date: PREV_DAY } }
			}
		]
	},
	{
		file: 'sync-response-post-api-meal-types.json',
		method: 'POST',
		path: '/api/meal-types',
		item: 'mealType',
		phase: 'write',
		cases: [{ name: 'create', request: { body: { name: 'Mitternacht 🌙', sortOrder: 2 } } }]
	},
	{
		file: 'sync-response-put-api-day-properties.json',
		method: 'PUT',
		path: '/api/day-properties',
		item: 'properties',
		phase: 'write',
		cases: [
			{
				name: 'set',
				request: {
					body: { date: '2026-03-03', waterMl: 750, activityCalories: 310, activityNote: null }
				}
			}
		]
	},
	{
		file: 'sync-response-post-api-goals.json',
		method: 'POST',
		path: '/api/goals',
		item: 'goals',
		phase: 'write',
		cases: [
			{
				name: 'set',
				request: {
					body: {
						calorieGoal: 1950,
						proteinGoal: 130,
						carbGoal: 200,
						fatGoal: 65,
						fiberGoal: 32,
						sodiumGoal: null,
						sugarGoal: 40,
						targetWeightKg: null,
						targetDate: null
					}
				}
			}
		]
	},
	{
		file: 'sync-response-patch-api-preferences.json',
		method: 'PATCH',
		path: '/api/preferences',
		item: 'preferences',
		phase: 'write',
		cases: [
			{
				name: 'update',
				request: {
					body: {
						showWaterWidget: false,
						mealOrder: ['Breakfast', 'Lunch', 'Dinner'],
						todayHeroFigure: 'eaten',
						nutrientReferenceSet: 'ch'
					}
				}
			}
		]
	},
	{
		file: 'sync-response-post-api-meal-plan.json',
		method: 'POST',
		path: '/api/meal-plan',
		item: 'meal',
		phase: 'write',
		cases: [
			{
				name: 'recipe',
				request: {
					body: {
						id: 'b1a00000-0000-4000-8000-000000000011',
						date: '2026-03-05',
						mealType: 'dinner',
						recipeId: ids.recipeHalf,
						servings: 1,
						people: 2,
						cookedServings: 4
					}
				}
			},
			{
				name: 'leftovers_of_a_deleted_meal',
				request: {
					body: {
						id: 'b1a00000-0000-4000-8000-000000000012',
						date: '2026-03-06',
						mealType: 'Lunch',
						recipeId: ids.recipeHalf,
						leftoverOfId: 'b1a00000-0000-4000-8000-0000000000ff'
					}
				}
			},
			{
				name: 'keyword',
				request: {
					body: {
						id: 'b1a00000-0000-4000-8000-000000000013',
						date: '2026-03-06',
						mealType: 'Brunch',
						quickName: 'Resten 🥡'
					}
				}
			}
		]
	},
	{
		file: 'sync-response-patch-api-meal-plan-id.json',
		method: 'PATCH',
		path: '/api/meal-plan/{id}',
		item: 'meal',
		phase: 'write',
		cases: [
			{
				name: 'moved',
				request: {
					path: { id: ids.plannedFood },
					body: { date: '2026-03-07', mealType: 'Lunch', servings: 1.5, people: 3 }
				}
			},
			{
				name: 'swapped',
				request: { path: { id: ids.plannedQuick }, body: { foodId: ids.foodMin } }
			},
			{
				name: 'stale_409',
				request: {
					path: { id: ids.plannedCook },
					editedAt: '2026-01-01T00:00:00.000Z',
					body: { servings: 9 }
				}
			}
		]
	},
	{
		file: 'sync-response-delete-api-meal-plan-id.json',
		method: 'DELETE',
		path: '/api/meal-plan/{id}',
		phase: 'write',
		cases: [
			{ name: 'deleted', request: { path: { id: ids.plannedKeyword } } },
			{ name: 'already_deleted', request: { path: { id: ids.plannedKeyword } } }
		]
	},
	{
		file: 'sync-response-post-api-shopping-items.json',
		method: 'POST',
		path: '/api/shopping/items',
		item: 'item',
		phase: 'write',
		cases: [
			{
				name: 'own',
				request: {
					body: {
						id: '5b000000-0000-4000-8000-000000000011',
						name: 'Zitronen 🍋',
						key: 'zitronen 🍋',
						count: 2,
						category: 'produce'
					}
				}
			},
			{
				name: 'from_the_plan',
				request: {
					body: {
						id: '5b000000-0000-4000-8000-000000000012',
						name: 'Vollmilch',
						key: 'vollmilch',
						amount: 250,
						unit: 'ml',
						count: 1,
						category: 'chilled',
						fromPlan: true,
						uses: [
							{ date: NEXT_DAY, mealType: 'Breakfast', name: null, amount: 250, count: 1 },
							{ date: NEXT_DAY, mealType: 'Dinner', name: 'Wähe', amount: 0.1, count: null }
						]
					}
				}
			}
		]
	},
	{
		file: 'sync-response-patch-api-shopping-items-id.json',
		method: 'PATCH',
		path: '/api/shopping/items/{id}',
		item: 'item',
		phase: 'write',
		cases: [
			{
				name: 'ticked',
				request: { path: { id: ids.shoppingPlanned }, body: { checked: true } }
			}
		]
	},
	{
		file: 'sync-response-delete-api-shopping-items-id.json',
		method: 'DELETE',
		path: '/api/shopping/items/{id}',
		phase: 'write',
		cases: [{ name: 'deleted', request: { path: { id: ids.shoppingOwn } } }]
	},
	{
		file: 'sync-response-put-api-shopping-prefs.json',
		method: 'PUT',
		path: '/api/shopping/prefs',
		item: 'pref',
		phase: 'write',
		cases: [
			{ name: 'pantry', request: { body: { key: 'name:reis', pantry: true } } },
			{
				name: 'keeps_the_rest',
				request: { body: { key: 'name:olivenöl', category: 'pantry', name: null } }
			}
		]
	},
	{
		file: 'sync-response-post-api-fasts.json',
		method: 'POST',
		path: '/api/fasts',
		item: 'session',
		phase: 'write',
		cases: [
			{
				name: 'upsert',
				request: {
					body: {
						id: 'fa000000-0000-4000-8000-000000000009',
						startedAt: '2026-03-02T20:00:00+01:00',
						endedAt: '2026-03-03T12:00:00+01:00',
						targetHours: 16
					}
				}
			}
		]
	},
	// The remaining writes the apps queue (Android's SyncOperation, the web offline queue
	// and iOS's SyncOperation). They run after every read, against seeded rows the earlier
	// writes left alone, so each is the first edit of its row and wins last-write-wins.
	{
		file: 'sync-response-put-api-foods-id-labels.json',
		method: 'PUT',
		path: '/api/foods/{id}/labels',
		items: ['labels'],
		phase: 'write',
		cases: [
			{
				name: 'replaced',
				request: { path: { id: ids.foodFull }, body: { labels: ['yogurt', 'dairy'] } }
			}
		]
	},
	{
		file: 'sync-response-put-api-recipes-id-labels.json',
		method: 'PUT',
		path: '/api/recipes/{id}/labels',
		items: ['labels'],
		phase: 'write',
		cases: [
			{
				name: 'replaced',
				request: { path: { id: ids.recipeFull }, body: { labels: ['bowl', 'breakfast'] } }
			}
		]
	},
	{
		file: 'sync-response-patch-api-recipes-id.json',
		method: 'PATCH',
		path: '/api/recipes/{id}',
		item: 'recipe',
		phase: 'write',
		cases: [
			{
				name: 'renamed_cleared_weight',
				request: {
					path: { id: ids.recipeFull },
					body: { name: 'Overnight Oats 🥣 (gross)', cookedWeight: null, isFavorite: false }
				}
			},
			{
				name: 'rated',
				request: { path: { id: ids.recipeHalf }, body: { rating: 3, ratingNote: null } }
			}
		]
	},
	{
		file: 'sync-response-delete-api-recipes-id.json',
		method: 'DELETE',
		path: '/api/recipes/{id}',
		phase: 'write',
		cases: [
			{ name: 'in_use', request: { path: { id: ids.recipeHalf } } },
			{ name: 'forced', request: { path: { id: ids.recipeHalf }, query: { force: 'true' } } }
		]
	},
	{
		file: 'sync-response-patch-api-weight-id.json',
		method: 'PATCH',
		path: '/api/weight/{id}',
		item: 'entry',
		phase: 'write',
		cases: [
			{
				name: 'weight_and_cleared_notes',
				request: { path: { id: ids.weightMax }, body: { weightKg: 499.5, notes: null } }
			}
		]
	},
	{
		file: 'sync-response-delete-api-weight-id.json',
		method: 'DELETE',
		path: '/api/weight/{id}',
		phase: 'write',
		cases: [
			{ name: 'deleted', request: { path: { id: ids.weightPrev } } },
			{ name: 'already_deleted', request: { path: { id: ids.weightPrev } } }
		]
	},
	{
		file: 'sync-response-patch-api-sleep-id.json',
		method: 'PATCH',
		path: '/api/sleep/{id}',
		item: 'entry',
		phase: 'write',
		cases: [
			{
				name: 'quality_and_cleared_fields',
				request: { path: { id: ids.sleepFull }, body: { quality: 8, wakeUps: null, notes: null } }
			}
		]
	},
	{
		file: 'sync-response-delete-api-sleep-id.json',
		method: 'DELETE',
		path: '/api/sleep/{id}',
		phase: 'write',
		cases: [{ name: 'deleted', request: { path: { id: ids.sleepMin } } }]
	},
	{
		file: 'sync-response-patch-api-fasts-id.json',
		method: 'PATCH',
		path: '/api/fasts/{id}',
		item: 'session',
		phase: 'write',
		cases: [{ name: 'target', request: { path: { id: ids.fastMax }, body: { targetHours: 20 } } }]
	},
	{
		file: 'sync-response-get-api-training-sessions.json',
		method: 'GET',
		path: '/api/training/sessions',
		items: ['sessions'],
		phase: 'read',
		cases: [
			{ name: 'first_page', request: { query: { limit: '2' } } },
			{
				name: 'next_page',
				request: (previous) => ({
					query: {
						before: String((previous[0].body as { nextBefore: string }).nextBefore),
						limit: '2'
					}
				})
			},
			{ name: 'since', request: { query: { from: '2026-01-01' } } },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-get-api-training-exercises.json',
		method: 'GET',
		path: '/api/training/exercises',
		items: ['exercises'],
		phase: 'read',
		cases: [
			{ name: 'all', request: {} },
			{ name: 'empty', request: { who: 'empty' } }
		]
	},
	{
		file: 'sync-response-put-api-training-sessions-id.json',
		method: 'PUT',
		path: '/api/training/sessions/{id}',
		item: 'session',
		phase: 'write',
		cases: [
			{
				name: 'created',
				request: {
					path: { id: ids.workoutNew },
					body: {
						date: DAY,
						startedAt: '2026-03-02T07:00:00.000Z',
						endedAt: '2026-03-02T07:40:00.000Z',
						netKcal: null,
						doc: sessionDoc({
							activity: 'cycling',
							cardio: { easyMin: 40, moderateMin: 0, hardMin: 0, source: 'rating' },
							workoutEffort: 3
						}) as unknown as Json
					}
				}
			},
			{
				name: 'finished',
				request: {
					path: { id: ids.workoutRunning },
					body: {
						date: DAY,
						startedAt: '2026-03-02T17:30:00.000Z',
						endedAt: '2026-03-02T17:55:00.000Z',
						netKcal: 80,
						doc: sessionDoc({ rev: 4, notes: 'kurz' }) as unknown as Json
					}
				}
			},
			// A copy written before the one above, arriving after it: it lost last-write-wins.
			{
				name: 'stale',
				request: {
					path: { id: ids.workoutRunning },
					editedAt: '2026-03-02T17:00:00.000Z',
					body: {
						date: DAY,
						startedAt: '2026-03-02T17:30:00.000Z',
						doc: sessionDoc({ rev: 2 }) as unknown as Json
					}
				}
			}
		]
	},
	{
		file: 'sync-response-put-api-training-exercises-id.json',
		method: 'PUT',
		path: '/api/training/exercises/{id}',
		item: 'exercise',
		phase: 'write',
		cases: [
			{
				name: 'created',
				request: {
					path: { id: ids.exerciseNew },
					body: {
						name: 'Rudern am Ring',
						doc: {
							schemaVersion: 1,
							equipment: 'other',
							mode: 'reps',
							perSide: false,
							contributions: { lats: 1, biceps: 0.5 },
							alsoInvolved: ['forearms'],
							weightStepKg: null
						}
					}
				}
			}
		]
	},
	{
		file: 'sync-response-delete-api-training-sessions-id.json',
		method: 'DELETE',
		path: '/api/training/sessions/{id}',
		phase: 'write',
		cases: [
			{ name: 'deleted', request: { path: { id: ids.workoutRun } } },
			{ name: 'already_deleted', request: { path: { id: ids.workoutRun } } }
		]
	},
	{
		file: 'sync-response-delete-api-fasts-id.json',
		method: 'DELETE',
		path: '/api/fasts/{id}',
		phase: 'write',
		cases: [{ name: 'deleted', request: { path: { id: ids.fastShort } } }]
	},
	{
		file: 'sync-response-post-api-supplements.json',
		method: 'POST',
		path: '/api/supplements',
		item: 'supplement',
		phase: 'write',
		cases: [
			{
				name: 'with_new_food',
				request: {
					body: {
						name: 'Omega-3 🐟',
						scheduleType: 'weekly',
						scheduleDays: [0],
						scheduleStartDate: '2026-03-01',
						timeOfDay: 'anytime',
						reminderTimes: ['21:00', '07:30'],
						ingredients: [
							{ foodId: ids.foodVitaminD, servings: 2 },
							{
								food: {
									name: 'Fischöl',
									servingSize: 1,
									servingUnit: 'g',
									calories: 9,
									protein: 0,
									carbs: 0,
									fat: 1,
									fiber: 0
								}
							}
						]
					}
				}
			}
		]
	},
	{
		file: 'sync-response-patch-api-supplements-id.json',
		method: 'PATCH',
		path: '/api/supplements/{id}',
		item: 'supplement',
		phase: 'write',
		cases: [
			{
				name: 'renamed_cleared_times',
				request: {
					path: { id: ids.supplementSpecificDays },
					body: { name: 'Magnesium 400', timeOfDay: null, reminderTimes: null }
				}
			}
		]
	},
	{
		file: 'sync-response-delete-api-supplements-id-log-date.json',
		method: 'DELETE',
		path: '/api/supplements/{id}/log/{date}',
		phase: 'write',
		cases: [{ name: 'unlogged', request: { path: { id: ids.supplementDaily, date: PREV_DAY } } }]
	},
	{
		file: 'sync-response-delete-api-supplements-id.json',
		method: 'DELETE',
		path: '/api/supplements/{id}',
		phase: 'write',
		cases: [{ name: 'deleted', request: { path: { id: ids.supplementInactive } } }]
	},
	{
		file: 'sync-response-delete-api-day-properties.json',
		method: 'DELETE',
		path: '/api/day-properties',
		phase: 'write',
		cases: [{ name: 'deleted', request: { query: { date: PREV_DAY } } }]
	},
	{
		file: 'sync-response-post-api-reminders.json',
		method: 'POST',
		path: '/api/reminders',
		item: 'reminder',
		phase: 'write',
		cases: [
			{
				name: 'meal',
				request: {
					body: { kind: 'meal', mealType: 'dinner', time: '18:30', weekdays: [1, 2, 3, 4, 5] }
				}
			}
		]
	},
	{
		file: 'sync-response-patch-api-reminders-id.json',
		method: 'PATCH',
		path: '/api/reminders/{id}',
		item: 'reminder',
		phase: 'write',
		cases: [
			{
				name: 'disabled',
				request: { path: { id: ids.reminderMeal }, body: { time: '11:00', enabled: false } }
			},
			// An edit made before the one above, arriving after it: it lost last-write-wins.
			{
				name: 'stale',
				request: {
					path: { id: ids.reminderMeal },
					editedAt: '2026-03-02T17:00:00.000Z',
					body: { time: '12:00' }
				}
			}
		]
	},
	{
		file: 'sync-response-delete-api-reminders-id.json',
		method: 'DELETE',
		path: '/api/reminders/{id}',
		phase: 'write',
		cases: [{ name: 'deleted', request: { path: { id: ids.reminderSleep } } }]
	}
];

const dirOf = (path: string) => path.replace(/\{(\w+)\}/g, '[$1]');

function concretePath(template: string, params: Record<string, string> = {}) {
	return template.replace(/\{(\w+)\}/g, (_, name: string) => {
		const value = params[name];
		if (!value) throw new Error(`${template}: missing path param ${name}`);
		return value;
	});
}

function componentName(method: Method, path: string, status: number): string | null {
	const operation = (apiPaths as Record<string, Record<string, any>>)[path]?.[method.toLowerCase()];
	const schema = operation?.responses?.[String(status)]?.content?.['application/json']?.schema;
	return schema?.meta?.()?.id ?? null;
}

/** `path: value` for every timestamp field that is not an ISO-8601 instant with an offset. */
function nonIsoTimestamps(value: Json, path = '', out: string[] = []): string[] {
	if (Array.isArray(value)) value.forEach((item) => nonIsoTimestamps(item, `${path}[]`, out));
	else if (value && typeof value === 'object') {
		for (const [key, item] of Object.entries(value)) {
			const at = path ? `${path}.${key}` : key;
			if (TIMESTAMP_KEY.test(key) && typeof item === 'string' && !ISO_INSTANT.test(item)) {
				out.push(`${at}: ${item}`);
			}
			nonIsoTimestamps(item, at, out);
		}
	}
	return out;
}

/** Ids the server generated and times it stamped with its own clock, pinned for a stable diff. */
function pinGenerated(body: Json, request: Request): Json {
	const sent = JSON.stringify(request);
	const mapped = new Map<string, string>();
	const walk = (value: Json): Json => {
		if (Array.isArray(value)) return value.map(walk);
		if (value && typeof value === 'object') {
			return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
		}
		if (typeof value !== 'string') return value;
		if (UUID_RE.test(value) && !SEEDED_IDS.has(value) && !sent.includes(value)) {
			if (!mapped.has(value)) {
				mapped.set(value, `c0000000-0000-4000-8000-${String(mapped.size + 1).padStart(12, '0')}`);
			}
			return mapped.get(value)!;
		}
		if (/^\d{4}-\d{2}-\d{2}T/.test(value) && Date.parse(value) >= SERVER_STAMPED_AFTER) {
			return SERVER_NOW;
		}
		return value;
	};
	return walk(body);
}

/** The query has no ORDER BY, so the row order is Postgres's to choose; pin it by id. */
function sortedById(spec: FileSpec, body: Json): Json {
	if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
	const out = { ...body };
	for (const key of spec.items ?? []) {
		const list = out[key];
		if (Array.isArray(list)) {
			out[key] = [...list].sort((a, b) =>
				String((a as { id: string }).id).localeCompare(String((b as { id: string }).id))
			);
		}
	}
	return out;
}

function countOf(spec: FileSpec, body: Json): number {
	if (body === null || typeof body !== 'object' || Array.isArray(body)) return 0;
	if (spec.items) {
		return spec.items.reduce((sum, key) => {
			const list = body[key];
			return sum + (Array.isArray(list) ? list.length : 0);
		}, 0);
	}
	if (spec.item) return body[spec.item] === null || body[spec.item] === undefined ? 0 : 1;
	return 0;
}

const DB_NAME = 'test_sync_fixtures';
let dbUrl: string;
let previousTz: string | undefined;

beforeAll(async () => {
	previousTz = process.env.TZ;
	process.env.TZ = 'UTC';
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	const db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', async (importOriginal) => ({
		...(await importOriginal<typeof import('$lib/server/db')>()),
		getDB: () => db
	}));
	await seedSyncWorld(db);
	await seedWorkouts(db);
});

afterAll(async () => {
	if (previousTz === undefined) delete process.env.TZ;
	else process.env.TZ = previousTz;
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

async function call(spec: FileSpec, request: Request) {
	const params = request.path ?? {};
	const url = new URL(`http://localhost${concretePath(spec.path, params)}`);
	for (const [k, v] of Object.entries(request.query ?? {})) url.searchParams.set(k, v);
	const headers = new Headers({ 'content-type': 'application/json' });
	if (spec.method !== 'GET') headers.set('x-client-edited-at', request.editedAt ?? EDITED_AT);
	const req = new Request(url, {
		method: spec.method,
		headers,
		body: request.body === undefined ? undefined : JSON.stringify(request.body)
	});
	const mod = await import(resolve(process.cwd(), `src/routes${dirOf(spec.path)}/+server.ts`));
	const handler = mod[spec.method] as (event: RequestEvent) => Promise<Response>;
	const user = request.who === 'empty' ? ids.emptyUser : ids.user;
	const response = await handler({
		request: req,
		url,
		params,
		locals: { user: { id: user } }
	} as unknown as RequestEvent);
	await expectResponseContract(spec.method, spec.path, response);
	const text = await response.text();
	const recorded = Object.fromEntries(
		RECORDED_HEADERS.flatMap((name) => {
			const value = response.headers.get(name);
			return value === null ? [] : [[name, value]];
		})
	);
	return {
		status: response.status,
		headers: Object.keys(recorded).length ? recorded : undefined,
		body: (text ? JSON.parse(text) : null) as Json
	};
}

const nonIso: string[] = [];
const undocumented: string[] = [];

async function build(): Promise<Map<string, Record<string, unknown>>> {
	const output = new Map<string, Record<string, unknown>>();
	for (const phase of ['delete', 'read', 'write'] as const) {
		for (const spec of files.filter((f) => f.phase === phase)) {
			const cases: FixtureCase[] = [];
			let schema: string | null = null;
			for (const c of spec.cases) {
				const request = typeof c.request === 'function' ? c.request(cases) : c.request;
				const { status, headers, body: raw } = await call(spec, request);
				nonIso.push(...nonIsoTimestamps(raw).map((field) => `${spec.file} ${c.name} ${field}`));
				const body = pinGenerated(spec.unordered ? sortedById(spec, raw) : raw, request);
				const name =
					status < 300 && spec.schema ? spec.schema : componentName(spec.method, spec.path, status);
				if (status < 300 && name) schema = name;
				if (name && body !== null) {
					for (const path of undocumentedPaths(body, componentSchema(name))) {
						undocumented.push(`${spec.file} ${c.name} ${path}`);
					}
				}
				cases.push({
					name: c.name,
					variant: 'server',
					request,
					status,
					...(headers ? { headers } : {}),
					count: countOf(spec, body),
					...(c.removedIds ? { removedIds: c.removedIds } : {}),
					body
				});
			}
			const first = cases[0];
			if (schema && first.body !== null && first.status < 300) {
				const component = componentSchema(schema);
				for (const [variant, transform] of [
					['future', withFutureFields],
					['sparse', withoutOptionalFields]
				] as const) {
					const body = transform(first.body, component);
					cases.push({
						...first,
						name: `${first.name}_${variant}`,
						variant,
						count: countOf(spec, body),
						body
					});
				}
			}
			output.set(spec.file, {
				$comment:
					'Generated by tests/integration-db/sync-fixtures.test.ts from the real route handlers over a seeded Postgres. Do not edit: run `bun run api:fixtures:sync`. See docs/api-stability.md.',
				operation: `${spec.method} ${spec.path}`,
				schema,
				...(spec.items ? { items: spec.items } : {}),
				...(spec.item ? { item: spec.item } : {}),
				cases: cases.map((c) => JSON.parse(JSON.stringify(c)))
			});
		}
	}
	output.set(MANIFEST, {
		$comment: 'Every generated sync fixture. Generated with them; do not edit.',
		responses: files.map((f) => f.file)
	});
	return output;
}

async function formatted(name: string, content: unknown) {
	const path = join(OUT_DIR, name);
	const config = (await resolveConfig(path)) ?? {};
	return format(JSON.stringify(content), { ...config, parser: 'json', filepath: path });
}

describe('sync fixtures', () => {
	it('match what the server produces', async () => {
		const output = await build();
		expect(nonIso, 'every *At, bedtime and wakeTime field is an ISO-8601 instant').toEqual([]);
		expect(undocumented, 'every field a response carries is declared in docs/openapi.json').toEqual(
			[]
		);
		const stale: string[] = [];
		if (UPDATE) mkdirSync(OUT_DIR, { recursive: true });
		for (const [name, content] of output) {
			const text = await formatted(name, content);
			const path = join(OUT_DIR, name);
			if (UPDATE) writeFileSync(path, text);
			else if (!existsSync(path) || readFileSync(path, 'utf-8') !== text) stale.push(name);
		}
		const generated = (name: string) => name.startsWith('sync-response-') || name === MANIFEST;
		const leftovers = existsSync(OUT_DIR)
			? readdirSync(OUT_DIR).filter((name) => generated(name) && !output.has(name))
			: [];
		if (UPDATE) for (const name of leftovers) rmSync(join(OUT_DIR, name));
		else stale.push(...leftovers.map((name) => `${name} (no longer generated)`));
		expect(
			stale,
			`stale sync fixtures, run \`bun run api:fixtures:sync\` and commit the result`
		).toEqual([]);
	});
});
