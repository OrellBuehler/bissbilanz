import 'zod-openapi';
import { z } from 'zod';
import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';
import { servingUnitValues } from '$lib/units';
import {
	foodEnrichmentJobStateValues,
	foodKindValues,
	labelSourceValues
} from '$lib/server/schema';

const optNutrient = z.number().nullable().optional();
export const nutrientFields = Object.fromEntries(
	ALL_NUTRIENT_KEYS.map((key) => [key, optNutrient])
);

/** Optional: copies cached before ratings existed have no such keys. */
export const ratingResponseFields = {
	rating: z.number().int().nullable().optional().meta({
		description: "The user's own verdict, 1 to 5 stars; null while unrated."
	}),
	ratingNote: z.string().nullable().optional()
};

export const foodKindField = z.string().meta({
	description:
		'food for a regular food; supplement for a backing food the server created for a supplement ingredient. Unknown values should be treated like food.',
	'x-extensible-enum': [...foodKindValues]
});

export const foodSchema = z
	.object({
		id: z.string().uuid(),
		userId: z.string().uuid(),
		name: z.string(),
		brand: z.string().nullable(),
		// Optional, like every field documented after release: copies the apps cached
		// before it was documented have no such key and must still decode.
		kind: foodKindField.optional(),
		servingSize: z.number(),
		servingUnit: z.enum(servingUnitValues),
		calories: z.number(),
		protein: z.number(),
		carbs: z.number(),
		fat: z.number(),
		fiber: z.number(),
		...nutrientFields,
		barcode: z.string().nullable(),
		isFavorite: z.boolean().default(false),
		...ratingResponseFields,
		nutriScore: z.string().nullable(),
		novaGroup: z.number().int().nullable(),
		additives: z.array(z.string()).nullable(),
		ingredientsText: z.string().nullable(),
		imageUrl: z.string().nullable(),
		offCheckedAt: z.string().nullable().optional().meta({
			description:
				'When the server last got a definite answer (found or not found) from Open Food Facts for the barcode; null if never. Server-owned.'
		}),
		// General en_US nouns describing what the food physically is, as a camera
		// would see it. Flattened server-side from the food_labels table (sorted,
		// deduped, sources collapsed) so clients see one more scalar-ish field.
		// Optional rather than required: not every food-returning path aggregates
		// them, and a missing key must not break a generated client's decode.
		labels: z.array(z.string()).nullable().optional(),
		createdAt: z.string().optional(),
		updatedAt: z.string().optional(),
		// When the server last wrote the row, set by the database on every insert
		// and update. Unlike `updatedAt` (the client's last-write-wins stamp) it
		// never goes backwards, so it is what delta sync is keyed on.
		serverModifiedAt: z.string().optional()
	})
	.meta({ id: 'Food' });

const recentFoodSchema = z
	.object({
		id: z.string().uuid(),
		userId: z.string().uuid(),
		name: z.string(),
		brand: z.string().nullable(),
		servingSize: z.number(),
		servingUnit: z.enum(servingUnitValues),
		calories: z.number(),
		protein: z.number(),
		carbs: z.number(),
		fat: z.number(),
		fiber: z.number(),
		barcode: z.string().nullable(),
		isFavorite: z.boolean(),
		...ratingResponseFields,
		imageUrl: z.string().nullable(),
		// Servings used in the most recent log entry of this food, so the log
		// dialog can prefill the amount instead of defaulting to one serving.
		lastServings: z.number(),
		// When the food was last logged, and how often it has been logged at all.
		lastUsedAt: z.string().nullable(),
		logCount: z.number().int(),
		createdAt: z.string().optional(),
		updatedAt: z.string().optional()
	})
	.meta({ id: 'FoodRecent' });

export const foodsListResponseSchema = z
	.object({
		foods: z.array(foodSchema),
		// In delta mode (`after` / `modifiedSince`) the count is skipped and this is
		// the number of foods in the page.
		total: z.number().int(),
		// Delta mode only: pass as `after` for the next page; null once exhausted.
		nextCursor: z.string().nullable().optional()
	})
	.meta({ id: 'FoodsListResponse' });

export const foodIdsResponseSchema = z
	.object({
		ids: z.array(z.string().uuid())
	})
	.meta({ id: 'FoodIdsResponse' });

