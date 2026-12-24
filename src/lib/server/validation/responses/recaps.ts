import 'zod-openapi';
import { z } from 'zod';

const recapSummarySchema = z
	.object({
		year: z.number().int(),
		preview: z
			.boolean()
			.meta({ description: 'An admin looking at the running year before it unlocks.' })
	})
	.meta({ id: 'RecapSummary' });

export const recapsResponseSchema = z
	.object({ recaps: z.array(recapSummarySchema) })
	.meta({ id: 'RecapsResponse' });

export const recapResponseSchema = z
	.object({
		year: z.number().int(),
		preview: z.boolean(),
		finalized: z
			.boolean()
			.meta({ description: 'True once the review is frozen (after 7 January of the next year).' }),
		recap: z.record(z.string(), z.unknown()).meta({
			description:
				'The stored review. Opaque: only the story page reads it; a client passes it on unchanged.'
		}),
		shareItems: z.array(z.string()).nullable().meta({
			description:
				'The lines chosen for the share card; null until the user chose, use the defaults.'
		})
	})
	.meta({ id: 'RecapResponse' });

export const recapUpdateResponseSchema = z
	.object({ shareItems: z.array(z.string()) })
	.meta({ id: 'RecapUpdateResponse' });
