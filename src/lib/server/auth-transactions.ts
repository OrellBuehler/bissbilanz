/**
 * Short-lived server-side state for auth flows.
 *
 * Used where the browser cannot carry our cookies back: the mobile flow (the app
 * holds no cookies) and Apple's form_post callback, which arrives as a cross-site
 * POST and therefore without our SameSite=Lax cookies.
 *
 * In-memory, so a restart mid-login invalidates pending flows and the user has to
 * start over. Acceptable for a single-instance deployment.
 */
export type TtlStore<T> = {
	set: (key: string, value: T, ttlMs?: number) => void;
	/** The live entry, left in place; for flows that allow more than one attempt. */
	peek: (key: string) => T | undefined;
	consume: (key: string) => T | undefined;
};

export function createTtlStore<T extends object>(defaultTtlMs: number): TtlStore<T> {
	const entries = new Map<string, { value: T; expiresAt: number }>();

	const cleanup = () => {
		const now = Date.now();
		for (const [key, entry] of entries) {
			if (entry.expiresAt < now) entries.delete(key);
		}
	};

	return {
		set(key, value, ttlMs = defaultTtlMs) {
			cleanup();
			entries.set(key, { value, expiresAt: Date.now() + ttlMs });
		},
		peek(key) {
			const entry = entries.get(key);
			return entry && entry.expiresAt >= Date.now() ? entry.value : undefined;
		},
		consume(key) {
			const entry = entries.get(key);
			entries.delete(key);
			if (!entry || entry.expiresAt < Date.now()) return undefined;
			return entry.value;
		}
	};
}

export type WebAuthTransaction = {
	nonce: string;
	provider: string;
	/** 'link' connects the identity to an already signed-in user instead of signing in. */
	flow: 'login' | 'link';
	/** Captured when the flow starts, because Apple's POST callback has no session cookie. */
	userId?: string;
	/** The language of that person's pages, where the flow returns to. */
	locale?: string | null;
};

const WEB_TRANSACTION_TTL_MS = 10 * 60 * 1000;

const webTransactions = createTtlStore<WebAuthTransaction>(WEB_TRANSACTION_TTL_MS);

export function storeWebTransaction(state: string, transaction: WebAuthTransaction) {
	webTransactions.set(state, transaction);
}

export function consumeWebTransaction(state: string): WebAuthTransaction | undefined {
	return webTransactions.consume(state);
}
