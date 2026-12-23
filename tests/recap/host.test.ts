import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { buildRecap } from '$lib/recap/build';
import { asBase64, hostPayloadSchema, onHostPayload, postToHost } from '$lib/recap/host';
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

describe('the bridge to the apps', () => {
	afterEach(() => vi.unstubAllGlobals());

	test('messages go to the app that shows the page', () => {
		const ios = vi.fn();
		const android = vi.fn();
		vi.stubGlobal('window', { webkit: { messageHandlers: { recapHost: { postMessage: ios } } } });
		postToHost({ type: 'ready' });
		vi.stubGlobal('window', { RecapAndroid: { postMessage: android } });
		postToHost({ type: 'shareItems', year: 2026, items: ['days'] });
		expect(ios.mock.calls).toEqual([['{"type":"ready"}']]);
		expect(JSON.parse(android.mock.calls[0][0])).toEqual({
			type: 'shareItems',
			year: 2026,
			items: ['days']
		});
	});

	test('a plain browser has nobody to tell', () => {
		vi.stubGlobal('window', {});
		expect(() => postToHost({ type: 'close' })).not.toThrow();
	});

	test('the app hands its data over until the page is gone', () => {
		const page: { recapHost?: { load: (payload: string) => void } } = {};
		vi.stubGlobal('window', page);
		const load = vi.fn();
		const stop = onHostPayload(load);
		page.recapHost!.load('{}');
		expect(load).toHaveBeenCalledWith('{}');
		stop();
		expect(page.recapHost).toBeUndefined();
	});

	test('the image travels as plain base64', async () => {
		class Reader {
			result = '';
			error: Error | null = null;
			onload = () => {};
			onerror = () => {};
			async readAsDataURL(blob: Blob) {
				if (blob.size === 0) return this.onerror();
				this.result = `data:image/png;base64,${btoa(await blob.text())}`;
				this.onload();
			}
		}
		vi.stubGlobal('FileReader', Reader);
		expect(await asBase64(new Blob(['card']))).toBe(btoa('card'));
		await expect(asBase64(new Blob())).rejects.toThrow('could not be read');
	});
});
