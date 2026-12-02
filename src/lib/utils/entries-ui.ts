import { formatNumber, formatServings } from '$lib/utils/number';

export const formatEntryLabel = (
	name: string,
	servings: number,
	servingSize?: number | null,
	servingUnit?: string | null
) => {
	if (servingSize && servingUnit) {
		const amount = Math.round(servings * servingSize * 10) / 10;
		return `${name} × ${formatNumber(amount)} ${servingUnit}`;
	}
	if (servings === 1 && !servingSize && !servingUnit) {
		return name;
	}
	return `${name} × ${formatNumber(servings)}`;
};

/**
 * The amount shown after an entry's name in a ledger row: "150 g" when the
 * serving has a size, "1.5×" for a plain serving count, nothing for exactly
 * one serving without a size (a quick entry).
 */
export const entryAmountSuffix = (
	servings: number,
	servingSize?: number | null,
	servingUnit?: string | null
): string => {
	if (servingSize && servingUnit) {
		return `${formatNumber(Math.round(servings * servingSize * 10) / 10)} ${servingUnit}`;
	}
	if (servings === 1) return '';
	return `${formatServings(servings)}×`;
};
