import { api } from '$lib/api/client';
import { needed } from '$lib/api/load';
import { daysAgo, today } from '$lib/utils/dates';
import type { PageLoad } from './$types';

export const load: PageLoad = async () => {
	const weight = await needed(
		api.GET('/api/weight', { params: { query: { from: daysAgo(30), to: today() } } })
	);
	return { initialChartData: 'data' in weight ? weight.data : [] };
};
