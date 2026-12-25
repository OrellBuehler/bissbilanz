import { aggregateEntriesByDay } from '$lib/analytics/daily-coverage';
import {
	assessAdequacy,
	verdictFor,
	type AdequacyVerdict,
	type BiologicalSex
} from '$lib/analytics/nutrient-reference';
import type { ReferenceType } from '$lib/analytics/constants.generated';
import {
	NIACIN_EQUIVALENTS_BASIS,
	NIACIN_KEY,
	referenceIntake
} from '$lib/analytics/niacin-equivalents';
import {
	nutrientReferenceSet,
	nutrientReferenceTable,
	type NutrientReferenceSet
} from '$lib/analytics/nutrient-reference-sets';
import { RDA_VALUES } from '$lib/analytics/rda';
import { intakeEstimate, lowerBoundVerdict } from '$lib/analytics/supplement-intake';
import type { RdaNutrientEntry } from '$lib/server/nutrient-insights';

/**
 * Turns daily nutrient aggregates into a shortfall report.
 *
 * Server-only, like `nutrient-scoring`: pure functions under `$lib/analytics` carry a
 * Kotlin-parity obligation this has no need of. The adequacy judgement itself is
 * delegated to `assessAdequacy`, so the EAR cut-point caveat stays in one place.
 */

export type NutrientContributor = {
	foodId: string | null;
	recipeId: string | null;
	name: string;
	totalAmount: number;
	sharePct: number;
	timesLogged: number;
};

export type NutrientGapRow = {
	key: string;
	label: string;
	unit: string;
	/** The mean amount logged. Niacin is preformed niacin; the verdict used `assessedIntake`. */
	avgIntake: number;
	/** Set where the verdict, `pct` and `deficitPerDay` come from an estimate rather than `avgIntake`. */
	assessedIntake?: number;
	intakeBasis?: typeof NIACIN_EQUIVALENTS_BASIS;
	/**
	 * Set where a supplement carried the nutrient but too little of the food did: the averages are
	 * everything known over every logged day, so the real intake is at least that.
	 */
	lowerBound?: true;
	/** The days the averages are over. */
	daysMeasured: number;
	coverageAvg: number;
	target: number;
	targetLow: number;
	targetHigh: number;
	referenceType: ReferenceType;
	/** Whether the target came from the reference table or the user's own goal. */
	referenceSource: 'iom' | 'user_goal';
	/** The set the reference value came from; null when it is the user's own goal. */
	referenceSet: NutrientReferenceSet | null;
	pct: number;
	pctLow: number;
	pctHigh: number;
	verdict: AdequacyVerdict;
	/** How far short per day — or, for a ceiling, how far over. */
	deficitPerDay: number;
	topContributors: NutrientContributor[];
};

export type UnmeasuredNutrient = {
	key: string;
	label: string;
	unit: string;
	/** `no_data` when nothing was ever logged; `low_coverage` when too little of the day carried it. */
	reason: 'no_data' | 'low_coverage';
	coverageAvg: number;
};

export type NutrientGapReport = {
	startDate: string;
	endDate: string;
	days: number;
	daysLogged: number;
	avgCalories: number;
	minCoverage: number;
	biologicalSex: BiologicalSex | null;
	/** The user's reference set; a row names the set its value actually came from. */
	referenceSet: NutrientReferenceSet;
	nutrients: NutrientGapRow[];
	unmeasured: UnmeasuredNutrient[];
	summary: Record<string, number>;
};

export type GapGoals = {
	fiberGoal?: number | null;
	sodiumGoal?: number | null;
};

/** Worst first. `likely_adequate` last, so a scan starts where action is needed. */
const SEVERITY_RANK: Record<AdequacyVerdict, number> = {
	likely_inadequate: 0,
	above_limit: 1,
	uncertain: 2,
	depends_on_sex: 3,
	no_conclusion: 4,
	likely_adequate: 5
};

