import 'zod-openapi';
import { z } from 'zod';

export const maintenanceResponseSchema = z
	.object({
		result: z
			.object({
				maintenanceCalories: z.number(),
				rangeLow: z.number().nullable().optional().meta({
					description:
						'Lower end of the likely range of maintenanceCalories (95%, rounded to 50 kcal); null without at least three weigh-ins over a week.'
				}),
				rangeHigh: z.number().nullable().optional().meta({
					description: 'Upper end of the likely range of maintenanceCalories, see rangeLow.'
				}),
				dailyDeficit: z.number(),
				totalEnergyBalance: z.number(),
				fatMassKg: z.number(),
				muscleMassKg: z.number(),
				fatCalories: z.number(),
				muscleCalories: z.number(),
				avgDailyCalories: z.number(),
				weightChangeKg: z.number(),
				days: z.number().int(),
				muscleRatio: z.number()
			})
			.meta({ id: 'MaintenanceResult' }),
		meta: z
			.object({
				weightEntries: z.number().int(),
				foodEntryDays: z.number().int(),
				totalDays: z.number().int(),
				coverage: z.number(),
				firstWeight: z.number(),
				lastWeight: z.number(),
				startDate: z.string(),
				endDate: z.string()
			})
			.meta({ id: 'MaintenanceMeta' })
	})
	.meta({ id: 'MaintenanceResponse' });
