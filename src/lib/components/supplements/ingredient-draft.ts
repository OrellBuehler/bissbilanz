import { NUTRIENT_BY_KEY, pickNonNullNutrients } from '$lib/nutrients';
import { nutrientName } from '$lib/nutrients-i18n';
import {
	statesNutrition,
	supplementNutrientKey,
	supplementNutrients
} from '$lib/utils/supplement-nutrients';
import { parseDosage } from '$lib/utils/supplements';
import { formatNumber, round2 } from '$lib/utils/number';

const MACROS = ['calories', 'protein', 'carbs', 'fat', 'fiber'] as const;

type Macros = Record<(typeof MACROS)[number], number>;

export type StoredIngredient = {
	foodId: string;
	servings: number;
	food: { name: string; ingredientsText?: string | null } & Partial<Macros>;
};

/** An ingredient row of the supplement form. */
export type IngredientDraft = {
	name: string;
	dosage: number;
	dosageUnit: string;
	/** What an existing row was filled from, to tell an edit from a plain save. */
	stored?: StoredIngredient & { dosage: number; dosageUnit: string };
};

/** Either the food an ingredient already has or a new one, which the server keeps as a supplement food. */
export type IngredientPayload = {
	foodId?: string;
	food?: Macros & {
		name: string;
		servingSize: number;
		servingUnit: 'g';
		ingredientsText: string;
	};
	servings: number;
	sortOrder: number;
};

export type IngredientHint =
	{ kind: 'counts'; nutrients: { name: string; amount: string }[] } | { kind: 'not-counted' };

export const emptyIngredient = (): IngredientDraft => ({ name: '', dosage: 0, dosageUnit: 'mg' });

export function draftFromIngredient(ingredient: StoredIngredient): IngredientDraft {
	const { dosage, unit } = parseDosage(ingredient.food.ingredientsText);
	const dose = { dosage: round2(dosage), dosageUnit: unit };
	return { name: ingredient.food.name, ...dose, stored: { ...ingredient, ...dose } };
}

/** The stored ingredient while its dose is untouched. */
const sameDose = (draft: IngredientDraft) =>
	draft.stored?.dosage === draft.dosage && draft.stored.dosageUnit === draft.dosageUnit
		? draft.stored
		: undefined;

/** An untouched dose is saved as it was stored, so a label like "5000 IU, sunflower oil" survives. */
const doseText = (draft: IngredientDraft): string =>
	sameDose(draft)?.food.ingredientsText ??
	(draft.dosage > 0 ? `${draft.dosage} ${draft.dosageUnit}` : '');

const isUnchanged = (draft: IngredientDraft) => sameDose(draft)?.food.name === draft.name.trim();

export const ingredientValid = (draft: IngredientDraft): boolean =>
	draft.name.trim().length > 0 && doseText(draft).length > 0;

/**
 * What the row brings: a new name keeps what the same dose was known to contain, unless it names a
 * nutrient itself; a new dose only brings what it spells out.
 */
function contents(draft: IngredientDraft): Record<string, unknown> | null {
	const stored = sameDose(draft)?.food;
	const known = stored && statesNutrition(stored) ? stored : null;
	if (known && isUnchanged(draft)) return known;
	return supplementNutrients(draft.name, doseText(draft)) ?? known;
}

export function ingredientPayload(draft: IngredientDraft, sortOrder: number): IngredientPayload {
	const stored = sameDose(draft);
	const servings = stored?.servings ?? 1;
	if (stored && isUnchanged(draft)) return { foodId: stored.foodId, servings, sortOrder };
	const content = contents(draft) ?? {};
	return {
		food: {
			name: draft.name.trim(),
			servingSize: 1,
			servingUnit: 'g',
			...(Object.fromEntries(MACROS.map((key) => [key, content[key] ?? 0])) as Macros),
			...pickNonNullNutrients(content),
			ingredientsText: doseText(draft)
		},
		servings,
		sortOrder
	};
}

const amountText = (value: number) =>
	formatNumber(value >= 10 ? Math.round(value * 10) / 10 : Number(value.toPrecision(3)));

/** What the nutrient insights make of the row, or null when it is no nutrient of theirs. */
export function ingredientHint(draft: IngredientDraft): IngredientHint | null {
	if (!ingredientValid(draft)) return null;
	const servings = sameDose(draft)?.servings ?? 1;
	const nutrients = Object.entries(pickNonNullNutrients(contents(draft) ?? {})).flatMap(
		([key, value]) => {
			const def = NUTRIENT_BY_KEY.get(key)!;
			const amount = Number(value) * servings;
			return amount > 0
				? [{ name: nutrientName(def), amount: `${amountText(amount)} ${def.unit}` }]
				: [];
		}
	);
	if (nutrients.length > 0) return { kind: 'counts', nutrients };
	return supplementNutrientKey(draft.name) ? { kind: 'not-counted' } : null;
}
