import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { withoutWorkouts } from './go-only';
import type { Answer, Scenario } from './scenario';

export type ArchiveEntry = {
	name: string;
	method: number;
	flag: number;
	/** The day of the entry; the time of day differs by the seconds between the servers. */
	day: number;
	offset: number;
	packed: Buffer;
	data: Buffer;
};

/** The entries of an archive with neither zip64 records nor a comment, in directory order. */
export const readArchive = (bytes: Uint8Array): ArchiveEntry[] => {
	const zip = Buffer.from(bytes);
	const end = zip.length - 22;
	if (end < 0 || zip.readUInt32LE(end) !== 0x06054b50) throw new Error('not an archive');
	const entries: ArchiveEntry[] = [];
	let at = zip.readUInt32LE(end + 16);
	for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
		const offset = zip.readUInt32LE(at + 42);
		const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
		const packed = zip.subarray(start, start + zip.readUInt32LE(at + 20));
		const method = zip.readUInt16LE(at + 10);
		entries.push({
			name: zip.subarray(at + 46, at + 46 + zip.readUInt16LE(at + 28)).toString(),
			method,
			flag: zip.readUInt16LE(at + 8),
			day: zip.readUInt16LE(at + 14),
			offset,
			packed,
			data: method === 0 ? packed : inflateRawSync(packed)
		});
		at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
	}
	return entries;
};

const hash = (data: Buffer) => `${data.length} ${createHash('sha256').update(data).digest('hex')}`;

const isText = (name: string) => /\.(txt|json|csv)$/.test(name);

/**
 * Compares two archive answers unpacked: the same entries in the same order, with the
 * same method, day and contents, and the same packed bytes wherever the contents are
 * byte for byte the same.
 */
export const sameArchives =
	(t: Scenario, o: { anyImageOrder?: boolean } = {}) =>
	(ts: Answer, go: Answer) => {
		if (ts.status !== 200) return ts.text === go.text ? [] : [`ts: ${ts.text}\n    go: ${go.text}`];
		const a = readArchive(ts.bytes);
		const shortened = new Set<string>();
		const b = readArchive(go.bytes).flatMap((entry) => {
			if (!isText(entry.name)) return [entry];
			const whole = entry.data.toString();
			const text = withoutWorkouts(entry.name, whole);
			if (text === undefined) return [];
			if (text === whole) return [entry];
			shortened.add(entry.name);
			return [{ ...entry, data: Buffer.from(text) }];
		});
		// Files read at once reach the archive in the order the reads finish in.
		const sorted = <T>(rows: T[], name: (row: T) => string) => {
			if (!o.anyImageOrder) return rows;
			const images = rows.filter((row) => name(row).startsWith('images/'));
			images.sort((x, y) => name(x).localeCompare(name(y)));
			let next = 0;
			return rows.map((row) => (name(row).startsWith('images/') ? images[next++] : row));
		};
		const directory = (entries: ArchiveEntry[]) =>
			sorted(entries, (e) => e.name).map((e) => [e.name, e.method, e.flag, e.day]);
		const layout = (entries: ArchiveEntry[]) =>
			sorted(
				[...entries].sort((x, y) => x.offset - y.offset).map((e) => e.name),
				(name) => name
			);
		t.same('directory of the archive', directory(a), directory(b));
		t.same('order of the data in the archive', layout(a), layout(b));
		const lines: string[] = [];
		for (const left of a) {
			const right = b.find((e) => e.name === left.name);
			if (!right) continue;
			if (isText(left.name)) t.same(left.name, left.data.toString(), right.data.toString());
			else if (hash(left.data) !== hash(right.data)) lines.push(`${left.name}: contents differ`);
			if (shortened.has(left.name)) continue;
			if (left.data.equals(right.data) && !left.packed.equals(right.packed)) {
				lines.push(`${left.name}: the same contents, packed differently`);
			}
		}
		return lines;
	};