export const foodBulkResultSchema = z
	.object({
		id: z.string(),
		// created | exists | id_conflict | duplicate_barcode | invalid. A plain string
		// so new outcomes can be added without breaking a decoder.
		status: z.string(),
		imageUrl: z.string().optional(),
		// invalid: the validation message. created: why the image was not stored
		// (image_too_large, image_invalid, quota_exceeded) while the food was.
		message: z.string().optional()
	})
	.meta({ id: 'FoodBulkResult' });

export const foodBulkResponseSchema = z
	.object({
		results: z.array(foodBulkResultSchema)
	})
	.meta({ id: 'FoodBulkResponse' });

export const foodEnrichmentJobSchema = z
	.object({
		state: z.string().meta({
			description:
				'queued and running are active; completed, cancelled and failed are finished. Unknown values should be treated as finished.',
			'x-extensible-enum': [...foodEnrichmentJobStateValues]
		}),
		total: z.number().int(),
		processed: z.number().int(),
		updated: z.number().int(),
		notFound: z.number().int(),
		failed: z.number().int(),
		startedAt: z.string().nullable(),
		finishedAt: z.string().nullable()
	})
	.meta({ id: 'FoodEnrichmentJob' });

export const foodEnrichmentStatusResponseSchema = z
	.object({
		candidates: z.number().int().meta({
			description:
				'Every food a run would check: `barcodeCandidates` plus `swissCandidates`. Since 2026-12-08 this includes generic foods due for the Swiss Food Composition Database, not only foods with a barcode.'
		}),
		barcodeCandidates: z.number().int().optional().meta({
			description:
				'Foods with a barcode due for Open Food Facts. Absent from servers before 2026-12-08.'
		}),
		swissCandidates: z.number().int().optional().meta({
			description:
				'Generic foods without a barcode due for the Swiss Food Composition Database. Absent from servers before 2026-12-08.'
		}),
		job: foodEnrichmentJobSchema.nullable()
	})
	.meta({ id: 'FoodEnrichmentStatusResponse' });

export const foodEnrichOutcomeValues = ['updated', 'unchanged', 'not_found'] as const;

export const foodEnrichResponseSchema = z
	.object({
		food: foodSchema,
		outcome: z.string().meta({
			description:
				'updated: the lookup changed the food (fields or labels); unchanged: Open Food Facts had nothing new; not_found: Open Food Facts does not know the barcode (offCheckedAt is still set). Unknown values should be treated like unchanged.',
			'x-extensible-enum': [...foodEnrichOutcomeValues]
		})
	})
	.meta({ id: 'FoodEnrichResponse' });

export const foodEnrichErrorCodeValues = [
	'no_barcode',
	'food_not_found',
	'food_changed',
	'off_invalid_response',
	'off_unavailable'
] as const;

export const foodEnrichErrorResponseSchema = z
	.object({
		error: z.string(),
		code: z
			.string()
			.meta({
				description:
					'Machine-readable reason. Absent on generic failures such as an invalid id. Unknown values should be treated as a generic failure of the given status.',
				'x-extensible-enum': [...foodEnrichErrorCodeValues]
			})
			.optional()
	})
	.meta({ id: 'FoodEnrichErrorResponse' });

export const foodResponseSchema = z
	.object({
		food: foodSchema
	})
	.meta({ id: 'FoodResponse' });

export const foodsRecentResponseSchema = z
	.object({
		foods: z.array(recentFoodSchema)
	})
	.meta({ id: 'FoodsRecentResponse' });

export const foodDuplicateFoodSchema = z
	.object({
		id: z.string().uuid(),
		name: z.string(),
		brand: z.string().nullable(),
		barcode: z.string().nullable()
	})
	.meta({ id: 'FoodDuplicateFood' });

export const foodDuplicateGroupSchema = z
	.object({
		reason: z.enum(['barcode', 'name_brand', 'similar']),
		key: z.string(),
		foods: z.array(foodDuplicateFoodSchema)
	})
	.meta({ id: 'FoodDuplicateGroup' });

export const foodDuplicatesResponseSchema = z
	.object({
		groups: z.array(foodDuplicateGroupSchema)
	})
	.meta({ id: 'FoodDuplicatesResponse' });

