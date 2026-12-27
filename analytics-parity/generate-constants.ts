/**
 * Generates the cross-language analytics constants from constants.json and the
 * food word lists of the meal plan from food-groups.json — the single sources of
 * truth shared by the TS server/web and the Kotlin mobile code. Run with `bun run constants:generate`; `bun run constants:check`
 * (CI-enforced) fails when the generated files drift from the source.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

type RdaRow = {
	nutrientKey: string;
	unit: string;
	rdaMale: number;
	rdaFemale: number;
	earMale: number | null;
	earFemale: number | null;
	referenceType: 'rda' | 'ai' | 'cdrr';
	per1000Kcal: number | null;
	label: string;
};
type DiiRow = { coefficient: number; globalMean: number; globalSd: number };
type Spec = {
	energy: {
		kcalPerKgFat: number;
		kcalPerKgMuscle: number;
		defaultMuscleRatio: number;
		expenditurePerKgKcalPerDay: number;
	};
	tdee: {
		plateauThresholdKgPerWeek: number;
		minPlateauSpanDays: number;
		windowDays: number;
		plateauWindowDays: number;
		minWeighIns: number;
		minCalorieDays: number;
		roughMinWeighIns: number;
		roughMinSpanDays: number;
		roughMinCalorieDays: number;
		rangeMinHalfWidthKcal: number;
		rangeRoundKcal: number;
	};
	coverage: { minDayFraction: number };
	caffeine: {
		steps: { maxMg: number | null; hours: number }[];
		defaultBedtimeMinutes: number;
		bedtimeNights: number;
	};
	protein: {
		targetFeedingsPerDay: number;
		perMealGramsPerKg: number;
		defaultPerMealGrams: number;
		perDayBandLowGPerKg: number;
		perDayBandHighGPerKg: number;
		perDayScaleMaxGPerKg: number;
	};
	insights: {
		defaultRangeDays: number;
		correlationWindowDays: number;
		weekdayWeekendWindowDays: number;
		foodDiversityWindowDays: number;
		roughMinDays: number;
		roughMinDaysPerSide: number;
		roughMinWeeks: number;
	};
	dii: {
		zeroValidNutrients: string[];
		neutralCutpoint: number;
		fullIndexAbsCoefficientSum: number;
		caffeineMgPerTableUnit: number;
		nutrients: Record<string, DiiRow>;
	};
	rda: RdaRow[];
	rdaCh: { description: string; values: RdaRow[] };
};

const here = dirname(fileURLToPath(import.meta.url));
const spec: Spec = JSON.parse(readFileSync(resolve(here, 'constants.json'), 'utf-8'));

const usByKey = new Map(spec.rda.map((r) => [r.nutrientKey, r]));
const swissKeys = new Set<string>();
for (const r of spec.rdaCh.values) {
	const us = usByKey.get(r.nutrientKey);
	if (!us) throw new Error(`rdaCh: ${r.nutrientKey} is not in rda`);
	if (us.unit !== r.unit)
		throw new Error(`rdaCh: ${r.nutrientKey} unit ${r.unit} differs from rda's ${us.unit}`);
	if (swissKeys.has(r.nutrientKey)) throw new Error(`rdaCh: ${r.nutrientKey} is listed twice`);
	swissKeys.add(r.nutrientKey);
}

const HEADER =
	'// GENERATED FILE — DO NOT EDIT.\n' +
	'// Source of truth: analytics-parity/constants.json. Regenerate with `bun run constants:generate`.\n';

// Kotlin Double literals need an explicit decimal point.
const kt = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);

function tsFile(): string {
	const tsRows = (rows: RdaRow[]) =>
		rows
			.map(
				(r) =>
					`\t{\n\t\tnutrientKey: '${r.nutrientKey}',\n\t\tunit: '${r.unit}',\n\t\trdaMale: ${r.rdaMale},\n\t\trdaFemale: ${r.rdaFemale},\n\t\tearMale: ${r.earMale},\n\t\tearFemale: ${r.earFemale},\n\t\treferenceType: '${r.referenceType}',\n\t\tper1000Kcal: ${r.per1000Kcal},\n\t\tlabel: '${r.label}'\n\t}`
			)
			.join(',\n');
	const rda = tsRows(spec.rda);
	const swiss = tsRows(spec.rdaCh.values);
	const diiEntries = Object.entries(spec.dii.nutrients);
	const record = (pick: (row: DiiRow) => number) =>
		diiEntries.map(([k, row]) => `\t${k}: ${pick(row)}`).join(',\n');
	return `${HEADER}
/** How a reference value should be read: an RDA (with EAR), an Adequate Intake, or the sodium CDRR ceiling. */
export type ReferenceType = 'rda' | 'ai' | 'cdrr';

