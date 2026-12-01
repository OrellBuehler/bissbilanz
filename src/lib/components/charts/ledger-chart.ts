/**
 * Ledger styling for layerchart: charts are drawn in ink, secondary and
 * hairline with at most one meaningful macro or status colour; tick labels are
 * mono 12 secondary, the grid is a hairline, and the tooltip is an ink chip.
 * Spread these into a chart's `props` so every chart reads the same.
 */
import { getLocale } from '$lib/paraglide/runtime';

/** The tooltip as an ink chip: on-ink text, mono values, no border or shadow. */
export const LEDGER_TOOLTIP = {
	root: {
		variant: 'none' as const,
		classes: {
			root: 'rounded-md bg-ink px-2.5 py-1.5 text-on-ink'
		}
	},
	header: { class: 'type-label font-semibold text-on-ink' },
	item: {
		classes: {
			label: 'type-label text-on-ink',
			value: 'type-meta text-on-ink'
		}
	}
};

/** Mono 12 secondary tick labels. */
export const LEDGER_TICK_LABEL = { class: 'type-meta fill-ink-secondary' };

/** Horizontal hairline grid only. */
export const LEDGER_GRID = { y: { class: 'stroke-hairline' } };

/** A dashed tertiary rule at a goal or reference value. */
export const goalLine = (y: number) => ({
	type: 'line' as const,
	y,
	// `!` beats ChartContainer's hairline override for every `.lc-line`.
	props: { line: { class: '!stroke-ink-secondary [stroke-dasharray:4_4] [stroke-width:1.25]' } }
});

/** The app language's date locale (not the browser region), as the Ledger headers use. */
export const chartLocale = (): string => (getLocale() === 'de' ? 'de-DE' : 'en-GB');

/** Short date tick: "30 Nov" / "30. Nov.", or "Mon 30" / "Mo. 30" with the weekday. */
export const shortDateTick = (iso: string, withWeekday = false) =>
	new Date(`${iso}T00:00:00Z`).toLocaleDateString(
		chartLocale(),
		withWeekday
			? { weekday: 'short', day: 'numeric', timeZone: 'UTC' }
			: { day: 'numeric', month: 'short', timeZone: 'UTC' }
	);

/** Weekday name for Monday-based index 0..6: "Monday" / "Montag". */
export const weekdayName = (index: number, style: 'long' | 'short' = 'long') =>
	new Date(Date.UTC(2024, 0, 1 + index)).toLocaleDateString(chartLocale(), {
		weekday: style,
		timeZone: 'UTC'
	});

/** Every nth label so at most `max` ticks show along a band axis. */
export const sparseTicks = <T>(labels: T[], max = 5): T[] => {
	if (labels.length <= max) return labels;
	const step = Math.ceil(labels.length / max);
	return labels.filter((_, i) => i % step === 0);
};
