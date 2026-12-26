/**
 * Narrow type for postgres.js server errors (`PostgresError`), usually exposed
 * as `Error.cause` of Drizzle's `DrizzleQueryError`. `code` carries the
 * SQLSTATE and `constraint_name` the violated constraint.
 */
type PgErrorCause = Error & {
	code?: string;
	constraint_name?: string;
	detail?: string;
};

function isPgErrorCause(value: unknown): value is PgErrorCause {
	return value instanceof Error && value.name === 'PostgresError';
}

/**
 * Extracts a postgres.js server error from a thrown value, whether it was
 * wrapped as `Error.cause` (Drizzle's usual path) or thrown directly.
 */
export function extractPgError(error: unknown): PgErrorCause | null {
	const cause = error instanceof Error ? error.cause : error;
	if (isPgErrorCause(cause)) return cause;
	if (isPgErrorCause(error)) return error;
	return null;
}

/** The constraint a database error violated, or null for any other error. */
export const pgConstraintName = (error: unknown): string | null =>
	extractPgError(error)?.constraint_name ?? null;

/**
 * True for errors raised by the database layer, whose messages embed the SQL
 * and its parameters and must never reach an API or MCP caller.
 */
export function isDatabaseError(error: unknown): boolean {
	return (
		extractPgError(error) !== null ||
		(error instanceof Error &&
			(error.name === 'DrizzleQueryError' || error.message.startsWith('Failed query')))
	);
}