export const foodLabelDetailSchema = z
	.object({
		label: z.string(),
		source: z.enum(labelSourceValues),
		confidence: z.number().nullable(),
		createdAt: z.string().nullable()
	})
	.meta({ id: 'FoodLabelDetail' });

export const foodLabelsResponseSchema = z
	.object({
		labels: z.array(foodLabelDetailSchema)
	})
	.meta({ id: 'FoodLabelsResponse' });

export const foodLabelsSetResponseSchema = z
	.object({
		labels: z.array(z.string()),
		// Labels that did not fit under the per-food cap next to what was already
		// stored. Never silently trimmed, so a client can tell the user.
		dropped: z.array(z.string())
	})
	.meta({ id: 'FoodLabelsSetResponse' });

export const foodLabelStatSchema = z
	.object({
		label: z.string(),
		// Foods plus recipes carrying the label; the split follows. Optional so a
		// response from a server that predates recipe labels still decodes.
		count: z.number().int(),
		foodCount: z.number().int().optional(),
		recipeCount: z.number().int().optional()
	})
	.meta({ id: 'FoodLabelStat' });

export const foodLabelStatsResponseSchema = z
	.object({
		labels: z.array(foodLabelStatSchema)
	})
	.meta({ id: 'FoodLabelStatsResponse' });

export const foodLabelsBatchItemResultSchema = z
	.object({
		foodId: z.string().uuid(),
		ok: z.boolean(),
		labels: z.array(z.string()).optional(),
		dropped: z.array(z.string()).optional(),
		error: z.string().optional()
	})
	.meta({ id: 'FoodLabelsBatchItemResult' });

export const foodLabelsBatchResponseSchema = z
	.object({
		results: z.array(foodLabelsBatchItemResultSchema)
	})
	.meta({ id: 'FoodLabelsBatchResponse' });

export const foodBatchResultSchema = z
	.object({
		id: z.string().uuid(),
		ok: z.boolean(),
		// `delete` only: `last_ingredient` means the food is the only ingredient of
		// a recipe, which even `force` does not delete.
		error: z.string().optional(),
		// `delete` only: the food is still referenced by diary entries and was
		// left alone. Retry with `force` to delete those entries too.
		entryCount: z.number().int().optional()
	})
	.meta({ id: 'FoodBatchResult' });

export const foodBatchResponseSchema = z
	.object({
		results: z.array(foodBatchResultSchema),
		succeeded: z.number().int(),
		failed: z.number().int()
	})
	.meta({ id: 'FoodBatchResponse' });

export const foodImportSkippedSchema = z
	.object({
		index: z.number().int(),
		name: z.string(),
		reason: z.enum(['duplicate', 'duplicate_barcode'])
	})
	.meta({ id: 'FoodImportSkipped' });

export const foodImportResponseSchema = z
	.object({
		foods: z.array(foodSchema),
		created: z.number().int(),
		skipped: z.array(foodImportSkippedSchema)
	})
	.meta({ id: 'FoodImportResponse' });

export const foodBrandsResponseSchema = z
	.object({
		brands: z.array(
			z.object({ brand: z.string(), count: z.number().int() }).meta({ id: 'FoodBrandStat' })
		)
	})
	.meta({ id: 'FoodBrandsResponse' });

export const recipeLabelsResponseSchema = z
	.object({
		labels: z.array(foodLabelDetailSchema)
	})
	.meta({ id: 'RecipeLabelsResponse' });

export const recipeLabelsSetResponseSchema = z
	.object({
		labels: z.array(z.string()),
		dropped: z.array(z.string())
	})
	.meta({ id: 'RecipeLabelsSetResponse' });

export const recipeLabelsBatchItemResultSchema = z
	.object({
		recipeId: z.string().uuid(),
		ok: z.boolean(),
		labels: z.array(z.string()).optional(),
		dropped: z.array(z.string()).optional(),
		error: z.string().optional()
	})
	.meta({ id: 'RecipeLabelsBatchItemResult' });

export const recipeLabelsBatchResponseSchema = z
	.object({
		results: z.array(recipeLabelsBatchItemResultSchema)
	})
	.meta({ id: 'RecipeLabelsBatchResponse' });
