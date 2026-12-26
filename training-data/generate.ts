/**
 * Validates the training data and writes dist/, which the web app, Android and
 * iOS read in place. Run with `bun run training:generate`; `bun run training:check`
 * (CI-enforced) fails when dist/ is stale. Rules: README.md.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const root = dirname(fileURLToPath(import.meta.url));
const read = (path: string): unknown => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

const text = (max: number) =>
	z
		.string()
		.min(1)
		.max(max)
		.refine((s) => s === s.trim() && !s.includes('ß') && !/\s{2,}/.test(s), 'trim it, no ß');
const localized = (max: number) => z.strictObject({ en: text(max), de: text(max) });
const slug = z
	.string()
	.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
	.max(60)
	.refine((s) => !/^[0-9a-f]{8}-[0-9a-f]{4}-/.test(s), 'looks like a UUID');

const muscleSchema = z.strictObject({
	id: slug,
	name: localized(30),
	detail: localized(60).optional(),
	region: z.enum(['upper-front', 'shoulders', 'back', 'arms', 'core', 'legs', 'neck']),
	parent: slug.optional()
});

const equipment = z.enum([
	'barbell',
	'dumbbell',
	'kettlebell',
	'machine',
	'cable',
	'band',
	'bodyweight',
	'other'
]);

const exerciseSchema = z.strictObject({
	id: slug,
	name: localized(50),
	aka: z.array(text(40)).optional(),
	equipment,
	pattern: slug,
	mode: z.enum(['reps', 'seconds']),
	perSide: z.boolean(),
	muscles: z.record(slug, z.union([z.literal(1), z.literal(0.5)])),
	alsoInvolved: z.array(slug),
	basis: z.enum(['study', 'anatomy', 'convention']),
	measured: z.array(slug),
	howTo: localized(300)
});

const met = z.number().min(1).max(20);
const activitySchema = z.strictObject({
	id: slug,
	name: localized(30),
	aka: z.array(text(40)).optional(),
	appleHealth: z.string().regex(/^[a-z][A-Za-z]+$/),
	healthConnect: z.string().regex(/^[A-Z_]+$/),
	distance: z.boolean(),
	met,
	metByEffort: z.strictObject({ easy: met, moderate: met, hard: met }),
	compendium: z.array(z.string().regex(/^\d{5}$/)).length(3)
});

const seconds = z.number().int().min(0).max(600);
const rulesSchema = z.strictObject({
	patterns: z.record(slug, z.enum(['compound', 'isolation', 'core'])),
	restSec: z.strictObject({
		compound: seconds,
		isolation: seconds,
		core: seconds,
		warmupMax: seconds
	}),
	defaults: z.strictObject({
		sets: z.number().int().positive(),
		reps: z.tuple([z.number().int().positive(), z.number().int().positive()]),
		seconds: seconds,
		cardioMinutes: z.number().int().positive()
	}),
	weightStepKg: z.record(equipment, z.number().positive()),
	cardio: z.strictObject({
		hardFactor: z.number(),
		easyUpToRating: z.number().int(),
		hardFromRating: z.number().int(),
		hardFromMet: met,
		heartCoverage: z.number().max(1),
		moderateFromHeartRate: z.number().max(1),
		hardFromHeartRate: z.number().max(1),
		strollBelowKmh: z.number(),
		strollActivities: z.array(slug),
		ratings: z.strictObject({
			easy: z.number().int(),
			moderate: z.number().int(),
			hard: z.number().int()
		})
	}),
	strengthMet: met
});

const muscles = z.array(muscleSchema).parse(read('muscles.json'));
const exercises = z.array(exerciseSchema).parse(read('exercises.json'));
const activities = z.array(activitySchema).parse(read('activities.json'));
const rules = rulesSchema.parse(read('rules.json'));
const wordList = z
	.strictObject({ en: z.array(z.string()), de: z.array(z.string()) })
	.parse(read('word-list.json'));

const problems: string[] = [];
const problem = (message: string) => problems.push(message);

const unique = (what: string, values: string[]) => {
	const seen = new Set<string>();
	for (const value of values) {
		const key = value.toLowerCase();
		if (seen.has(key)) problem(`${what} "${value}" is there twice`);
		seen.add(key);
	}
};
unique(
	'muscle id',
	muscles.map((m) => m.id)
);
unique(
	'exercise or activity id',
	[...exercises, ...activities].map((e) => e.id)
);
for (const lang of ['en', 'de'] as const) {
	unique(
		`${lang} muscle name`,
		muscles.map((m) => m.name[lang])
	);
	unique(
		`${lang} name`,
		[...exercises, ...activities].map((e) => e.name[lang])
	);
}

const muscleById = new Map(muscles.map((m) => [m.id, m]));
for (const m of muscles) {
	if (m.parent && muscleById.get(m.parent)?.parent !== undefined)
		problem(`${m.id}: parent ${m.parent} is itself a part`);
	if (m.parent && !muscleById.has(m.parent)) problem(`${m.id}: unknown parent ${m.parent}`);
}
for (const e of exercises) {
	const direct = Object.keys(e.muscles);
	for (const id of [...direct, ...e.alsoInvolved, ...e.measured])
		if (!muscleById.has(id)) problem(`${e.id}: unknown muscle ${id}`);
	for (const id of e.alsoInvolved)
		if (direct.includes(id)) problem(`${e.id}: ${id} is counted and also involved`);
	for (const id of direct) {
		const parent = muscleById.get(id)?.parent;
		if (parent && !direct.includes(parent)) problem(`${e.id}: ${id} without ${parent}`);
	}
	if (direct.length + e.alsoInvolved.length === 0) problem(`${e.id}: trains no muscle`);
	if (!rules.patterns[e.pattern]) problem(`${e.id}: unknown pattern ${e.pattern}`);
	if (e.measured.length > 0 && e.basis !== 'study') problem(`${e.id}: measured without a study`);
}
for (const pattern of Object.keys(rules.patterns))
	if (!exercises.some((e) => e.pattern === pattern)) problem(`pattern ${pattern} is not used`);
for (const id of rules.cardio.strollActivities)
	if (!activities.some((a) => a.id === id)) problem(`strollActivities: unknown activity ${id}`);
for (const a of activities) {
	const { easy, moderate, hard } = a.metByEffort;
	if (!(easy <= moderate && moderate <= hard)) problem(`${a.id}: MET values out of order`);
}

const checkWords = (where: string, lang: 'en' | 'de', value: string) => {
	for (const word of wordList[lang])
		if (new RegExp(word, 'iu').test(value)) problem(`${where}: "${value}" matches ${word}`);
};
for (const lang of ['en', 'de'] as const) {
	for (const m of muscles) checkWords(m.id, lang, `${m.name[lang]} ${m.detail?.[lang] ?? ''}`);
	for (const a of activities) checkWords(a.id, lang, a.name[lang]);
	for (const e of exercises) checkWords(e.id, lang, `${e.name[lang]} ${e.howTo[lang]}`);
}

const catalogPath = resolve(root, 'dist/catalog.json');
if (existsSync(catalogPath)) {
	const shipped = z
		.object({ exercises: z.array(z.object({ id: z.string() })) })
		.parse(read('dist/catalog.json')).exercises;
	const now = new Set(exercises.map((e) => e.id));
	for (const { id } of shipped)
		if (!now.has(id)) problem(`${id} was removed or renamed; stored workouts refer to it`);
}

if (problems.length > 0) {
	console.error(problems.join('\n'));
	process.exit(1);
}

const lines = (items: unknown[]) => `[\n${items.map((i) => JSON.stringify(i)).join(',\n')}\n]`;
const files: Record<string, string> = {
	'catalog.json': `{\n"muscles": ${lines(muscles)},\n"exercises": ${lines(
		exercises.map(({ howTo: _howTo, ...rest }) => rest)
	)}\n}\n`,
	'activities.json': `${lines(activities.map(({ compendium: _codes, ...rest }) => rest))}\n`,
	'texts.json': `{\n${exercises
		.map((e) => `${JSON.stringify(e.id)}: ${JSON.stringify(e.howTo)}`)
		.join(',\n')}\n}\n`,
	'rules.json': `${JSON.stringify(rules)}\n`
};

mkdirSync(resolve(root, 'dist'), { recursive: true });
let stale = false;
for (const [name, content] of Object.entries(files)) {
	const path = resolve(root, 'dist', name);
	if (process.argv.includes('--check')) {
		if (!existsSync(path) || readFileSync(path, 'utf8') !== content) {
			console.error(`training-data/dist/${name} is stale, run \`bun run training:generate\``);
			stale = true;
		}
	} else writeFileSync(path, content);
}
if (stale) process.exit(1);
console.log(
	`${exercises.length} exercises, ${activities.length} activities, ${muscles.length} muscles`
);
