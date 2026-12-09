import { RDA_VALUES, SWISS_REFERENCE_VALUES, type RDAEntry } from './constants.generated';
import type { BiologicalSex } from './nutrient-reference';
import { SODIUM_CDRR_MG } from './sodium-weight';

export const NUTRIENT_REFERENCE_SETS = ['us', 'ch', 'custom'] as const;
export type NutrientReferenceSet = (typeof NUTRIENT_REFERENCE_SETS)[number];
export const DEFAULT_NUTRIENT_REFERENCE_SET: NutrientReferenceSet = 'us';

export const CUSTOM_REFERENCE_MAX_FACTOR = 100;

export type ReferenceEntry = RDAEntry & { source: NutrientReferenceSet };

const SWISS_BY_KEY = new Map(SWISS_REFERENCE_VALUES.map((e) => [e.nutrientKey, e]));
export const REFERENCE_KEYS: string[] = RDA_VALUES.map((e) => e.nutrientKey);
const US_BY_KEY = new Map(RDA_VALUES.map((e) => [e.nutrientKey, e]));

export function nutrientReferenceSet(value: unknown): NutrientReferenceSet {
	return (NUTRIENT_REFERENCE_SETS as readonly unknown[]).includes(value)
		? (value as NutrientReferenceSet)
		: DEFAULT_NUTRIENT_REFERENCE_SET;
}

export function customReferenceMax(nutrientKey: string): number | null {
	const us = US_BY_KEY.get(nutrientKey);
	if (!us) return null;
	const max = Math.max(us.rdaMale, us.rdaFemale) * CUSTOM_REFERENCE_MAX_FACTOR;
	return Math.round(max * 100) / 100;
}

export function customReferenceValue(nutrientKey: string, value: unknown): number | null {
	const max = customReferenceMax(nutrientKey);
	if (max === null || typeof value !== 'number' || !Number.isFinite(value)) return null;
	return value > 0 && value <= max ? value : null;
}

function customEntry(us: RDAEntry, value: number): ReferenceEntry {
	return {
		...us,
		rdaMale: value,
		rdaFemale: value,
		earMale: null,
		earFemale: null,
		referenceType: us.referenceType === 'cdrr' ? 'cdrr' : 'ai',
		per1000Kcal: null,
		source: 'custom'
	};
}

export function nutrientReferenceTable(
	set: unknown,
	custom: Record<string, unknown> | null | undefined = null
): ReferenceEntry[] {
	const active = nutrientReferenceSet(set);
	return RDA_VALUES.map((us): ReferenceEntry => {
		if (active === 'ch') {
			const ch = SWISS_BY_KEY.get(us.nutrientKey);
			if (ch) return { ...ch, source: 'ch' };
		}
		if (active === 'custom' && custom && Object.hasOwn(custom, us.nutrientKey)) {
			const value = customReferenceValue(us.nutrientKey, custom[us.nutrientKey]);
			if (value !== null) return customEntry(us, value);
		}
		return { ...us, source: 'us' };
	});
}

export function storedCustomReferences(
	saved: Record<string, unknown> | null | undefined
): Record<string, number | null> {
	return Object.fromEntries(
		REFERENCE_KEYS.map((key) => [key, customReferenceValue(key, saved?.[key])])
	);
}

export function firstInvalidCustomReference(
	values: Record<string, number | null | undefined>
): string | null {
	return (
		REFERENCE_KEYS.find((key) => {
			const value = values[key];
			return value != null && customReferenceValue(key, value) === null;
		}) ?? null
	);
}

export function customReferencesPayload(
	values: Record<string, number | null | undefined>,
	sex: BiologicalSex | null
): Record<string, number> | null {
	const entries = RDA_VALUES.flatMap((us) => {
		const value = values[us.nutrientKey];
		return value == null || value === referenceValueFor(us, sex)
			? []
			: [[us.nutrientKey, value] as const];
	});
	return entries.length > 0 ? Object.fromEntries(entries) : null;
}

export function referenceValueFor(entry: RDAEntry, sex: BiologicalSex | null): number {
	if (sex === 'male') return entry.rdaMale;
	if (sex === 'female') return entry.rdaFemale;
	return entry.referenceType === 'cdrr'
		? Math.min(entry.rdaMale, entry.rdaFemale)
		: Math.max(entry.rdaMale, entry.rdaFemale);
}

export function sodiumCeilingMg(
	set: unknown,
	custom: Record<string, unknown> | null | undefined = null
): number {
	const sodium = nutrientReferenceTable(set, custom).find((e) => e.nutrientKey === 'sodium');
	return sodium ? referenceValueFor(sodium, null) : SODIUM_CDRR_MG;
}

export function referenceValues(
	set: Exclude<NutrientReferenceSet, 'custom'>,
	sex: BiologicalSex | null
): Record<string, number> {
	return Object.fromEntries(
		nutrientReferenceTable(set).map((e) => [e.nutrientKey, referenceValueFor(e, sex)])
	);
}
