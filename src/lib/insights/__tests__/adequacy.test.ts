import { describe, expect, it } from 'vitest';
import { adequacyRowLabel, adequacyVerdictLabel } from '../adequacy';

const row = (overrides: Partial<Parameters<typeof adequacyRowLabel>[0]> = {}) => ({
	verdict: 'likely_adequate' as const,
	target: 2300,
	unit: 'mg',
	referenceType: 'rda' as const,
	referenceSet: 'us',
	...overrides
});

describe('adequacy row labels', () => {
	it('names the limit the row was measured against', () => {
		const sodium = { verdict: 'above_limit' as const, referenceType: 'cdrr' as const };
		expect(adequacyRowLabel(row({ ...sodium, target: 2000, referenceSet: 'ch' }), 'ch')).toBe(
			'Above the 2000 mg limit'
		);
		expect(adequacyRowLabel(row({ ...sodium, target: 2300 }), 'us')).toBe(
			'Above the 2300 mg limit'
		);
		expect(adequacyRowLabel(row({ ...sodium, target: 1500, referenceSet: null }), 'us')).toBe(
			'Above the 1500 mg limit'
		);
	});

	it('words a Swiss shortfall above the AR as below the recommended intake', () => {
		expect(adequacyRowLabel(row({ verdict: 'uncertain', referenceSet: 'ch' }), 'ch')).toBe(
			'Below the recommended intake'
		);
		expect(adequacyRowLabel(row({ verdict: 'likely_inadequate', referenceSet: 'ch' }), 'ch')).toBe(
			adequacyVerdictLabel(row({ verdict: 'likely_inadequate' }))
		);
		expect(adequacyRowLabel(row({ verdict: 'uncertain', referenceSet: 'us' }), 'us')).toBe(
			adequacyVerdictLabel(row({ verdict: 'uncertain' }))
		);
	});

	it('marks a US fallback row only when the user picked another set', () => {
		expect(adequacyRowLabel(row({ referenceSet: 'us' }), 'ch')).toBe(
			`${adequacyVerdictLabel(row())} · US value`
		);
		expect(adequacyRowLabel(row({ referenceSet: 'us' }), 'us')).toBe(adequacyVerdictLabel(row()));
		expect(adequacyRowLabel(row({ referenceSet: null }), 'ch')).toBe(adequacyVerdictLabel(row()));
	});

	it('measures custom rows against the user value', () => {
		const custom = row({ referenceSet: 'custom', referenceType: 'ai' });
		expect(adequacyRowLabel(custom, 'custom')).toBe('Meets your value');
		expect(adequacyRowLabel({ ...custom, verdict: 'no_conclusion' }, 'custom')).toBe(
			'Below your value'
		);
		const ceiling = { ...custom, referenceType: 'cdrr' as const };
		expect(adequacyRowLabel(ceiling, 'custom')).toBe('Within your limit');
		expect(adequacyRowLabel({ ...ceiling, verdict: 'above_limit' }, 'custom')).toBe(
			'Above your limit'
		);
	});

	it('has a label for every verdict', () => {
		for (const verdict of [
			'likely_adequate',
			'uncertain',
			'likely_inadequate',
			'no_conclusion',
			'above_limit',
			'depends_on_sex'
		] as const) {
			expect(adequacyVerdictLabel(row({ verdict })).length, verdict).toBeGreaterThan(0);
		}
	});
});