export type RDAEntry = {
	nutrientKey: string;
	unit: string;
	rdaMale: number;
	rdaFemale: number;
	earMale: number | null;
	earFemale: number | null;
	referenceType: ReferenceType;
	/** For energy-scaled AIs (fiber): the reference per 1000 kcal, overriding rdaMale/rdaFemale. */
	per1000Kcal: number | null;
	label: string;
};

export const RDA_VALUES: RDAEntry[] = [
${rda}
];

/** FSVO/BLV Swiss reference values (2022), adults 18-65; a nutrient missing here uses its RDA_VALUES entry. */
export const SWISS_REFERENCE_VALUES: RDAEntry[] = [
${swiss}
];

export const DII_COEFFICIENTS: Record<string, number> = {
${record((r) => r.coefficient)}
};

export const DII_GLOBAL_MEAN: Record<string, number> = {
${record((r) => r.globalMean)}
};

export const DII_GLOBAL_SD: Record<string, number> = {
${record((r) => r.globalSd)}
};

export const ZERO_VALID_NUTRIENTS: string[] = [${spec.dii.zeroValidNutrients.map((n) => `'${n}'`).join(', ')}];
export const DII_NEUTRAL_CUTPOINT = ${spec.dii.neutralCutpoint};
export const DII_FULL_INDEX_ABS_COEF_SUM = ${spec.dii.fullIndexAbsCoefficientSum};
export const DII_CAFFEINE_MG_PER_TABLE_UNIT = ${spec.dii.caffeineMgPerTableUnit};

export const KCAL_PER_KG_FAT = ${spec.energy.kcalPerKgFat};
export const KCAL_PER_KG_MUSCLE = ${spec.energy.kcalPerKgMuscle};
export const DEFAULT_MUSCLE_RATIO = ${spec.energy.defaultMuscleRatio};
export const EXPENDITURE_PER_KG_KCAL_PER_DAY = ${spec.energy.expenditurePerKgKcalPerDay};

export const PLATEAU_THRESHOLD_KG_PER_WEEK = ${spec.tdee.plateauThresholdKgPerWeek};
export const PLATEAU_MIN_SPAN_DAYS = ${spec.tdee.minPlateauSpanDays};
export const PLATEAU_WINDOW_DAYS = ${spec.tdee.plateauWindowDays};

export const MIN_NUTRIENT_COVERAGE = ${spec.coverage.minDayFraction};

/** Hours before bed for a dose of at most maxMg (null: anything above), smallest dose first. */
export const CAFFEINE_STEPS: { maxMg: number | null; hours: number }[] = [
${spec.caffeine.steps.map((s) => `\t{ maxMg: ${s.maxMg}, hours: ${s.hours} }`).join(',\n')}
];
export const CAFFEINE_DEFAULT_BEDTIME_MINUTES = ${spec.caffeine.defaultBedtimeMinutes};
export const CAFFEINE_BEDTIME_NIGHTS = ${spec.caffeine.bedtimeNights};

export const PROTEIN_TARGET_FEEDINGS_PER_DAY = ${spec.protein.targetFeedingsPerDay};
export const PROTEIN_PER_MEAL_G_PER_KG = ${spec.protein.perMealGramsPerKg};
export const PROTEIN_DEFAULT_PER_MEAL_G = ${spec.protein.defaultPerMealGrams};
export const PROTEIN_PER_DAY_BAND_LOW_G_PER_KG = ${spec.protein.perDayBandLowGPerKg};
export const PROTEIN_PER_DAY_BAND_HIGH_G_PER_KG = ${spec.protein.perDayBandHighGPerKg};
export const PROTEIN_PER_DAY_SCALE_MAX_G_PER_KG = ${spec.protein.perDayScaleMaxGPerKg};

