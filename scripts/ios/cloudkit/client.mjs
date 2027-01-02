import { readFileSync } from 'node:fs';
import { PromisesApi } from '@apple/cktool.database';
import { createConfiguration } from '@apple/cktool.target.nodejs';

export const schema = readFileSync(new URL('schema.ckdb', import.meta.url), 'utf8');

export function fail(message) {
	console.error(`::error::${message}`);
	process.exit(1);
}

const token = process.env.CLOUDKIT_MANAGEMENT_TOKEN?.trim();
const teamId = process.env.APPLE_TEAM_ID?.trim();
if (!token) fail('CLOUDKIT_MANAGEMENT_TOKEN is not set (see docs/release.md, "CloudKit schema").');
if (!teamId) fail('APPLE_TEAM_ID is not set.');

export const container = { teamId, containerId: 'iCloud.com.bissbilanz.ios' };

export const api = new PromisesApi({
	configuration: createConfiguration(),
	security: { ManagementTokenAuth: token }
});

export function failRequest(what, error) {
	if (error.statusCode === 401) {
		fail(
			'CloudKit refused the management token. It lasts one year: create a new one and set the secret again (docs/release.md, "CloudKit schema").'
		);
	}
	fail(`${what}: ${error.result?.reason ?? error.message}`);
}
