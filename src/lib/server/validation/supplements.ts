import 'zod-openapi';
import { z } from 'zod';
import { scheduleTypeValues } from '../../supplement-units';
import {
	SCHEDULE_RULE_MAX_LENGTH,
	normalizeScheduleRule,
	parseScheduleRule
} from '../../utils/supplement-schedule';
import { foodCreateSchema } from './foods';

// An ingredient either references an existing food (foodId) or creates a new one (food)
export const ingredientSchema = z
	.object({
		foodId: z.string().uuid().optional(),
		food: foodCreateSchema.optional(),
		servings: z.coerce.number().positive().optional(),
		sortOrder: z.coerce.number().int().optional()
	})
	.meta({
		id: 'SupplementIngredientInput',
		description:
			'An existing food (foodId) or a new one (food). Where a new one states no nutrients (every macro 0, no nutrient value) and is named after a nutrient, the dose in ingredientsText is stored as its amount: "Magnesium", "400 mg" is 400 mg of magnesium, "Vitamin D3", "1000 IU" is 25 µg. On an update, one with the name and dose of a current ingredient keeps that ingredient\'s food and its nutrients.'
	})
	.refine((data) => Boolean(data.foodId) !== Boolean(data.food), {
		message: 'Each ingredient must provide either foodId or food, not both',
		path: ['foodId']
	});

/**
 * Optional local wall-clock reminder times ('HH:MM', 24h). De-duplicated and sorted so the
 * stored order is stable — iOS derives notification identifiers from these, and a reshuffle
 * on every save would churn the whole pending set.
 */
const reminderTimesSchema = z
	.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Reminder times must be HH:MM (24h)'))
	.max(6)
	.transform((times) => [...new Set(times)].sort())
	.optional()
	.nullable();

/**
 * 'anytime' is what the mobile pickers show for "no preferred time" and iOS sends it
 * verbatim; it is normalised to NULL here so those PATCHes don't 400 and silently lose
 * the whole edit (the sync queue drops client errors permanently).
 */
/** Calendar date backing a Postgres `date` column; unvalidated strings 500 on insert. */
const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

export const SCHEDULE_RULE_GRAMMAR =
	'FREQ=DAILY, FREQ=WEEKLY or FREQ=MONTHLY with an optional INTERVAL (up to 365 days, 52 weeks, 12 months); WEEKLY needs BYDAY (MO,TU,WE,TH,FR,SA,SU), MONTHLY needs BYMONTHDAY (1-31, -1 for the last day). Examples: FREQ=DAILY;INTERVAL=3, FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH, FREQ=MONTHLY;BYMONTHDAY=1,15, FREQ=MONTHLY;BYMONTHDAY=-1';

export const SCHEDULE_RULE_DESCRIPTION = `Recurrence rule, a subset of the iCalendar RRULE (RFC 5545), anchored at scheduleStartDate: ${SCHEDULE_RULE_GRAMMAR}. A month without the chosen day (the 31st in April) is skipped. COUNT, UNTIL, WKST, BYMONTH and every other part are refused. Read leniently (case, an RRULE: prefix, part order) and stored and returned in canonical form. When given, it decides the schedule, and scheduleType and scheduleDays are set to the nearest legacy approximation whatever is sent alongside; prefer it over scheduleType.`;

const SCHEDULE_RULE_MESSAGE = `scheduleRule must be an iCalendar RRULE: ${SCHEDULE_RULE_GRAMMAR}`;

export const scheduleRuleSchema = z
	.string()
	.max(SCHEDULE_RULE_MAX_LENGTH, SCHEDULE_RULE_MESSAGE)
	.refine((value) => parseScheduleRule(value) !== null, { message: SCHEDULE_RULE_MESSAGE })
	.transform((value) => normalizeScheduleRule(value) as string)
	.nullable()
	.optional()
	.meta({ description: SCHEDULE_RULE_DESCRIPTION });

const timeOfDaySchema = z
	.enum(['morning', 'noon', 'evening', 'anytime'])
	.transform((value) => (value === 'anytime' ? null : value))
	.nullable()
	.optional();

export const supplementCreateSchema = z
	.object({
		name: z.string().min(1).max(200),
		scheduleType: z.enum(scheduleTypeValues).optional().meta({
			description:
				'Legacy schedule. Required unless scheduleRule is given; ignored when it is (the server then derives it from the rule).'
		}),
		scheduleDays: z.array(z.coerce.number().int().min(0).max(6)).optional().nullable(),
		scheduleStartDate: dateStringSchema.optional().nullable(),
		scheduleRule: scheduleRuleSchema,
		isActive: z.coerce.boolean().optional(),
		sortOrder: z.coerce.number().int().optional(),
		timeOfDay: timeOfDaySchema,
		reminderTimes: reminderTimesSchema,
		ingredients: z.array(ingredientSchema).min(1).max(50)
	})
	.meta({ id: 'SupplementCreate' })
	.superRefine((data, ctx) => {
		const hasRule = (data.scheduleRule ?? null) !== null;
		if (!hasRule && data.scheduleType === undefined) {
			ctx.addIssue({
				code: 'custom',
				message: 'scheduleRule or scheduleType is required',
				path: ['scheduleRule']
			});
		}
		if (
			!hasRule &&
			(data.scheduleType === 'weekly' || data.scheduleType === 'specific_days') &&
			!(data.scheduleDays && data.scheduleDays.length > 0)
		) {
			ctx.addIssue({
				code: 'custom',
				message: 'scheduleDays required for weekly/specific_days schedules',
				path: ['scheduleDays']
			});
		}
	});

export const supplementUpdateSchema = z
	.object({
		name: z.string().min(1).max(200).optional(),
		scheduleType: z.enum(scheduleTypeValues).optional(),
		scheduleDays: z.array(z.coerce.number().int().min(0).max(6)).optional().nullable(),
		scheduleStartDate: dateStringSchema.optional().nullable(),
		scheduleRule: scheduleRuleSchema,
		isActive: z.coerce.boolean().optional(),
		sortOrder: z.coerce.number().int().optional(),
		timeOfDay: timeOfDaySchema,
		reminderTimes: reminderTimesSchema,
		ingredients: z.array(ingredientSchema).min(1).max(50).optional()
	})
	.meta({ id: 'SupplementUpdate' });

export const supplementLogSchema = z
	.object({
		date: dateStringSchema.optional() // defaults to today server-side
	})
	.meta({ id: 'SupplementLogCreate' });
