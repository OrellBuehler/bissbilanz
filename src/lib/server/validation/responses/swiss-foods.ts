import 'zod-openapi';
import { z } from 'zod';
import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';

const optNutrient = z.number().nullable().optional();
const nutrientFields = Object.fromEntries(ALL_NUTRIENT_KEYS.map((key) => [key, optNutrient]));

const productSchema = z
	.object({
		id: z.string().meta({
			description:
				'Swiss food id: the database\'s stable food id ("foodid"), e.g. "290". Pass it to GET /api/swiss-foods/{id} and POST /api/swiss-foods/{id}/save.'
		}),
		name: z.string().meta({ description: 'Name in `language`.' }),
		brand: z.string().meta({
			description:
				'The source attribution the licence requires ("Swiss Food Composition Database, FSVO" / "Schweizer Nährwertdatenbank, BLV"). Keep it as the brand of a food adopted from this product, which is how the food keeps its source.'
		}),
		category: z.string().nullable().meta({
			description: 'Category names in `language`, separated by "; ".'
		}),
		generic: z.boolean(),
		language: z.string().meta({ description: 'Language of name and category: de or en.' }),
		servingSize: z.number().meta({ description: 'Always 100: every value is per 100 g.' }),
		servingUnit: z.string().meta({ description: 'Always g.' }),
		calories: z.number(),
		protein: z.number(),
		carbs: z.number(),
		fat: z.number(),
		fiber: z.number(),
		...nutrientFields,
		sourceName: z.string().meta({
			description:
				'Attribution to show wherever these values are shown, in `language`: "Swiss Food Composition Database, FSVO" or "Schweizer Nährwertdatenbank, BLV".'
		}),
		sourceUrl: z
			.string()
			.meta({ description: 'Link for the attribution: https://naehrwertdaten.ch' })
	})
	.meta({
		id: 'SwissFoodProduct',
		description:
			'A food of the Swiss Food Composition Database (naehrwertdaten.ch, FSVO), per 100 g. Extended nutrients the database has no value for are null; traces and values below the detection limit are 0.'
	});

export const swissFoodSearchResponseSchema = z
	.object({
		results: z.array(productSchema),
		unavailable: z.boolean().meta({
			description:
				'True when the database could not be reached and the results may be incomplete (or empty). Show what there is, like an empty result; never an error.'
		})
	})
	.meta({ id: 'SwissFoodSearchResponse' });

export const swissFoodResponseSchema = z
	.object({ product: productSchema })
	.meta({ id: 'SwissFoodResponse' });

export const swissFoodErrorResponseSchema = z
	.object({
		error: z.string(),
		code: z.string().meta({
			description:
				'`swiss_unavailable` (503: the database could not be reached and the food is not cached) or `rate_limited` (429: too many lookups the cache could not answer).'
		})
	})
	.meta({ id: 'SwissFoodErrorResponse' });
