import * as m from '$lib/paraglide/messages';
import { bigNumber, hoursMinutes, typeName } from './format';
import { macrosAscending, type MacroKey } from './macros';
import type { ShareItem } from './share';
import type { Recap } from './types';

export type CardRow = { label: string; figure: string; before?: string; after?: string };

const kilos = (grams: number) => bigNumber(grams / 1000, grams < 20_000 ? 1 : 0);

const MACRO_LABELS: Record<MacroKey, () => string> = {
	protein: m.recap_protein,
	carbs: m.recap_carbs,
	fat: m.recap_fat,
	fiber: m.recap_fiber
};

const signed = (value: number) =>
	value === 0 ? bigNumber(0, 1) : `${value > 0 ? '+' : '−'}${bigNumber(Math.abs(value), 1)}`;

export function cardRows(recap: Recap, item: ShareItem): CardRow[] {
	switch (item) {
		case 'days':
			return [
				{
					label: m.recap_row_days(),
					figure: m.recap_row_days_value({ logged: recap.days.logged, total: recap.days.total })
				}
			];
		case 'streak':
			return [
				{
					label: m.recap_row_streak(),
					figure: m.recap_row_streak_value({ days: recap.days.streak.days })
				}
			];
		case 'meals':
			return [{ label: m.recap_row_meals(), figure: bigNumber(recap.meals) }];
		case 'newFoods':
			return recap.newFoods
				? [
						{
							label: recap.newFoods.kind === 'new' ? m.recap_row_new() : m.recap_row_different(),
							figure: bigNumber(recap.newFoods.total)
						}
					]
				: [];
		case 'topFood': {
			const top = recap.foods?.items[0];
			return top
				? [{ label: m.recap_row_top_food(), before: `${top.name},`, figure: `${top.count}×` }]
				: [];
		}
		case 'macros':
			return macrosAscending(recap.macros).map((key) => ({
				label: MACRO_LABELS[key](),
				figure: kilos(recap.macros[key]),
				after: 'kg'
			}));
		case 'type':
			return [{ label: m.recap_row_type(), before: typeName(recap.type.key), figure: '' }];
		case 'water':
			return recap.water
				? [
						{
							label: m.recap_row_water(),
							figure: bigNumber(recap.water.totalMl / 1000),
							after: 'l'
						}
					]
				: [];
		case 'fasting':
			return recap.fasting
				? [
						{
							label: m.recap_row_fasting(),
							figure: m.recap_row_fasting_value({
								hours: bigNumber(recap.fasting.hours),
								count: recap.fasting.count
							})
						}
					]
				: [];
		case 'supplements':
			return recap.supplements
				? [
						{
							label: m.recap_row_supplements(),
							figure: m.recap_row_supplements_value({ days: recap.supplements.days })
						}
					]
				: [];
		case 'sleep':
			return recap.sleep
				? [{ label: m.recap_row_sleep(), figure: hoursMinutes(recap.sleep.averageMinutes) }]
				: [];
		case 'weight':
			return recap.weight
				? [{ label: m.recap_row_weight(), figure: signed(recap.weight.changeKg), after: 'kg' }]
				: [];
		case 'calories':
			return [
				{ label: m.recap_row_calories(), figure: bigNumber(recap.energy.calories), after: 'kcal' }
			];
	}
}

export const rowText = (row: CardRow): string =>
	[row.before, row.figure, row.after].filter(Boolean).join(' ');

export function cardItemSummary(recap: Recap, item: ShareItem): { label: string; value: string } {
	const rows = cardRows(recap, item);
	if (item === 'macros')
		return {
			label: m.recap_row_macros(),
			value: rows.map((row) => row.figure).join(' · ') + ' kg'
		};
	return { label: rows[0]?.label ?? '', value: rows[0] ? rowText(rows[0]) : '' };
}
