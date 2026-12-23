import 'zod-openapi';
import { z } from 'zod';
import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';

const optNutrient = z.number().nullable().optional();
const nutrientFields = Object.fromEntries(ALL_NUTRIENT_KEYS.map((key) => [key, optNutrient]));

const productSchema = z
	.object({
		id: z.string(),
		name: z.string(),
		brand: z.string().nullable(),
		barcode: z.string(),
		imageUrl: z.string().nullable(),
		nutriScore: z.enum(['a', 'b', 'c', 'd', 'e']).nullable(),
		novaGroup: z.number().nullable(),
		servingSize: z.number().nullable(),
		servingUnit: z.string().nullable(),
		calories: z.number(),
		protein: z.number(),
		carbs: z.number(),
		fat: z.number(),
		fiber: z.number(),
		...nutrientFields,
		additives: z.array(z.string()).nullable(),
		ingredientsText: z.string().nullable(),
		// Raw OFF `categories_tags`, forwarded verbatim to `FoodCreate.categoriesTags`
		// so the server can seed labels; clients never interpret them.
		categoriesTags: z.array(z.string()).optional(),
		quantity: z
			.string()
			.nullable()
			.optional()
			.meta({ description: 'Net content as printed on the pack, e.g. "330 ml".' }),
		servingDescription: z
			.string()
			.nullable()
			.optional()
			.meta({ description: 'Serving as printed on the pack, e.g. "1 can (330 ml)".' })
	})
	.meta({ id: 'OpenFoodFactsProduct' });

export const openfoodfactsResponseSchema = z
	.object({
		product: productSchema
	})
	.meta({ id: 'OpenFoodFactsResponse' });

export const openfoodfactsSearchResponseSchema = z
	.object({
		results: z.array(productSchema),
		unavailable: z.boolean().optional().meta({
			description:
				'True when Open Food Facts could not be asked (it refused, timed out, or this server reached its limit of searches a minute), so empty `results` do not mean that nothing matches. Say so; never an error. Absent on servers before 2.6.0.'
		})
	})
	.meta({ id: 'OpenFoodFactsSearchResponse' });
