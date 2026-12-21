import { describe, expect, it } from 'vitest';
import {
	acceptPhotoFiles,
	conversationPhotoCount,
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
