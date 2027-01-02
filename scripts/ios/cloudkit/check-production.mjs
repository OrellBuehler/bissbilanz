import { CKEnvironment } from '@apple/cktool.database';
import { api, container, fail, failRequest, schema } from './client.mjs';
import { missingFields, parseSchema } from './schema.ts';

let production;
try {
	const { result } = await api.exportSchema({
		...container,
		environment: CKEnvironment.PRODUCTION
	});
	production = await result.text();
} catch (error) {
	failRequest('Cannot read the CloudKit production schema', error);
}

const needed = parseSchema(schema);
const problems = missingFields(needed, parseSchema(production));
if (problems.length > 0) {
	for (const problem of problems) console.error(problem);
	fail(
		`The CloudKit production schema lacks ${problems.length} of the app's fields or record types. Choose "Deploy Schema Changes…" in the CloudKit Console (docs/release.md, "CloudKit schema"), then re-run the failed jobs.`
	);
}
console.log(`CloudKit production has everything in schema.ckdb (${needed.size} record types).`);
