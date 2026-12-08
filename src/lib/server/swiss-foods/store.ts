import { and, eq, inArray } from 'drizzle-orm';
import { getDB } from '$lib/server/db';
import { swissFoodSearches, swissFoods, type SwissSearchHit } from '$lib/server/schema';

export type StoredSwissSearch = {
	query: string;
	lang: string;
	results: SwissSearchHit[];
	dbVersion: string | null;
	fetchedAt: Date;
};

export type StoredSwissFood = {
	foodId: number;
	lang: string;
	dbid: number;
	name: string;
	category: string | null;
	generic: boolean;
	nutrients: Record<string, number | null>;
	dbVersion: string | null;
	fetchedAt: Date;
};

/** Where the shared cache lives; Postgres in the app, a Map in unit tests. */
export type SwissFoodStore = {
	getSearch(query: string, lang: string): Promise<StoredSwissSearch | null>;
	putSearch(row: StoredSwissSearch): Promise<void>;
	/** Every cached language of these foods. */
	getFoods(foodIds: number[]): Promise<StoredSwissFood[]>;
	putFood(row: StoredSwissFood): Promise<void>;
};

export const postgresSwissFoodStore: SwissFoodStore = {
	async getSearch(query, lang) {
		const [row] = await getDB()
			.select()
			.from(swissFoodSearches)
			.where(and(eq(swissFoodSearches.query, query), eq(swissFoodSearches.lang, lang)));
		return row ?? null;
	},
	async putSearch(row) {
		await getDB()
			.insert(swissFoodSearches)
			.values(row)
			.onConflictDoUpdate({
				target: [swissFoodSearches.query, swissFoodSearches.lang],
				set: { results: row.results, dbVersion: row.dbVersion, fetchedAt: row.fetchedAt }
			});
	},
	async getFoods(foodIds) {
		if (foodIds.length === 0) return [];
		return getDB().select().from(swissFoods).where(inArray(swissFoods.foodId, foodIds));
	},
	async putFood(row) {
		await getDB()
			.insert(swissFoods)
			.values(row)
			.onConflictDoUpdate({
				target: [swissFoods.foodId, swissFoods.lang],
				set: {
					dbid: row.dbid,
					name: row.name,
					category: row.category,
					generic: row.generic,
					nutrients: row.nutrients,
					dbVersion: row.dbVersion,
					fetchedAt: row.fetchedAt
				}
			});
	}
};
