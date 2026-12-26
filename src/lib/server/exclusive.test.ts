import { describe, expect, test } from 'vitest';
import { runExclusive } from './exclusive';

describe('runExclusive', () => {
	test('runs one job at a time, in order, and goes on after a failure', async () => {
		const log: string[] = [];
		const job = (name: string, fails = false) =>
			runExclusive(async () => {
				log.push(`${name} starts`);
				await new Promise((resolve) => setTimeout(resolve, 5));
				log.push(`${name} ends`);
				if (fails) throw new Error(name);
				return name;
			});

		const results = await Promise.allSettled([job('a'), job('b', true), job('c')]);

		expect(log).toEqual(['a starts', 'a ends', 'b starts', 'b ends', 'c starts', 'c ends']);
		expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
	});
});
