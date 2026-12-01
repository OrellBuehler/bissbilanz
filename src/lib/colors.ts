/**
 * Colour values for charts and inline styles, as CSS custom properties from the
 * Ledger tokens in app.css, so they follow light and dark mode. Use them where
 * a CSS colour is needed (SVG fill/stroke, layerchart `cRange`, `style=`); in
 * markup prefer the Tailwind utilities (`bg-protein`, `text-ledger-accent` ...).
 * Colour coding: Calories=Blue (the accent), Protein=Red, Carbs=Orange,
 * Fat=Yellow, Fiber=Green. Never append an alpha suffix to these; use
 * `color-mix()` or an opacity instead.
 */
export const MACRO_COLORS = {
	calories: 'var(--ledger-accent)',
	protein: 'var(--protein)',
	carbs: 'var(--carbs)',
	fat: 'var(--fat)',
	fiber: 'var(--fiber)'
} as const;

/** Ink, hairline and the accent: the colours a Ledger chart is drawn with. */
export const CHART_COLORS = {
	ink: 'var(--ink)',
	secondary: 'var(--ink-secondary)',
	tertiary: 'var(--ink-tertiary)',
	hairline: 'var(--hairline)',
	accent: 'var(--ledger-accent)',
	positive: 'var(--positive)',
	positiveBand: 'var(--positive-band)',
	destructive: 'var(--destructive)',
	water: 'var(--water)'
} as const;

/**
 * Shades of ink for series without a colour of their own (meals in their
 * order, heatmap steps): 0 is solid ink, each further step lighter, mixed into
 * the ground so the shades stay opaque where segments touch. Meals are told
 * apart this way, not by hue, so the macro colours keep their meaning; the meal
 * name is always printed next to its share. Same steps as the mobile apps.
 */
export const inkShade = (index: number): string => {
	const pct = [100, 62, 36, 18][index] ?? Math.max(8, 18 - 3 * (index - 3));
	return pct === 100 ? 'var(--ink)' : `color-mix(in srgb, var(--ink) ${pct}%, var(--ground))`;
};
