import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { canShareImages, shareImage } from '$lib/recap/share-image';

const image = new Blob(['card'], { type: 'image/png' });
const link = { href: '', download: '', click: vi.fn() };

beforeEach(() => {
	vi.useFakeTimers();
	Object.assign(link, { href: '', download: '' });
	link.click.mockClear();
	vi.stubGlobal('document', { createElement: () => link });
	vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:card');
	vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('sharing the card', () => {
	test('uses the share sheet where it takes images', async () => {
		const share = vi.fn(async (_data: { files: File[] }) => {});
		vi.stubGlobal('navigator', { share, canShare: () => true });
		await shareImage(image, 'review.png');
		const [file] = share.mock.calls[0][0].files;
		expect([file.name, file.type]).toEqual(['review.png', 'image/png']);
		expect(await file.text()).toBe('card');
		expect(link.click).not.toHaveBeenCalled();
	});

	test('downloads it elsewhere and frees the address later', async () => {
		vi.stubGlobal('navigator', { canShare: () => false });
		await shareImage(image, 'review.png');
		expect(link).toMatchObject({ href: 'blob:card', download: 'review.png' });
		expect(link.click).toHaveBeenCalledOnce();
		expect(URL.revokeObjectURL).not.toHaveBeenCalled();
		vi.runAllTimers();
		expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:card');
	});

	test('a browser without the api cannot share images', () => {
		vi.stubGlobal('navigator', {});
		expect(canShareImages()).toBe(false);
		vi.stubGlobal('navigator', undefined);
		expect(canShareImages()).toBe(false);
	});
});
