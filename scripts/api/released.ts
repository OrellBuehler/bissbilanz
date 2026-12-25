import { isDeepStrictEqual } from 'node:util';
import {
	CLIENT_PLATFORMS,
	compareVersions,
	parseVersion,
	type ClientPlatform
} from '../../src/lib/client-version';

/** The first release whose apps send their version, so the first the server can ask to update. */
export const FIRST_VERSIONED_RELEASE = '1.52.0';

type Version = [number, number, number];
export type ShippedWrite = { name: string; client: string };

const version = (value: string): Version => {
	const parsed = parseVersion(value);
	if (!parsed) throw new Error(`Not a version: ${value}`);
	return parsed;
};

/** The lowest version some platform may still use. */
export function oldestServed(minimums: Partial<Record<ClientPlatform, string>>): string {
	const [oldest] = CLIENT_PLATFORMS.map(
		(platform) => minimums[platform] ?? FIRST_VERSIONED_RELEASE
	).sort((a, b) => compareVersions(version(a), version(b)));
	return compareVersions(version(oldest), version(FIRST_VERSIONED_RELEASE)) < 0
		? FIRST_VERSIONED_RELEASE
		: oldest;
}

/** Release tags from the oldest served version on, oldest first. */
export const servedReleases = (tags: string[], oldest: string): string[] =>
	tags
		.filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
		.filter((tag) => compareVersions(version(tag), version(oldest)) >= 0)
		.sort((a, b) => compareVersions(version(a), version(b)));

/** Recorded writes of a client the server may still serve that were edited or removed. */
export const lostWrites = (
	base: ShippedWrite[],
	head: ShippedWrite[],
	minimums: Partial<Record<ClientPlatform, string>>
): ShippedWrite[] =>
	base.filter((write) => {
		const [platform, sentBy] = write.client.split(' ') as [ClientPlatform, string];
		const minimum = minimums[platform];
		const lockedOut = minimum && compareVersions(version(sentBy), version(minimum)) < 0;
		return !lockedOut && !head.some((other) => isDeepStrictEqual(other, write));
	});