const mean = (values: number[]): number =>
	values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * `user_goals` overlaps the reference nutrients in exactly two places: `fiberGoal` and
 * `sodiumGoal`. Where the user has set one, it replaces the reference set's value — a sodium goal is
 * a ceiling like the CDRR, a fiber goal an intake target like an AI.
 */
const goalOverrideFor = (key: string, goals: GapGoals | null): number | null => {
	if (!goals) return null;
	if (key === 'fiber' && typeof goals.fiberGoal === 'number' && goals.fiberGoal > 0)
		return goals.fiberGoal;
	if (key === 'sodium' && typeof goals.sodiumGoal === 'number' && goals.sodiumGoal > 0)
		return goals.sodiumGoal;
	return null;
};

const contributorsFor = (
	entries: RdaNutrientEntry[],
	key: string,
	limit: number
): NutrientContributor[] => {
	if (limit <= 0) return [];
	const grouped = new Map<string, NutrientContributor>();
	for (const entry of entries) {
		const amount = entry.nutrients[key];
		if (typeof amount !== 'number' || amount <= 0) continue;
		const id = entry.foodId ?? entry.recipeId ?? entry.foodName;
		const existing = grouped.get(id);
		if (existing) {
			existing.totalAmount += amount;
			existing.timesLogged += 1;
		} else {
			grouped.set(id, {
				foodId: entry.foodId,
				recipeId: entry.recipeId,
				name: entry.foodName,
				totalAmount: amount,
				sharePct: 0,
				timesLogged: 1
			});
		}
	}
	const rows = [...grouped.values()];
	const total = rows.reduce((sum, row) => sum + row.totalAmount, 0);
	return rows
		.sort((a, b) => b.totalAmount - a.totalAmount)
		.slice(0, limit)
		.map((row) => ({ ...row, sharePct: total > 0 ? (row.totalAmount / total) * 100 : 0 }));
};

/**
 * Flatten to the `{ date, calories, ...nutrients }` shape `aggregateEntriesByDay` expects.
 *
 * Its generic is written for a literal union of nutrient keys; the reference keys are only
 * known as `string[]` at runtime, so the index signature collides with `date`. Casting here
 * is preferable to reshaping a function PR #536 owns and unit-tests.
 */
const toDailyAggregates = (entries: RdaNutrientEntry[]) =>
	aggregateEntriesByDay(
		entries.map((entry) => ({
			date: entry.date,
			calories: entry.calories,
			protein: entry.protein,
			...entry.nutrients
		})) as unknown as ({ date: string; calories: number } & Partial<
			Record<string, number | null>
		>)[],
		[...RDA_VALUES.map((rda) => rda.nutrientKey), 'protein']
	);

