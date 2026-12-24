import 'zod-openapi';
import { z } from 'zod';
import { SHARE_ITEMS } from '$lib/recap/share';

export const recapYearSchema = z.object({
	year: z.coerce.number().int().min(2000).max(2200)
});

export const recapUpdateSchema = z
	.object({
		shareItems: z
			.array(z.enum(SHARE_ITEMS.map((item) => item.key)))
			.max(SHARE_ITEMS.length)
			.meta({ description: 'The lines the share card carries; an empty list shares none.' })
	})
	.meta({ id: 'RecapUpdate' });
