import { readFileSync } from 'node:fs';
import { CKEnvironment, PromisesApi } from '@apple/cktool.database';
import { createConfiguration } from '@apple/cktool.target.nodejs';
import { missingFields, parseSchema } from './schema.ts';

const containerId = 'iCloud.com.bissbilanz.ios';

function fail(message) {
	console.error(`::error::${message}`);
	process.exit(1);
}

const token = process.env.CLOUDKIT_MANAGEMENT_TOKEN?.trim();
const teamId = process.env.APPLE_TEAM_ID?.trim();
if (!token) fail('CLOUDKIT_MANAGEMENT_TOKEN is not set (see docs/release.md, "CloudKit schema").');
if (!teamId) fail('APPLE_TEAM_ID is not set.');

const api = new PromisesApi({
	configuration: createConfiguration(),
	security: { ManagementTokenAuth: token }
});

let production;
try {
	const { result } = await api.exportSchema({
		teamId,
		containerId,
		environment: CKEnvironment.PRODUCTION
	});
	production = await result.text();
} catch (error) {
	if (error.statusCode === 401) {
		fail(
			'CloudKit refused the management token. It lasts one year: create a new one and set the secret again (docs/release.md, "CloudKit schema").'
		);
	}
	fail(`Cannot read the CloudKit production schema: ${error.result?.reason ?? error.message}`);
}

const needed = parseSchema(readFileSync(new URL('schema.ckdb', import.meta.url), 'utf8'));
const problems = missingFields(needed, parseSchema(production));
if (problems.length > 0) {
	for (const problem of problems) console.error(problem);
	fail(
		`The CloudKit production schema lacks ${problems.length} of the app's fields or record types. Deploy scripts/ios/cloudkit/schema.ckdb (docs/release.md, "CloudKit schema"), then re-run the failed jobs.`
	);
}
console.log(`CloudKit production has everything in schema.ckdb (${needed.size} record types).`);
