import * as m from '$lib/paraglide/messages';
import type { components } from '$lib/api/generated/schema';
import {
	nutrientReferenceSet,
	type NutrientReferenceSet
} from '$lib/analytics/nutrient-reference-sets';
import { formatNumber } from '$lib/utils/number';
import type { AdequacyAssessment } from '$lib/analytics/nutrient-reference';

type NutrientGap = Pick<
	components['schemas']['NutrientGap'],
	'verdict' | 'target' | 'unit' | 'referenceType' | 'referenceSet' | 'lowerBound'
>;

export const referenceDependsOnSex = (
	...assessments: (Pick<AdequacyAssessment, 'targetLow' | 'targetHigh'> | null | undefined)[]
) => assessments.some((a) => a != null && a.targetLow !== a.targetHigh);

export function adequacyVerdictLabel(n: NutrientGap): string {
	switch (n.verdict) {
		case 'likely_adequate':
			return m.analytics_adequacy_likely_adequate();
		case 'uncertain':
			return m.analytics_adequacy_uncertain();
		case 'likely_inadequate':
			return m.analytics_adequacy_likely_inadequate();
		case 'no_conclusion':
			return m.analytics_adequacy_no_conclusion();
		case 'above_limit':
			return m.ledger_insights_adequacy_above_limit_value({
				amount: `${formatNumber(n.target)} ${n.unit}`
			});
		case 'depends_on_sex':
			return m.analytics_adequacy_depends_on_sex();
	}
}

export function adequacyRowLabel(n: NutrientGap, reportSet: NutrientReferenceSet): string {
	const set = n.referenceSet == null ? null : nutrientReferenceSet(n.referenceSet);
	const label = verdictText(n, set);
	return reportSet !== 'us' && set === 'us'
		? `${label} · ${m.ledger_insights_reference_from_us()}`
		: label;
}

function verdictText(n: NutrientGap, set: NutrientReferenceSet | null): string {
	if (n.lowerBound && n.verdict === 'no_conclusion')
		return m.ledger_insights_adequacy_lower_bound();
	if (set === 'custom') {
		if (n.verdict === 'likely_adequate')
			return n.referenceType === 'cdrr'
				? m.ledger_insights_adequacy_within_custom()
				: m.ledger_insights_adequacy_meets_custom();
		if (n.verdict === 'no_conclusion') return m.ledger_insights_adequacy_below_custom();
		if (n.verdict === 'above_limit') return m.ledger_insights_adequacy_above_custom();
	}
	return set === 'ch' && n.verdict === 'uncertain' && n.referenceType === 'rda'
		? m.ledger_insights_adequacy_below_recommended()
		: adequacyVerdictLabel(n);
}
