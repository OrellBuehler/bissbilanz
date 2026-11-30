import { getDB } from '../db';
import { aiModels, type AiModel } from '../schema';
import {
	catalogEntry,
	catalogLoadedAt,
	markCatalogStale,
	replaceCatalog,
	type CatalogEntry
} from './catalog-cache';

// One server instance writes the catalog and drops the cache on every change;
// the TTL only bounds how long another instance can price with old rows.
export const CATALOG_TTL_MS = 60_000;

let loading: Promise<void> | null = null;

const longPromptOf = (row: AiModel) =>
	row.longPromptAboveTokens != null &&
	row.longInputUsdPerMtok != null &&
	row.longOutputUsdPerMtok != null &&
	row.longCacheReadUsdPerMtok != null &&
	row.longCacheWriteUsdPerMtok != null
		? {
				longPrompt: {
					aboveTokens: row.longPromptAboveTokens,
					input: row.longInputUsdPerMtok,
					output: row.longOutputUsdPerMtok,
					cacheRead: row.longCacheReadUsdPerMtok,
					cacheWrite: row.longCacheWriteUsdPerMtok
				}
			}
		: {};

export const toCatalogEntry = (row: AiModel): CatalogEntry => ({
	id: row.id,
	providerModel: row.providerModel,
	label: row.label,
	pricing: {
		input: row.inputUsdPerMtok,
		output: row.outputUsdPerMtok,
		cacheRead: row.cacheReadUsdPerMtok,
		cacheWrite: row.cacheWriteUsdPerMtok
	},
	...longPromptOf(row),
	contextLength: row.contextLength,
	maxOutputTokens: row.maxOutputTokens,
	supportsTools: row.supportsTools,
	supportsImages: row.supportsImages,
	supportsReasoning: row.supportsReasoning,
	enabled: row.enabled
});

async function reload(): Promise<void> {
	const rows = await getDB().select().from(aiModels);
	replaceCatalog(rows.map(toCatalogEntry));
}

/** Loads the admin's models into the cache pricing and selection read, at most once per TTL. */
export async function loadModelCatalog(now = Date.now()): Promise<void> {
	const at = catalogLoadedAt();
	if (at !== null && now - at < CATALOG_TTL_MS) return;
	loading ??= reload().finally(() => {
		loading = null;
	});
	await loading;
}

export function invalidateModelCatalog(): void {
	markCatalogStale();
}

/** The model's catalog entry after a fresh enough load, or undefined when it is not in the catalog. */
export async function findCatalogModel(id: string): Promise<CatalogEntry | undefined> {
	await loadModelCatalog();
	return catalogEntry(id);
}
