import * as m from '$lib/paraglide/messages';
import type { SectionStatusTone } from '$lib/components/ledger/SectionHeader.svelte';

/** A number with an explicit sign and a real minus: "−1.70", "+0.03", "0.00". */
export const signed = (value: number, decimals = 2): string => {
	const rounded = Number(value.toFixed(decimals));
	const text = Math.abs(rounded).toFixed(decimals);
	if (rounded < 0) return `−${text}`;
	if (rounded > 0) return `+${text}`;
	return text;
};

/** How strong a correlation of `r` is, in words: the status of a correlation section. */
export const correlationStrength = (r: number): string => {
	const abs = Math.abs(r);
	if (abs >= 0.5) return m.ledger_insights_corr_strong();
	if (abs >= 0.3) return m.ledger_insights_corr_moderate();
	return m.ledger_insights_corr_weak();
};

/** A strong link is set in ink, the rest in secondary. */
export const correlationTone = (r: number): 'ink' | 'secondary' =>
	Math.abs(r) >= 0.5 ? 'ink' : 'secondary';

/**
 * Shades of ink for series without a colour of their own (meals, heatmap
 * steps): 0 is solid ink, each further step lighter.
 */
export const inkShade = (index: number): string => {
	const pct = [100, 62, 36, 18][index] ?? Math.max(8, 18 - 3 * (index - 3));
	return pct === 100 ? 'var(--ink)' : `color-mix(in oklab, var(--ink) ${pct}%, transparent)`;
};

/** Text tone classes for a section status. */
export const STATUS_TEXT: Record<SectionStatusTone, string> = {
	secondary: 'text-ink-secondary',
	positive: 'text-positive',
	warning: 'text-warning',
	destructive: 'text-destructive',
	accent: 'text-ledger-accent'
};

/** "07:05" from minutes after midnight. */
export const clockFromMinutes = (minutes: number): string => {
	const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
	const h = Math.floor(total / 60);
	const min = total % 60;
	return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
};

/** Minutes after midnight from "07:05". */
export const minutesFromClock = (clock: string): number => {
	const [h, min] = clock.split(':').map(Number);
	return (h || 0) * 60 + (min || 0);
};