export const TDEE_WINDOW_DAYS = ${spec.tdee.windowDays};
export const TDEE_MIN_WEIGH_INS = ${spec.tdee.minWeighIns};
export const TDEE_MIN_CALORIE_DAYS = ${spec.tdee.minCalorieDays};
export const TDEE_ROUGH_MIN_WEIGH_INS = ${spec.tdee.roughMinWeighIns};
export const TDEE_ROUGH_MIN_SPAN_DAYS = ${spec.tdee.roughMinSpanDays};
export const TDEE_ROUGH_MIN_CALORIE_DAYS = ${spec.tdee.roughMinCalorieDays};
export const TDEE_RANGE_MIN_HALF_WIDTH_KCAL = ${spec.tdee.rangeMinHalfWidthKcal};
export const TDEE_RANGE_ROUND_KCAL = ${spec.tdee.rangeRoundKcal};

export const INSIGHTS_DEFAULT_RANGE_DAYS = ${spec.insights.defaultRangeDays};
export const INSIGHT_CORRELATION_WINDOW_DAYS = ${spec.insights.correlationWindowDays};
export const INSIGHT_WEEKDAY_WEEKEND_WINDOW_DAYS = ${spec.insights.weekdayWeekendWindowDays};
export const INSIGHT_FOOD_DIVERSITY_WINDOW_DAYS = ${spec.insights.foodDiversityWindowDays};
export const INSIGHT_ROUGH_MIN_DAYS = ${spec.insights.roughMinDays};
export const INSIGHT_ROUGH_MIN_DAYS_PER_SIDE = ${spec.insights.roughMinDaysPerSide};
export const INSIGHT_ROUGH_MIN_WEEKS = ${spec.insights.roughMinWeeks};
`;
}

function ktFile(): string {
	const ktOpt = (v: number | null) => (v === null ? 'null' : kt(v));
	const ktRows = (rows: RdaRow[], source: string) =>
		rows
			.map(
				(r) =>
					`        RdaEntry("${r.nutrientKey}", "${r.unit}", ${kt(r.rdaMale)}, ${kt(r.rdaFemale)}, "${r.label}", ${ktOpt(r.earMale)}, ${ktOpt(r.earFemale)}, "${r.referenceType}", ${ktOpt(r.per1000Kcal)}${source === 'us' ? '' : `, "${source}"`}),`
			)
			.join('\n');
	const rda = ktRows(spec.rda, 'us');
	const swiss = ktRows(spec.rdaCh.values, 'ch');
	const diiEntries = Object.entries(spec.dii.nutrients);
	const map = (pick: (row: DiiRow) => number) =>
		diiEntries.map(([k, row]) => `        "${k}" to ${kt(pick(row))},`).join('\n');
	return `${HEADER}package com.bissbilanz.analytics

val RDA_VALUES: List<RdaEntry> =
    listOf(
${rda}
    )

val SWISS_REFERENCE_VALUES: List<RdaEntry> =
    listOf(
${swiss}
    )

val DII_COEFFICIENTS: Map<String, Double> =
    mapOf(
${map((r) => r.coefficient)}
    )

val DII_GLOBAL_MEAN: Map<String, Double> =
    mapOf(
${map((r) => r.globalMean)}
    )

val DII_GLOBAL_SD: Map<String, Double> =
    mapOf(
${map((r) => r.globalSd)}
    )

val ZERO_VALID_NUTRIENTS: Set<String> = setOf(${spec.dii.zeroValidNutrients.map((n) => `"${n}"`).join(', ')})
const val DII_NEUTRAL_CUTPOINT = ${kt(spec.dii.neutralCutpoint)}
const val DII_FULL_INDEX_ABS_COEF_SUM = ${kt(spec.dii.fullIndexAbsCoefficientSum)}
const val DII_CAFFEINE_MG_PER_TABLE_UNIT = ${kt(spec.dii.caffeineMgPerTableUnit)}

const val KCAL_PER_KG_FAT = ${kt(spec.energy.kcalPerKgFat)}
const val KCAL_PER_KG_MUSCLE = ${kt(spec.energy.kcalPerKgMuscle)}
const val DEFAULT_MUSCLE_RATIO = ${spec.energy.defaultMuscleRatio}
const val EXPENDITURE_PER_KG_KCAL_PER_DAY = ${kt(spec.energy.expenditurePerKgKcalPerDay)}

