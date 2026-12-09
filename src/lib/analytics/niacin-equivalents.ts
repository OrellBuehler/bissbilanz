export const NIACIN_KEY = 'vitaminB3';

export const NIACIN_EQUIVALENTS_BASIS = 'niacin_equivalents';

const PROTEIN_G_PER_NIACIN_MG = 6;

/**
 * Both reference tables (US RDA, Swiss PRI) are in niacin equivalents (NE), but a food's stored
 * `vitaminB3` is preformed niacin only. The body also makes niacin from tryptophan: 60 mg
 * tryptophan is 1 mg NE and protein is about 1 % tryptophan, so protein (g) / 6 is added. An
 * estimate of the intake for the comparison only; null niacin (nothing measured) stays null
 * instead of becoming protein / 6 alone.
 */
export function niacinEquivalents(niacinMg: number | null, proteinG: number): number | null {
	return niacinMg === null ? null : niacinMg + proteinG / PROTEIN_G_PER_NIACIN_MG;
}

/** The intake a reference value is compared with: the amount itself, but niacin as NE. */
export function referenceIntake(
	nutrientKey: string,
	amount: number | null,
	proteinG: number
): number | null {
	return nutrientKey === NIACIN_KEY ? niacinEquivalents(amount, proteinG) : amount;
}
