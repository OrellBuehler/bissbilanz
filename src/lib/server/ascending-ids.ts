import { randomUUID } from 'node:crypto';

/** Ids for rows written at once: these share their time, so a list goes by the id. */
export const ascendingIds = (count: number): string[] =>
	Array.from({ length: count }, () => randomUUID() as string).sort();