const val PLATEAU_THRESHOLD_KG_PER_WEEK = ${spec.tdee.plateauThresholdKgPerWeek}
const val PLATEAU_MIN_SPAN_DAYS = ${spec.tdee.minPlateauSpanDays}
const val PLATEAU_WINDOW_DAYS = ${spec.tdee.plateauWindowDays}

const val MIN_NUTRIENT_COVERAGE = ${spec.coverage.minDayFraction}

/** Hours before bed for a dose of at most maxMg (null: anything above), smallest dose first. */
val CAFFEINE_STEPS: List<CaffeineStep> =
    listOf(
${spec.caffeine.steps.map((s) => `        CaffeineStep(maxMg = ${s.maxMg}, hours = ${s.hours}),`).join('\n')}
    )
const val CAFFEINE_DEFAULT_BEDTIME_MINUTES = ${spec.caffeine.defaultBedtimeMinutes}
const val CAFFEINE_BEDTIME_NIGHTS = ${spec.caffeine.bedtimeNights}

const val PROTEIN_PER_DAY_BAND_LOW_G_PER_KG = ${spec.protein.perDayBandLowGPerKg}
const val PROTEIN_PER_DAY_BAND_HIGH_G_PER_KG = ${spec.protein.perDayBandHighGPerKg}
const val PROTEIN_PER_DAY_SCALE_MAX_G_PER_KG = ${spec.protein.perDayScaleMaxGPerKg}

const val TDEE_WINDOW_DAYS = ${spec.tdee.windowDays}
const val TDEE_MIN_WEIGH_INS = ${spec.tdee.minWeighIns}
const val TDEE_MIN_CALORIE_DAYS = ${spec.tdee.minCalorieDays}
const val TDEE_ROUGH_MIN_WEIGH_INS = ${spec.tdee.roughMinWeighIns}
const val TDEE_ROUGH_MIN_SPAN_DAYS = ${spec.tdee.roughMinSpanDays}
const val TDEE_ROUGH_MIN_CALORIE_DAYS = ${spec.tdee.roughMinCalorieDays}
const val TDEE_RANGE_MIN_HALF_WIDTH_KCAL = ${kt(spec.tdee.rangeMinHalfWidthKcal)}
const val TDEE_RANGE_ROUND_KCAL = ${kt(spec.tdee.rangeRoundKcal)}

const val INSIGHTS_DEFAULT_RANGE_DAYS = ${spec.insights.defaultRangeDays}
const val INSIGHT_CORRELATION_WINDOW_DAYS = ${spec.insights.correlationWindowDays}
const val INSIGHT_WEEKDAY_WEEKEND_WINDOW_DAYS = ${spec.insights.weekdayWeekendWindowDays}
const val INSIGHT_FOOD_DIVERSITY_WINDOW_DAYS = ${spec.insights.foodDiversityWindowDays}
const val INSIGHT_ROUGH_MIN_DAYS = ${spec.insights.roughMinDays}
const val INSIGHT_ROUGH_MIN_DAYS_PER_SIDE = ${spec.insights.roughMinDaysPerSide}
const val INSIGHT_ROUGH_MIN_WEEKS = ${spec.insights.roughMinWeeks}
`;
}

type FoodGroupTerms = { labels: string[]; words: string[] };
type BalanceTerms = FoodGroupTerms & { notLabels: string[]; notWords: string[] };
type FoodGroups = {
	departments: string[];
	orderBrands: string[];
	shopping: ({ department: string } & FoodGroupTerms)[];
	staples: FoodGroupTerms;
	balance: Record<string, BalanceTerms>;
};
const foodGroups: FoodGroups = JSON.parse(readFileSync(resolve(here, 'food-groups.json'), 'utf-8'));
for (const group of foodGroups.shopping) {
	if (!foodGroups.departments.includes(group.department))
		throw new Error(`food-groups: unknown department ${group.department}`);
}

const FOOD_GROUPS_HEADER = HEADER.replace('constants.json', 'food-groups.json');

function foodGroupsTs(): string {
	const list = (values: string[]) => `[${values.map((v) => `'${v}'`).join(', ')}]`;
	const terms = (t: FoodGroupTerms) => `labels: ${list(t.labels)}, words: ${list(t.words)}`;
	return `${FOOD_GROUPS_HEADER}
