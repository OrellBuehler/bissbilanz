const TRANSIENT_PATTERNS = [
	'idle timeout',
	'connection closed',
	'connection terminated',
	'connection refused',
	'connection reset',
	'broken pipe',
	'unexpected eof',
	// The lookup of the database host failed or timed out before a connection
	// was opened (BISSBILANZ-4K).
	'getaddrinfo'
];

/** Returns true for database errors caused by stale, dropped or unopened connections. */
export function isTransientDbError(error: unknown): boolean {
	const msg =
		error instanceof Error
			? (
					error.message + (error.cause instanceof Error ? ' ' + error.cause.message : '')
				).toLowerCase()
			: String(error).toLowerCase();
	return TRANSIENT_PATTERNS.some((p) => msg.includes(p));
}
