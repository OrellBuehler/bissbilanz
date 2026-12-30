export type RecordTypes = Map<string, Map<string, string>>;

const INDEXES = /\s+(QUERYABLE|SORTABLE|SEARCHABLE)\b/g;

export function parseSchema(text: string): RecordTypes {
	const types: RecordTypes = new Map();
	for (const [, name, body] of text.matchAll(/RECORD TYPE "?(\w+)"?\s*\(([\s\S]*?)\n\s*\);/g)) {
		const fields = new Map<string, string>();
		for (const line of body.split('\n')) {
			const field = line.trim().match(/^"?(\w+)"?\s+(.+?),?$/);
			if (!field || field[1] === 'GRANT' || field[1].startsWith('___')) continue;
			fields.set(field[1], field[2].replace(INDEXES, '').trim());
		}
		types.set(name, fields);
	}
	if (types.size === 0) throw new Error('The CloudKit schema has no record types.');
	return types;
}

// How Core Data stores each SwiftData attribute type. Text and data also get an
// asset field for values that are too large for a record.
const FIELD_TYPES: Record<string, { type: string; asset: boolean }> = {
	String: { type: 'STRING', asset: true },
	UUID: { type: 'STRING', asset: true },
	Data: { type: 'BYTES', asset: true },
	'[String]': { type: 'BYTES', asset: true },
	Int: { type: 'INT64', asset: false },
	Bool: { type: 'INT64', asset: false },
	Double: { type: 'DOUBLE', asset: false },
	Date: { type: 'TIMESTAMP', asset: false }
};

function block(source: string, start: RegExp, what: string): string {
	const from = source.search(start);
	if (from === -1) throw new Error(`Cannot find ${what} in the Swift code.`);
	const to = source.indexOf('\n}', from);
	return source.slice(from, to);
}

const references = (source: string) =>
	[...source.matchAll(/\b(\w+)\.self\b/g)].map(([, name]) => name);

export function currentModels(localStore: string, localSchema: string): string[] {
	const version = localStore.match(/Schema\(versionedSchema: (\w+)\.self\)/)?.[1];
	if (!version) throw new Error('Cannot find the current schema version in LocalStore.swift.');
	const models = block(localSchema, new RegExp(`^enum ${version}\\b`, 'm'), version);
	if (!models.includes('LocalStore.dataModels')) {
		throw new Error(`${version} does not list LocalStore.dataModels.`);
	}
	const dataModels = localStore.match(/var dataModels:[^{]*\{([\s\S]*?)\n {4}\}/)?.[1] ?? '';
	const names = [...references(dataModels), ...references(models)];
	if (names.length === 0) throw new Error('Found no models in the Swift code.');
	return names;
}

export function modelFields(source: string, model: string): Map<string, string> {
	const body = block(source, new RegExp(`^@Model\\n(?:\\w+ )*class ${model}\\b`, 'm'), model);
	const fields = new Map([['CD_entityName', 'STRING']]);
	for (const line of body.split('\n')) {
		if (!/^ {4}(@|((private|public|internal|private\(set\)) )*var )/.test(line)) continue;
		const [, name, type, rest] = line.match(/^ {4}var (\w+): ([\w[\]]+)\??(.*)$/) ?? [];
		if (name && rest.trimStart().startsWith('{')) continue;
		const field = type ? FIELD_TYPES[type] : undefined;
		if (!field) {
			throw new Error(`${model}: add "${line.trim()}" to scripts/ios/cloudkit/schema.ts.`);
		}
		fields.set(`CD_${name}`, field.type);
		if (field.asset) fields.set(`CD_${name}_ckAsset`, 'ASSET');
	}
	return fields;
}

export function missingFields(needed: RecordTypes, available: RecordTypes): string[] {
	const problems: string[] = [];
	for (const [record, fields] of needed) {
		const found = available.get(record);
		if (!found) {
			problems.push(`${record}: record type is missing`);
			continue;
		}
		for (const [name, type] of fields) {
			const actual = found.get(name);
			if (!actual) problems.push(`${record}.${name}: ${type} field is missing`);
			else if (actual !== type) problems.push(`${record}.${name}: is ${actual}, expected ${type}`);
		}
	}
	return problems;
}