export type FoodTerms = { labels: string[]; words: string[] };

export const DEPARTMENTS = ${list(foodGroups.departments)} as const;

export const ORDER_BRANDS: string[] = ${list(foodGroups.orderBrands)};

export const SHOPPING_GROUPS: ({ department: string } & FoodTerms)[] = [
${foodGroups.shopping.map((g) => `\t{ department: '${g.department}', ${terms(g)} }`).join(',\n')}
];

export const PANTRY_STAPLES: FoodTerms = { ${terms(foodGroups.staples)} };

export type BalanceTerms = FoodTerms & { not: FoodTerms };

export const BALANCE_TERMS = {
${Object.entries(foodGroups.balance)
	.map(
		([key, t]) =>
			`\t${key}: { ${terms(t)}, not: { ${terms({ labels: t.notLabels, words: t.notWords })} } }`
	)
	.join(',\n')}
} satisfies Record<string, BalanceTerms>;
`;
}

function foodGroupsKt(): string {
	const list = (values: string[], indent: string) =>
		values.length === 0
			? 'emptyList()'
			: `listOf(\n${values.map((v) => `${indent}    "${v}",`).join('\n')}\n${indent})`;
	const terms = (t: FoodGroupTerms, indent: string) =>
		`${indent}labels =\n${indent}    ${list(t.labels, `${indent}    `)},\n${indent}words =\n${indent}    ${list(t.words, `${indent}    `)},`;
	return `${FOOD_GROUPS_HEADER}package com.bissbilanz.mealplan

val DEPARTMENTS: List<String> =
    ${list(foodGroups.departments, '    ')}

val ORDER_BRANDS: List<String> = listOf(${foodGroups.orderBrands.map((b) => `"${b}"`).join(', ')})

val SHOPPING_GROUPS: List<ShoppingGroup> =
    listOf(
${foodGroups.shopping
	.map(
		(g) =>
			`        ShoppingGroup(\n            department = "${g.department}",\n${terms(g, '            ')}\n        ),`
	)
	.join('\n')}
    )

val PANTRY_STAPLES: FoodTerms =
    FoodTerms(
${terms(foodGroups.staples, '        ')}
    )

val BALANCE_TERMS: Map<String, BalanceTerms> =
    mapOf(
${Object.entries(foodGroups.balance)
	.map(
		([key, t]) =>
			`        "${key}" to\n            BalanceTerms(\n                terms =\n                    FoodTerms(\n${terms(t, '                        ')}\n                    ),\n                not =\n                    FoodTerms(\n${terms({ labels: t.notLabels, words: t.notWords }, '                        ')}\n                    ),\n            ),`
	)
	.join('\n')}
    )
`;
}

const foodGroupsPath = resolve(here, '../src/lib/meal-plan/food-groups.generated.ts');
const formatted = async (path: string, content: string) =>
	prettier.format(content, { ...(await prettier.resolveConfig(path)), filepath: path });

const targets = [
	{ path: foodGroupsPath, content: await formatted(foodGroupsPath, foodGroupsTs()) },
	{
		path: resolve(
			here,
			'../mobile/shared/src/commonMain/kotlin/com/bissbilanz/mealplan/GeneratedFoodGroups.kt'
		),
		content: foodGroupsKt()
	},
	{ path: resolve(here, '../src/lib/analytics/constants.generated.ts'), content: tsFile() },
	{
		path: resolve(
			here,
			'../mobile/shared/src/commonMain/kotlin/com/bissbilanz/analytics/GeneratedAnalyticsConstants.kt'
		),
		content: ktFile()
	}
];

const checkMode = process.argv.includes('--check');
let drift = false;
for (const { path, content } of targets) {
	if (checkMode) {
		// A missing file counts as drift.
		const current = existsSync(path) ? readFileSync(path, 'utf-8') : '';
		if (current !== content) {
			console.error(`DRIFT: ${path} is stale — run \`bun run constants:generate\``);
			drift = true;
		}
	} else {
		writeFileSync(path, content);
		console.log(`Wrote ${path}`);
	}
}
if (checkMode) {
	if (drift) process.exit(1);
	console.log('Generated constants are up to date.');
}
