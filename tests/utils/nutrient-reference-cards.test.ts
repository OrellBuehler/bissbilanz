import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

const ACTIVE_TABLE =
	/nutrientReferenceTable\(\s*(prefs\.value\?\.nutrientReferenceSet|referenceSet),\s*prefs\.value\?\.customNutrientReferences\s*\)/;

describe('nutrient insight cards follow the reference set', () => {
	test('micronutrient gaps assess each nutrient against the active table', () => {
		const source = read('src/lib/components/analytics/MicronutrientGapsCard.svelte');
		expect(source).toMatch(ACTIVE_TABLE);
		expect(source).toContain(
			'const rda = references.find((r) => r.nutrientKey === nc.nutrientKey);'
		);
		expect(source).toContain('assessAdequacy(rda, avg, sex, avgCalories)');
		expect(source).not.toMatch(/RDA_VALUES\.find/);
	});

	test('the omega ratio takes its targets from the active table', () => {
		const source = read('src/lib/components/analytics/OmegaRatioCard.svelte');
		expect(source).toMatch(ACTIVE_TABLE);
		expect(source).toContain(
			'computeOmegaRatio(dailyAggregates, sex, MIN_NUTRIENT_COVERAGE, references)'
		);
		expect(source).toMatch(
			/referenceDependsOnSex\(\s*result\?\.omega3Adequacy,\s*result\?\.omega6Adequacy\s*\)/
		);
		expect(source).not.toContain('RDA_VALUES');
	});

	test('sodium and weight counts the days above the active ceiling and names it', () => {
		const source = read('src/lib/components/analytics/SodiumWeightCard.svelte');
		expect(source).toMatch(
			/sodiumCeilingMg\(\s*prefs\.value\?\.nutrientReferenceSet,\s*prefs\.value\?\.customNutrientReferences\s*\)/
		);
		expect(source).toMatch(/computeSodiumWeightCorrelation\([^)]*ceilingMg\s*\)/);
		expect(source).toContain('m.ledger_insights_sodium_high_days({');
		expect(source).toContain('sodiumResult.ceilingMg');
	});

	test('nutrient adequacy labels its rows by the set they came from', () => {
		const source = read('src/lib/components/analytics/NutrientAdequacyCard.svelte');
		expect(source).toContain('adequacyRowLabel(nutrient, referenceSet)');
	});

	test('nutrient adequacy shows the estimated niacin equivalents and says so', () => {
		const source = read('src/lib/components/analytics/NutrientAdequacyCard.svelte');
		expect(source).toContain('n.intakeBasis === NIACIN_EQUIVALENTS_BASIS');
		expect(source).toContain('round(n.assessedIntake ?? n.avgIntake)} ${n.unit} NE');
		expect(source).toContain('m.ledger_insights_adequacy_niacin_note()');
	});

	test('the custom editor names the niacin reference in niacin equivalents', () => {
		const source = read('src/routes/(app)/settings/NutrientReferenceEditor.svelte');
		expect(source).toContain('entry.nutrientKey === NIACIN_KEY ? `${entry.unit} NE` : entry.unit');
		expect(source).toContain('unit={unitOf(entry)}');
		expect(source).toContain('unit: unitOf(invalid)');
	});

	test('the custom editor saves values that differ from the US fallback and explains them', () => {
		const source = read('src/routes/(app)/settings/NutrientReferenceEditor.svelte');
		expect(source).toContain('onSave(customReferencesPayload(values, sex))');
		expect(source).toContain('m.ledger_settings_custom_references_fixed()');
		expect(source).toContain('m.ledger_settings_custom_references_per_energy({');
		expect(source).toContain('invalid={entry.nutrientKey === invalidKey}');
		expect(source).toContain('id="custom-reference-error"');
	});

	test('Settings says what the Swiss values assume once they are picked', () => {
		const source = read('src/routes/(app)/settings/+page.svelte');
		expect(source).toMatch(
			/\{#if referenceSet === 'ch'\}\s*<p[^>]*>\s*<NumText text=\{m\.ledger_settings_reference_ch_note\(\)\} \/>/
		);
	});
});
