import { browser } from '$app/env';
import * as Sentry from '@sentry/sveltekit';
import { liveQuery } from 'dexie';
import { db } from '$lib/db';
import { api } from '$lib/api/client';
import { pendingIdsFor } from '$lib/stores/offline-queue';
import { withOfflineFallback } from './base';
import type { DexieDayProperties } from '$lib/db/types';
import {
	applyDayPropertiesPatch,
	isDayPropertiesEmpty,
	type DayPropertiesPatch
} from '$lib/utils/day-properties';

function watch(date: string) {
	return liveQuery(() => db.dayProperties.get(date));
}

async function get(date: string): Promise<DexieDayProperties | null> {
	if (!browser) return null;
	const cached = await db.dayProperties.get(date);
	return cached ?? null;
}

async function refresh(date: string): Promise<DexieDayProperties | null> {
	if (!browser) return null;
	try {
		const { data } = await api.GET('/api/day-properties', {
			params: { query: { date } }
		});
		if ((await pendingIdsFor('dayProperties')).has(date)) {
			return (await db.dayProperties.get(date)) ?? null;
		}
		if (data && 'properties' in data && data.properties) {
			const props: DexieDayProperties = {
				date: data.properties.date,
				isFastingDay: data.properties.isFastingDay,
				notes: data.properties.notes ?? null,
				waterMl: data.properties.waterMl ?? null,
				activityCalories: data.properties.activityCalories ?? null,
				activityCaloriesSource: data.properties.activityCaloriesSource ?? null,
				activityNote: data.properties.activityNote ?? null
			};
			await db.dayProperties.put(props);
			return props;
		}
		// No properties for this date — clear cache
		await db.dayProperties.delete(date);
		return null;
	} catch (err) {
		if (!(browser && !navigator.onLine)) {
			Sentry.captureException(err, { extra: { context: 'day-properties-service.refresh' } });
		}
		return null;
	}
}

/**
 * Offline-first PATCH-style update. The Dexie mirror is written first, then the
 * patch is sent (or queued while offline). Only the patch goes to the server —
 * never a DELETE derived from the mirror — because the mirror can be stale
 * (pre-v8 rows, a failed refresh) and would otherwise wipe fields set on
 * another device. The server drops a day that ends up carrying no data, and the
 * mirror mirrors that locally.
 */
async function update(date: string, patch: DayPropertiesPatch): Promise<boolean> {
	if (!browser) return false;

	const previous = (await db.dayProperties.get(date)) ?? null;
	const next = applyDayPropertiesPatch(previous, date, patch) as DexieDayProperties;
	const shouldDelete = isDayPropertiesEmpty(next);

	if (shouldDelete) {
		await db.dayProperties.delete(date);
	} else {
		await db.dayProperties.put(next);
	}

	let ok = false;
	try {
		const result = await withOfflineFallback(
			() => api.PUT('/api/day-properties', { body: { date, ...patch } }),
			{
				method: 'PUT',
				url: '/api/day-properties',
				body: { date, ...patch },
				affectedTable: 'dayProperties',
				affectedId: date
			}
		);
		ok = result.status !== 'error';
	} catch (err) {
		if (!(browser && !navigator.onLine)) {
			Sentry.captureException(err, { extra: { context: 'day-properties-service.update' } });
		}
	}

	if (!ok) {
		// Roll the mirror back so the UI doesn't show a change the server rejected.
		if (previous) await db.dayProperties.put(previous);
		else await db.dayProperties.delete(date);
	}
	return ok;
}

async function setFastingDay(date: string, isFastingDay: boolean): Promise<boolean> {
	return update(date, { isFastingDay });
}

export const dayPropertiesService = {
	get,
	watch,
	refresh,
	update,
	setFastingDay
};
