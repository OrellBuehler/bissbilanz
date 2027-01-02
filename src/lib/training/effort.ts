import type { EffortScale } from './preferences';

/**
 * Effort is stored as repetitions left, 0 to 5 in half steps (5 means 5 or more).
 * RPE is the same value counted from 10. Pinned by
 * `tests/fixtures/shared/training-effort.json`.
 */
export const EFFORT_CHOICES = [0, 1, 2, 3, 4, 5];

export function effortFromInput(value: number, scale: EffortScale): number | null {
	if (!Number.isFinite(value) || value < 0 || value > 10) return null;
	const left = scale === 'rpe' ? 10 - value : value;
	return Math.min(5, Math.round(left * 2) / 2);
}

/** "0" to "5+" repetitions left, or "10" to "≤5" as RPE. */
export function effortLabel(effort: number, scale: EffortScale): string {
	if (scale === 'rpe') return effort >= 5 ? '≤5' : String(10 - effort);
	return effort >= 5 ? '5+' : String(effort);
}
