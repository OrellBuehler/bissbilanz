import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import {
	currentModels,
	missingFields,
	modelFields,
	parseSchema
} from '../../scripts/ios/cloudkit/schema';

const root = path.resolve(__dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const swift = (file: string) => read(`mobile/iosApp/PhoneShared/${file}`);

describe('CloudKit schema', () => {
	test('has every record type and field of the iOS models', () => {
		const source = [
			swift('Persistence/LocalModels.swift'),
			swift('Sync/PendingSyncOperation.swift'),
			swift('Sync/BulkUploadJob.swift')
		].join('\n');
		const models = currentModels(
			swift('Persistence/LocalStore.swift'),
			swift('Persistence/LocalSchema.swift')
		);
		expect(models).toContain('LocalEntry');
		expect(models).toContain('PendingSyncOperation');

		const needed = new Map(models.map((model) => [`CD_${model}`, modelFields(source, model)]));
		expect(
			missingFields(needed, parseSchema(read('scripts/ios/cloudkit/schema.ckdb'))),
			'Add these to scripts/ios/cloudkit/schema.ckdb and deploy it before the release (docs/release.md, "CloudKit schema")'
		).toEqual([]);
	});

	test('reads stored attributes and skips computed ones', () => {
		const source = `@Model
final class Meal {
    var name: String = ""
    var note: Data?
    var count: Int = 0
    var title: String { name }
    var label: String? {
        name
    }

    init() {}
}
`;
		expect(Object.fromEntries(modelFields(source, 'Meal'))).toEqual({
			CD_entityName: 'STRING',
			CD_name: 'STRING',
			CD_name_ckAsset: 'ASSET',
			CD_note: 'BYTES',
			CD_note_ckAsset: 'ASSET',
			CD_count: 'INT64'
		});
	});

	test('refuses attributes it cannot map', () => {
		const model = (line: string) => `@Model\nfinal class Meal {\n    ${line}\n}\n`;
		expect(() => modelFields(model('var kind: MealKind = .lunch'), 'Meal')).toThrow('kind');
		expect(() => modelFields(model('var count = 0'), 'Meal')).toThrow('count');
		expect(() => modelFields(model('@Relationship var foods: [Food] = []'), 'Meal')).toThrow(
			'foods'
		);
		expect(() => modelFields(model('var name: String = ""'), 'Food')).toThrow('Food');
	});

	test('parses CloudKit exports without system fields, grants and indexes', () => {
		const schema = parseSchema(`DEFINE SCHEMA

    RECORD TYPE CD_Meal (
        CD_name         STRING QUERYABLE SORTABLE,
        CD_tags         LIST<INT64>,
        "___recordID"   REFERENCE QUERYABLE,
        GRANT WRITE TO "_creator",
        GRANT READ TO "_world"
    );
`);
		expect(Object.fromEntries(schema.get('CD_Meal') ?? [])).toEqual({
			CD_name: 'STRING',
			CD_tags: 'LIST<INT64>'
		});
		expect(() => parseSchema('')).toThrow('no record types');
	});

	test('names missing record types, missing fields and wrong types', () => {
		const needed = new Map([
			['CD_Meal', new Map([['CD_name', 'STRING']])],
			[
				'CD_Food',
				new Map([
					['CD_name', 'STRING'],
					['CD_count', 'INT64']
				])
			]
		]);
		const available = new Map([
			[
				'CD_Food',
				new Map([
					['CD_count', 'DOUBLE'],
					['CD_old', 'STRING']
				])
			]
		]);
		expect(missingFields(needed, available)).toEqual([
			'CD_Meal: record type is missing',
			'CD_Food.CD_name: STRING field is missing',
			'CD_Food.CD_count: is DOUBLE, expected INT64'
		]);
	});
});
