import { randomUUID } from 'node:crypto';
import { open, unlink, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, Zip, ZipDeflate } from 'fflate';

const WRITE_BYTES = 256 * 1024;
const READ_BYTES = 256 * 1024;
const IDLE_MS = 5 * 60_000;

export type ZipEntry = {
	write: (content: string | Uint8Array) => Promise<void>;
	close: () => Promise<void>;
};

/** `stored` skips the compression, for content that is compressed already. */
export type AddZipEntry = (name: string, options?: { stored?: boolean }) => ZipEntry;

export type ByteStream = ReadableStream<Uint8Array<ArrayBuffer>>;

/**
 * Builds a zip in a temporary file and streams it, so its size does not matter to the memory.
 * Several entries can be open at once; what comes after the first open one waits in memory,
 * compressed.
 *
 * The file has no name any more once it is open: its space is free again when the stream ends, is
 * cancelled or is left unread, and also when the process dies.
 */
export async function writeZipFile(
	build: (add: AddZipEntry) => Promise<void>
): Promise<ByteStream> {
	const path = join(tmpdir(), `bissbilanz-${randomUUID()}.zip`);
	const file = await open(path, 'wx+', 0o600);
	try {
		await unlink(path);
		return streamFile(file, await fillZip(file, build));
	} catch (error) {
		await file.close();
		throw error;
	}
}

async function fillZip(
	file: FileHandle,
	build: (add: AddZipEntry) => Promise<void>
): Promise<number> {
	let pending: Uint8Array[] = [];
	let pendingBytes = 0;
	let size = 0;
	let failure: Error | null = null;
	const finished = Promise.withResolvers<void>();

	const zip = new Zip((error, chunk, final) => {
		if (error) {
			failure ??= error;
		} else {
			pending.push(chunk);
			pendingBytes += chunk.length;
		}
		if (error || final) finished.resolve();
	});

	const flush = async (threshold: number) => {
		if (failure) throw failure;
		if (pendingBytes <= threshold) return;
		const bytes = Buffer.concat(pending, pendingBytes);
		pending = [];
		pendingBytes = 0;
		for (let done = 0; done < bytes.length;) {
			const { bytesWritten } = await file.write(bytes, done, bytes.length - done, size);
			done += bytesWritten;
			size += bytesWritten;
		}
	};

	await build((name, { stored = false } = {}) => {
		// Level 0 rather than the zip method "stored": sizes follow the data here, which some
		// readers only accept for deflated entries.
		const entry = new ZipDeflate(name, { level: stored ? 0 : 6 });
		zip.add(entry);
		return {
			write: async (content) => {
				entry.push(typeof content === 'string' ? strToU8(content) : content);
				await flush(WRITE_BYTES);
			},
			close: async () => {
				entry.push(new Uint8Array(0), true);
				await flush(WRITE_BYTES);
			}
		};
	});
	zip.end();
	await finished.promise;
	await flush(0);
	return size;
}

function streamFile(file: FileHandle, size: number): ByteStream {
	let position = 0;
	let idle: ReturnType<typeof setTimeout>;
	const close = async () => {
		clearTimeout(idle);
		await file.close();
	};
	return new ReadableStream(
		{
			start(controller) {
				idle = setTimeout(() => {
					controller.error(new Error('The download stalled'));
					void file.close();
				}, IDLE_MS);
				idle.unref();
			},
			async pull(controller) {
				idle.refresh();
				try {
					const buffer = new Uint8Array(Math.min(READ_BYTES, size - position));
					const { bytesRead } = await file.read(buffer, 0, buffer.length, position);
					if (bytesRead === 0) throw new Error('The temporary file ended early');
					position += bytesRead;
					controller.enqueue(buffer.subarray(0, bytesRead));
				} catch (error) {
					await close();
					throw error;
				}
				if (position === size) {
					await close();
					controller.close();
				}
			},
			cancel: close
		},
		{ highWaterMark: 0 }
	);
}
