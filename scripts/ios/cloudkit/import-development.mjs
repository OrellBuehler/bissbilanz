import { CKEnvironment } from '@apple/cktool.database';
import { File } from '@apple/cktool.target.nodejs';
import { api, container, failRequest, schema } from './client.mjs';

try {
	await api.importSchema({
		...container,
		environment: CKEnvironment.DEVELOPMENT,
		file: new File([schema], 'schema.ckdb')
	});
} catch (error) {
	failRequest('CloudKit did not import the schema into development', error);
}
console.log("Imported schema.ckdb into CloudKit's development environment.");
