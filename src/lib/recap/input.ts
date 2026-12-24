import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const instant = z.string().nullable().optional();
const amount = z.number().finite();

export const recapInputSchema = z.object({
	year: z.number().int().min(2000).max(2200),
	timeZone: z.string().min(1),
	waterGoalMl: amount.positive().catch(2000),
	earlier: z.object({ days: z.number().int().nonnegative(), foods: z.array(z.string()) }),
	entries: z.array(
		z.object({
			date: isoDate,
			meal: z.string(),
			food: z.string().nullable(),
			name: z.string().nullable(),
			calories: amount,
			protein: amount,
			carbs: amount,
			fat: amount,
			fiber: amount,
			eatenAt: instant,
			supplement: z.boolean().optional()
		})
	),
	weights: z.array(z.object({ date: isoDate, kg: amount.positive() })),
	sleep: z.array(
		z.object({ date: isoDate, minutes: amount.positive(), bedtime: instant, wakeTime: instant })
	),
	supplements: z.array(z.object({ date: isoDate, name: z.string() })),
	water: z.array(z.object({ date: isoDate, ml: amount.nonnegative() })),
	fasts: z.array(z.object({ startedAt: z.string(), endedAt: z.string() }))
});

export type RecapInput = z.infer<typeof recapInputSchema>;
export type RecapEntry = RecapInput['entries'][number];
