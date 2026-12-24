import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';
import { api } from '$lib/api/client';
import type { ShareItem } from '$lib/recap/share';
import type { Recap } from '$lib/recap/types';

export type RecapSummary = { year: number; preview: boolean };
export type LoadedRecap =
	| { kind: 'ready'; recap: Recap; shareItems: string[] | null; preview: boolean }
	| { kind: 'missing' }
	| { kind: 'failed' };

function report(error: unknown, context: string): void {
	if (browser && navigator.onLine) Sentry.captureException(error, { extra: { context } });
}

async function list(): Promise<RecapSummary[]> {
	try {
		const { data } = await api.GET('/api/recaps');
		return data?.recaps ?? [];
	} catch (error) {
		report(error, 'recap-service.list');
		return [];
	}
}

async function get(year: number): Promise<LoadedRecap> {
	try {
		const { data, response } = await api.GET('/api/recaps/{year}', {
			params: { path: { year } }
		});
		if (data)
			return {
				kind: 'ready',
				recap: data.recap as Recap,
				shareItems: data.shareItems,
				preview: data.preview
			};
		return { kind: response.status === 404 || response.status === 400 ? 'missing' : 'failed' };
	} catch (error) {
		report(error, 'recap-service.get');
		return { kind: 'failed' };
	}
}

async function saveShareItems(year: number, shareItems: ShareItem[]): Promise<void> {
	try {
		await api.PATCH('/api/recaps/{year}', { params: { path: { year } }, body: { shareItems } });
	} catch (error) {
		report(error, 'recap-service.saveShareItems');
	}
}

export const recapService = { list, get, saveShareItems };
