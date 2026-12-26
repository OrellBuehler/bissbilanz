import { describe, expect, it } from 'vitest';
import { INSIGHT_CARD_IDS, MAX_PINNED_INSIGHTS } from '../card-ids';
import {
	INSIGHT_CARDS,
	INSIGHT_CARD_LIST,
	cardDataDays,
	cardsForGroup,
	sourceDaysForCards,
	sourcesForCards
} from '../registry';
import { INSIGHT_GROUPS, INSIGHT_GROUP_IDS } from '../groups';
import { ANALYTICS_SOURCES, EMPTY_ANALYTICS_BUNDLE } from '../sources';
import { insightWindowDays } from '$lib/analytics/insight-windows';
import { preferencesUpdateSchema } from '$lib/server/validation/preferences';

describe('insight card registry', () => {
	it('has an entry for every declared card id', () => {
		expect(Object.keys(INSIGHT_CARDS).sort()).toEqual([...INSIGHT_CARD_IDS].sort());
		expect(INSIGHT_CARD_LIST).toHaveLength(INSIGHT_CARD_IDS.length);
	});

	it('keys match the definition ids', () => {
		for (const [key, card] of Object.entries(INSIGHT_CARDS)) {
			expect(card.id).toBe(key);
		}
	});

	it('gives every card a component, a title and at least one data source', () => {
		for (const card of INSIGHT_CARD_LIST) {
			expect(card.component, `${card.id} component`).toBeTruthy();
			expect(typeof card.title(), `${card.id} title`).toBe('string');
			expect(card.title().length, `${card.id} title`).toBeGreaterThan(0);
			expect(card.sources.length, `${card.id} sources`).toBeGreaterThan(0);
		}
	});

	it('only references known analytics sources', () => {
		const known = new Set(Object.keys(ANALYTICS_SOURCES));
		for (const card of INSIGHT_CARD_LIST) {
			for (const source of card.sources) {
				expect(known.has(source), `${card.id} -> ${source}`).toBe(true);
			}
		}
	});

	it('builds props only out of the sources it declares', () => {
		for (const card of INSIGHT_CARD_LIST) {
			const props = card.props(EMPTY_ANALYTICS_BUNDLE, true, null);
			expect(Object.keys(props).length, `${card.id} props`).toBeGreaterThan(0);
			expect(props).toHaveProperty('loading');
		}
	});

	it('assigns every card to a known group and leaves no group empty', () => {
		const groups = new Set<string>(INSIGHT_GROUP_IDS);
		for (const card of INSIGHT_CARD_LIST) {
			expect(groups.has(card.group), `${card.id} group`).toBe(true);
		}
		for (const group of INSIGHT_GROUP_IDS) {
			expect(cardsForGroup(group).length, `${group} cards`).toBeGreaterThan(0);
			expect(typeof INSIGHT_GROUPS[group].title()).toBe('string');
		}
	});

	it('de-duplicates the sources needed by a set of cards', () => {
		const sources = sourcesForCards(['adaptive-tdee', 'plateau-detection', 'sodium-weight']);
		expect(sources).toEqual(['weightFood90', 'weightTarget', 'nutrientsExtended90']);
	});

	it('accepts every card id as a pin preference value', () => {
		const parsed = preferencesUpdateSchema.safeParse({
			pinnedInsights: INSIGHT_CARD_IDS.slice(0, MAX_PINNED_INSIGHTS)
		});
		expect(parsed.success).toBe(true);
		expect(preferencesUpdateSchema.safeParse({ pinnedInsights: ['not-a-card'] }).success).toBe(
			false
		);
		expect(
			preferencesUpdateSchema.safeParse({
				pinnedInsights: INSIGHT_CARD_IDS.slice(0, MAX_PINNED_INSIGHTS + 1)
			}).success
		).toBe(false);
	});
});

describe('sourceDaysForCards', () => {
	it('loads a shared source for the widest window among its cards', () => {
		const weight = sourceDaysForCards(cardsForGroup('weight-insights'), 7);
		// TDEE needs 28 days, sodium 14 at least; the 7-day range alone would starve both.
		expect(weight.weightFood90).toBe(28);
		expect(weight.nutrientsExtended90).toBe(14);

		const patterns = sourceDaysForCards(cardsForGroup('nutrition-patterns'), 7);
		// Food diversity counts weeks; weekday/weekend needs four weekends.
		expect(patterns.foodDiversity90).toBe(49);
		expect(patterns.nutrientsExtended90).toBe(28);
		expect(patterns.mealTiming90).toBe(7);
	});

	it('loads the maintenance estimate behind the plateau card on its own', () => {
		// The card's window stays 14 days, but its deficit needs the 28-day estimate.
		expect(insightWindowDays('plateau-detection', 7)).toBe(14);
		expect(cardDataDays(INSIGHT_CARDS['plateau-detection'], 7)).toBe(28);
		expect(cardDataDays(INSIGHT_CARDS['adaptive-tdee'], 7)).toBe(28);
		expect(cardDataDays(INSIGHT_CARDS['protein-distribution'], 7)).toBe(7);
		expect(sourceDaysForCards([INSIGHT_CARDS['plateau-detection']], 7).weightFood90).toBe(28);
	});

	it('gives the caffeine card the bedtimes', () => {
		const bedtimes = [{ entryDate: '2026-03-15', bedtime: '2026-03-14T22:00:00Z' }];
		const card = INSIGHT_CARDS['caffeine-sleep'];
		expect(card.sources).toContain('sleepBedtimes60');
		expect(
			card.props({ ...EMPTY_ANALYTICS_BUNDLE, sleepBedtimes60: bedtimes }, false, null)
				.sleepWithBedtime
		).toEqual(bedtimes);
	});

	it('hands the plateau card the first day of its own window', () => {
		const props = INSIGHT_CARDS['plateau-detection'].props(
			EMPTY_ANALYTICS_BUNDLE,
			false,
			'2026-03-15'
		);
		expect(props.windowStart).toBe('2026-03-15');
	});

	it('follows a long range', () => {
		const weight = sourceDaysForCards(cardsForGroup('weight-insights'), 90);
		expect(weight.weightFood90).toBe(90);
	});
});
