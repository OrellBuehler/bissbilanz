import 'zod-openapi';
import { z } from 'zod';

export const errorResponseSchema = z
	.object({
		error: z.string()
	})
	.meta({ id: 'ErrorResponse' });

// validationError() sends ZodError#format(): `_errors` (messages about the
// body itself) plus one entry per failing field, and that entry is an object
// of the same shape, not a string list. Only ApiError details (the package
// size limit) are a flat map of string lists. The tree is described in prose:
// every schema that accepts an object there (an anyOf, a type list, no type)
// widens a response property, which oasdiff rejects as breaking on every
// operation sharing this schema (scripts/api/check-breaking.sh), and declaring
// `_errors` as a property makes the Kotlin generator emit a model that does
// not compile. See docs/api-stability.md.
export const validationErrorResponseSchema = z
	.object({
		error: z.string(),
		details: z.record(z.string(), z.array(z.string())).optional().meta({
			description:
				"String lists only for errors other than a validation failure, such as the food package size limit (`code`, `maxBytes`). For a validation failure (`error` is 'Validation failed') this is Zod's formatted error tree: `_errors` holds the messages about the body itself, and every other key is a failing field whose value is an object of the same shape (`{ _errors: string[], <nested field>: {...} }`), not a string list. Read `error` for the message and decode `details` as untyped JSON."
		})
	})
	.meta({ id: 'ValidationErrorResponse' });

// Named so generated clients get a real type instead of an inline object.
const lastIngredientRecipeSchema = z
	.object({ id: z.string().uuid(), name: z.string() })
	.meta({ id: 'LastIngredientRecipe' });

export const conflictErrorResponseSchema = z
	.object({
		error: z.string(),
		entryCount: z.number().optional(),
		// `has_entries` on a food delete: rows in recipe_ingredients referencing
		// it, and the distinct recipes among them.
		ingredientCount: z.number().optional(),
		recipeCount: z.number().optional(),
		supplementIngredientCount: z.number().optional(),
		// `has_entries` on a food delete: recipes the food is the only ingredient
		// of. Such a delete is refused even with force=true.
		lastIngredientRecipes: z.array(lastIngredientRecipeSchema).optional()
	})
	.meta({ id: 'ConflictErrorResponse' });

// SvelteKit's `error(status, 'message')` helper serializes to `{ message }`,
// not the `{ error }` shape the rest of the API returns via json({ error }).
// Routes that throw error() directly (the mobile sign-in endpoints) document
// their failures with this schema instead of errorResponseSchema.
export const messageErrorResponseSchema = z
	.object({
		message: z.string()
	})
	.meta({ id: 'MessageErrorResponse' });
