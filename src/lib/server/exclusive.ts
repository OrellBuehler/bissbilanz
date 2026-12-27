let last: Promise<unknown> = Promise.resolve();

/**
 * Runs memory-hungry jobs (building an export, planning a big import) one after the other,
 * whoever asked for them, so that several at once cannot add up to an out-of-memory kill.
 */
export function runExclusive<T>(job: () => Promise<T>): Promise<T> {
	const result = last.then(job, job);
	last = result;
	return result;
}
