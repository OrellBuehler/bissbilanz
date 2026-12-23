import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { buildRecap } from '$lib/recap/build';
import { hostPayloadSchema } from '$lib/recap/host';
import { recapInputSchema } from '$lib/recap/input';
import { fullDiary } from '../helpers/recap-diary';

const fixture = JSON.parse(readFileSync('tests/fixtures/shared/recap-input.json', 'utf8'));

describe('what the apps send', () => {
	test('the shared fixture is a valid input and nothing in it is ignored', () => {
		expect(recapInputSchema.parse(fixture)).toEqual(fixture);
	});

	test('a diary to calculate on the device', () => {
		const payload = hostPayloadSchema.parse({ input: fixture });
		expect(payload).toMatchObject({ preview: false, shareItems: null });
		expect('input' in payload).toBe(true);
	});

	test('a stored review is passed on unchanged', () => {
		const recap = JSON.parse(JSON.stringify(buildRecap(fullDiary())));
		const payload = hostPayloadSchema.parse({ recap, shareItems: ['days'], preview: true });
		expect(payload).toEqual({ recap, shareItems: ['days'], preview: true });
	});

	test('anything else is refused', () => {
		expect(hostPayloadSchema.safeParse({}).success).toBe(false);
		expect(hostPayloadSchema.safeParse({ recap: null }).success).toBe(false);
		expect(hostPayloadSchema.safeParse({ input: { ...fixture, entries: null } }).success).toBe(
			false
		);
	});
});