export function buildNutrientGapReport(args: {
	entries: RdaNutrientEntry[];
	sex: BiologicalSex | null;
	referenceSet?: unknown;
	customReferences?: Record<string, unknown> | null;
	goals: GapGoals | null;
	minCoverage: number;
	topContributors: number;
	window: { startDate: string; endDate: string };
}): NutrientGapReport {
	const { entries, sex, goals, minCoverage, topContributors, window } = args;
	const referenceSet = nutrientReferenceSet(args.referenceSet);
	const references = nutrientReferenceTable(referenceSet, args.customReferences);
	const days = toDailyAggregates(entries);
	const avgCalories = mean(days.map((day) => day.calories));
	const supplemented = new Set(
		entries
			.filter((entry) => entry.supplement)
			.flatMap((entry) => Object.keys(entry.nutrients).filter((key) => entry.nutrients[key]))
	);

	const nutrients: NutrientGapRow[] = [];
	const unmeasured: UnmeasuredNutrient[] = [];

	for (const rda of references) {
		const key = rda.nutrientKey;
		// Fiber is a non-null core macro, so it is never gated: every logged day carries it.
		const ungated = key === 'fiber';
		const intakeDays = days.map((day) => {
			const coverage = day.coverage[key] ?? 0;
			return {
				logged: day.values[key],
				value: referenceIntake(key, day.values[key], day.values.protein ?? 0),
				coverage,
				measured: ungated || coverage >= minCoverage
			};
		});
		const seen = intakeDays.filter((day) => day.value !== null);
		const coverageAvg = mean(seen.map((day) => day.coverage));
		const estimate = intakeEstimate(intakeDays, supplemented.has(key));
		if (estimate === null) {
			unmeasured.push({
				key,
				label: rda.label,
				unit: rda.unit,
				reason: seen.length > 0 ? 'low_coverage' : 'no_data',
				coverageAvg
			});
			continue;
		}

		const { avg: assessedIntake, lowerBound } = estimate;
		const averaged = lowerBound ? intakeDays : seen.filter((day) => day.measured);
		const avgIntake = mean(averaged.map((day) => day.logged ?? 0));
		const override = goalOverrideFor(key, goals);

		let assessment;
		let referenceSource: 'iom' | 'user_goal';
		if (override !== null) {
			const type: ReferenceType = key === 'sodium' ? 'cdrr' : 'ai';
			const verdict = verdictFor(assessedIntake, { target: override, ear: null, type });
			const pct = override > 0 ? (assessedIntake / override) * 100 : 0;
			assessment = {
				verdict,
				pct,
				pctLow: pct,
				pctHigh: pct,
				target: override,
				targetLow: override,
				targetHigh: override,
				type
			};
			referenceSource = 'user_goal';
		} else {
			assessment = assessAdequacy(rda, assessedIntake, sex, avgCalories);
			referenceSource = 'iom';
		}
		const rowSet = referenceSource === 'user_goal' ? null : rda.source;

		// A ceiling is missed by going over it, everything else by falling short.
		const deficitPerDay =
			assessment.type === 'cdrr'
				? Math.max(0, assessedIntake - assessment.target)
				: Math.max(0, assessment.target - assessedIntake);

		nutrients.push({
			key,
			label: rda.label,
			unit: rda.unit,
			avgIntake,
			...(key === NIACIN_KEY && { assessedIntake, intakeBasis: NIACIN_EQUIVALENTS_BASIS }),
			...(lowerBound && { lowerBound }),
			daysMeasured: estimate.days,
			coverageAvg,
			target: assessment.target,
			targetLow: assessment.targetLow,
			targetHigh: assessment.targetHigh,
			referenceType: assessment.type,
			referenceSource,
			referenceSet: rowSet,
			pct: assessment.pct,
			pctLow: assessment.pctLow,
			pctHigh: assessment.pctHigh,
			verdict: lowerBound
				? lowerBoundVerdict(assessment.verdict, assessment.type)
				: assessment.verdict,
			deficitPerDay,
			topContributors: contributorsFor(entries, key, topContributors)
		});
	}

	nutrients.sort((a, b) => SEVERITY_RANK[a.verdict] - SEVERITY_RANK[b.verdict] || a.pct - b.pct);

	const summary: Record<string, number> = {
		likelyInadequate: 0,
		uncertain: 0,
		aboveLimit: 0,
		noConclusion: 0,
		dependsOnSex: 0,
		likelyAdequate: 0,
		unmeasured: unmeasured.length
	};
	const summaryKey: Record<AdequacyVerdict, string> = {
		likely_inadequate: 'likelyInadequate',
		uncertain: 'uncertain',
		above_limit: 'aboveLimit',
		no_conclusion: 'noConclusion',
		depends_on_sex: 'dependsOnSex',
		likely_adequate: 'likelyAdequate'
	};
	for (const row of nutrients) summary[summaryKey[row.verdict]] += 1;

	return {
		startDate: window.startDate,
		endDate: window.endDate,
		days: days.length,
		daysLogged: days.filter((day) => day.calories > 0).length,
		avgCalories,
		minCoverage,
		biologicalSex: sex,
		referenceSet,
		nutrients,
		unmeasured,
		summary
	};
}
