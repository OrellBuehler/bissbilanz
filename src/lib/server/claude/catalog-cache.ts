export type CatalogPricing = {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
};

// Above aboveTokens prompt tokens (input + cache read + cache write) the whole call bills at these prices.
export type CatalogLongPrompt = CatalogPricing & { aboveTokens: number };

export type CatalogEntry = {
	id: string;
	providerModel: string;
	label: string;
	pricing: CatalogPricing;
	longPrompt?: CatalogLongPrompt;
	contextLength: number;
	maxOutputTokens: number | null;
	supportsTools: boolean;
	supportsImages: boolean;
	supportsReasoning: boolean;
	enabled: boolean;
};

let entries = new Map<string, CatalogEntry>();
let loadedAt: number | null = null;

/** The last catalog loaded (claude/catalog.ts); a model missing from it is unknown. */
export const catalogEntry = (id: string): CatalogEntry | undefined => entries.get(id);

export const catalogEntries = (): CatalogEntry[] => [...entries.values()];

export const catalogLoadedAt = (): number | null => loadedAt;

export function replaceCatalog(next: CatalogEntry[], at: number | null = Date.now()): void {
	entries = new Map(next.map((entry) => [entry.id, entry]));
	loadedAt = at;
}

export function markCatalogStale(): void {
	loadedAt = null;
}
