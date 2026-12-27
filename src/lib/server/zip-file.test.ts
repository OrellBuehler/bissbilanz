import { describe, expect, test, vi } from 'vitest';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { strFromU8, unzipSync } from 'fflate';
import { writeZipFile, type ByteStream } from './zip-file';

const read = async (zip: ByteStream) => new Uint8Array(await new Response(zip).arrayBuffer());

const temporaryFiles = async () =>
	(await readdir(tmpdir())).filter((name) => /^bissbilanz-.*\.zip$/.test(name));

describe('writeZipFile', () => {
	test('writes entries that are open at the same time', async () => {
		const zip = await writeZipFile(async (add) => {
			const first = add('first.json');
			const second = add('second.csv');
			await first.write('{"name":');
			await second.write('größe\r\n');
			await first.write('"Müsli"}');
			await second.close();
			await first.close();
			const empty = add('empty.txt');
			await empty.close();
		});

		const entries = unzipSync(await read(zip));
		expect(Object.keys(entries)).toEqual(['first.json', 'second.csv', 'empty.txt']);
		expect(strFromU8(entries['first.json'])).toBe('{"name":"Müsli"}');
		expect(strFromU8(entries['second.csv'])).toBe('größe\r\n');
		expect(entries['empty.txt']).toHaveLength(0);
	});

	test('keeps content larger than its buffers intact', async () => {
		const photo = new Uint8Array(1_500_000).map((_, index) => (index * 7919) % 251);
		const lines = Array.from({ length: 40 }, (_, index) => `${index},`.repeat(9_000));
		const zip = await writeZipFile(async (add) => {
			const text = add('text.csv');
			for (const line of lines) await text.write(line);
			await text.close();
			const image = add('images/a.webp', { stored: true });
			await image.write(photo);
			await image.close();
		});

		const bytes = await read(zip);
		expect(bytes.length).toBeGreaterThan(photo.length);
		const entries = unzipSync(bytes);
		expect(strFromU8(entries['text.csv'])).toBe(lines.join(''));
		expect(entries['images/a.webp']).toEqual(photo);
	});

	test('leaves no temporary file behind', async () => {
		const before = await temporaryFiles();
		const zip = await writeZipFile(async (add) => {
			await add('a.txt').close();
		});
		expect(await temporaryFiles()).toEqual(before);
		await zip.cancel();

		await expect(
			writeZipFile(async () => {
				throw new Error('database gone');
			})
		).rejects.toThrow('database gone');
		expect(await temporaryFiles()).toEqual(before);
	});

	test('gives up on a download nobody reads', async () => {
		vi.useFakeTimers();
		try {
			const zip = await writeZipFile(async (add) => {
				const text = add('a.bin', { stored: true });
				await text.write(new Uint8Array(600_000));
				await text.close();
			});
			const reader = zip.getReader();
			expect((await reader.read()).done).toBe(false);
			vi.advanceTimersByTime(5 * 60_000);
			await expect(reader.read()).rejects.toThrow('The download stalled');
		} finally {
			vi.useRealTimers();
		}
	});
});
