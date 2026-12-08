import 'zod-openapi';
import { z } from 'zod';

const lang = z
	.enum(['de', 'en'])
	.optional()
	.meta({ description: "Language of names and categories; defaults to the user's app language." });

export const swissFoodSearchQuerySchema = z.object({
	q: z.string().max(200),
	lang,
	limit: z.coerce.number().int().min(1).max(20).optional()
});

export const swissFoodIdParamsSchema = z.object({
	id: z.string().regex(/^\d{1,9}$/)
});

export const swissFoodLangQuerySchema = z.object({ lang });
