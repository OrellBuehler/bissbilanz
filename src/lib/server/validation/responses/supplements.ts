import 'zod-openapi';
import { z } from 'zod';
import { SCHEDULE_RULE_GRAMMAR } from '../supplements';
import { foodKindField, nutrientFields, ratingResponseFields } from './foods';

// The whole foods row of the ingredient. Everything after ingredientsText was
// sent before it was documented, so it stays optional for cached copies.
const backingFoodSchema = z
	.object({
		id: z.string().uuid(),
		name: z.string(),
		brand: z.string().nullable(),
		kind: foodKindField,
		servingSize: z.number(),
		servingUnit: z.string(),
		calories: z.number(),
		protein: z.number(),
		carbs: z.number(),
		fat: z.number(),
		fiber: z.number(),
		ingredientsText: z.string().nullable().optional(),
		userId: z.string().uuid().optional(),
		...nutrientFields,
		barcode: z.string().nullable().optional(),
		isFavorite: z.boolean().optional(),
		...ratingResponseFields,
		nutriScore: z.string().nullable().optional(),
		novaGroup: z.number().int().nullable().optional(),
		additives: z.array(z.string()).nullable().optional(),
		imageUrl: z.string().nullable().optional(),
		offCheckedAt: z.string().nullable().optional(),
		createdAt: z.string().nullable().optional(),
		updatedAt: z.string().nullable().optional(),
		serverModifiedAt: z.string().optional()
	})
	.passthrough()
	.meta({ id: 'SupplementBackingFood' });

const supplementIngredientSchema = z
	.object({
		id: z.string().uuid(),
		supplementId: z.string().uuid(),
		foodId: z.string().uuid(),
		servings: z.number(),
		sortOrder: z.number().int(),
		food: backingFoodSchema
	})
	.meta({ id: 'SupplementIngredient' });

const supplementSchema = z
	.object({
		id: z.string().uuid(),
		userId: z.string().uuid(),
		name: z.string(),
		scheduleType: z.enum(['daily', 'every_other_day', 'weekly', 'specific_days']),
		scheduleDays: z.array(z.number().int()).nullable(),
		scheduleStartDate: z.string().nullable(),
		// Optional and nullable, not just a string: cached copies from older builds lack it, and a row
		// whose legacy fields cannot be read keeps it null.
		scheduleRule: z
			.string()
			.nullable()
			.optional()
			.meta({
				description: `The schedule as a recurrence rule, a subset of the iCalendar RRULE (RFC 5545) anchored at scheduleStartDate: ${SCHEDULE_RULE_GRAMMAR}. Always filled in canonical form by the server (the stored rule, or the one scheduleType and scheduleDays describe), so a client reads it first and falls back to scheduleType and scheduleDays only when it is absent or unreadable. scheduleType and scheduleDays carry the nearest legacy approximation (due at least as often) for builds that do not know the rule.`
			}),
		isActive: z.boolean().default(true),
		sortOrder: z.number().int(),
		timeOfDay: z.enum(['morning', 'noon', 'evening']).nullable(),
		// Optional, not just nullable: staying out of OpenAPI `required` keeps generated
		// mobile models defaulted, so a device decoding pre-upgrade cached JSON still works.
		reminderTimes: z.array(z.string()).nullable().optional(),
		createdAt: z.string().optional(),
		updatedAt: z.string().optional(),
		ingredients: z.array(supplementIngredientSchema),
		lastRemindedAt: z.string().nullable().optional().meta({
			description:
				'Server-owned: the minute the server last sent a web push reminder for this supplement; null if never. The apps schedule their own notifications and do not need it.'
		})
	})
	.meta({ id: 'Supplement' });

const checklistItemSchema = z
	.object({
		supplement: supplementSchema,
		taken: z.boolean(),
		takenAt: z.string().nullable()
	})
	.meta({ id: 'SupplementChecklistItem' });

const supplementLogSchema = z
	.object({
		supplementId: z.string().uuid(),
		date: z.string(),
		takenAt: z.string(),
		entryIds: z.array(z.string().uuid())
	})
	.meta({ id: 'SupplementLog' });

const historyItemSchema = z
	.object({
		supplementId: z.string().uuid(),
		supplementName: z.string(),
		date: z.string(),
		takenAt: z.string()
	})
	.meta({ id: 'SupplementHistoryItem' });

export const supplementsListResponseSchema = z
	.object({
		supplements: z.array(supplementSchema)
	})
	.meta({ id: 'SupplementsListResponse' });

export const supplementResponseSchema = z
	.object({
		supplement: supplementSchema
	})
	.meta({ id: 'SupplementResponse' });

export const supplementChecklistResponseSchema = z
	.object({
		checklist: z.array(checklistItemSchema),
		date: z.string()
	})
	.meta({ id: 'SupplementChecklistResponse' });

export const supplementLogResponseSchema = z
	.object({
		log: supplementLogSchema
	})
	.meta({ id: 'SupplementLogResponse' });

export const supplementHistoryResponseSchema = z
	.object({
		history: z.array(historyItemSchema)
	})
	.meta({ id: 'SupplementHistoryResponse' });
