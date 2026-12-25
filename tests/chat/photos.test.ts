import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	acceptPhotoFiles,
	conversationPhotoCount,
	pastedImages,
	photoCapacity,
	readPreview
} from '$lib/chat/photos';
import type { ChatMessage } from '$lib/chat/types';

const file = (name: string, type = 'image/png') => new File(['x'], name, { type });

describe('photoCapacity', () => {
	it('is limited by the message, then by the chat', () => {
		expect(photoCapacity(0, 0)).toBe(5);
		expect(photoCapacity(3, 3)).toBe(2);
		expect(photoCapacity(0, 18)).toBe(2);
		expect(photoCapacity(0, 20)).toBe(0);
		expect(photoCapacity(5, 0)).toBe(0);
		expect(photoCapacity(7, 25)).toBe(0);
	});
});

describe('conversationPhotoCount', () => {
	it('counts the image parts of every message', () => {
		const messages = [
			{ parts: [{ type: 'text' }, { type: 'image' }, { type: 'image' }] },
			{ parts: [{ type: 'image' }] },
			{ parts: [] }
		] as ChatMessage[];
		expect(conversationPhotoCount(messages)).toBe(3);
		expect(conversationPhotoCount([])).toBe(0);
	});
});

describe('acceptPhotoFiles', () => {
	it('keeps images up to the capacity and counts the rest as skipped', () => {
		const result = acceptPhotoFiles(
			[file('a.png'), file('notes.txt', 'text/plain'), file('b.jpg', 'image/jpeg'), file('c.png')],
			2
		);
		expect(result.accepted.map((entry) => entry.name)).toEqual(['a.png', 'b.jpg']);
		expect(result.skipped).toBe(2);
	});

	it('takes nothing when nothing fits', () => {
		expect(acceptPhotoFiles([file('a.png')], 0)).toEqual({ accepted: [], skipped: 1 });
	});
});

describe('pastedImages', () => {
	const paste = (files: File[], html = '') =>
		({
			files,
			getData: (type: string) => (type === 'text/html' ? html : '')
		}) as unknown as DataTransfer;
	const stubParser = (textContent: string) =>
		vi.stubGlobal(
			'DOMParser',
			class {
				parseFromString = () => ({ body: { textContent } });
			}
		);

	afterEach(() => vi.unstubAllGlobals());

	it('takes the images of a paste and leaves other files out', () => {
		const images = [file('shot.png'), file('meal.jpg', 'image/jpeg')];
		expect(pastedImages(paste([...images, file('menu.pdf', 'application/pdf')]))).toEqual(images);
	});

	it('takes nothing from a paste without images', () => {
		expect(pastedImages(paste([], '<b>text</b>'))).toEqual([]);
		expect(pastedImages(null)).toEqual([]);
	});

	it('takes an image copied from a web page, whose HTML is only the picture', () => {
		stubParser('\n');
		const image = file('image.png');
		expect(pastedImages(paste([image], '<img src="x">'))).toEqual([image]);
	});

	it('leaves copied text alone that comes with a picture of itself', () => {
		stubParser('Oats 60 g');
		expect(pastedImages(paste([file('image.png')], '<td>Oats 60 g</td>'))).toEqual([]);
	});
});

describe('readPreview', () => {
	it('reads a data URL', async () => {
		expect(await readPreview(file('a.png'))).toBe('data:image/png;base64,eA==');
	});

	it('reads a file larger than one chunk', async () => {
		const big = new File([new Uint8Array(0x8000 * 2 + 5).fill(65)], 'big.png', {
			type: 'image/png'
		});
		const url = await readPreview(big);
		expect(atob(url.split(',')[1])).toBe('A'.repeat(0x8000 * 2 + 5));
	});

	it('rejects when the file cannot be read', async () => {
		const broken = {
			type: 'image/png',
			arrayBuffer: () => Promise.reject(new Error('unreadable'))
		} as unknown as File;
		await expect(readPreview(broken)).rejects.toThrow('unreadable');
	});
});
