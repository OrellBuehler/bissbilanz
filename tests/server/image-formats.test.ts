import { describe, expect, test } from 'vitest';
import sharp from 'sharp';
import { renderThumbnail } from '$lib/server/images';

const picture = () =>
	sharp({ create: { width: 40, height: 40, channels: 3, background: '#ff0000' } });

describe('renderThumbnail input formats', () => {
	test.each(['jpeg', 'png', 'webp', 'gif', 'tiff', 'avif'] as const)('reads %s', async (format) => {
		const out = await renderThumbnail(await picture()[format]().toBuffer());
		expect((await sharp(out).metadata()).format).toBe('webp');
	});

	test('refuses SVG', async () => {
		const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';
		await expect(renderThumbnail(new TextEncoder().encode(svg))).rejects.toMatchObject({
			status: 400
		});
	});
});
