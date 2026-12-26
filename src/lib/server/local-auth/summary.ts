import type { Passkey } from '../db';

export const passkeySummary = (passkey: Passkey) => ({
	id: passkey.id,
	name: passkey.name,
	synced: passkey.backedUp,
	createdAt: passkey.createdAt.toISOString(),
	lastUsedAt: passkey.lastUsedAt?.toISOString() ?? null
});

const DEVICES: [RegExp, string][] = [
	[/iPhone/, 'iPhone'],
	[/iPad/, 'iPad'],
	[/Android/, 'Android'],
	[/Macintosh|Mac OS X/, 'Mac'],
	[/Windows/, 'Windows'],
	[/CrOS/, 'Chromebook'],
	[/Linux/, 'Linux']
];

/** A first name for a passkey, after the device it was made on. */
export const deviceName = (userAgent: string): string =>
	DEVICES.find(([pattern]) => pattern.test(userAgent))?.[1] ?? 'Passkey';
