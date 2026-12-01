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
	destructive: 'var(--destructive)'
} as const;

/**
 * Meals are told apart by ink shades, not hues, so the macro colours keep their
 * meaning; the meal name is always printed next to its share.
 */
export const MEAL_COLORS: Record<string, string> = {
	Breakfast: 'var(--ink)',
	Lunch: 'var(--ink-secondary)',
	Dinner: 'var(--ink-tertiary)',
	Snacks: 'var(--hairline)'
};

/** Fallback for meal types without an assigned chart colour. */
export const DEFAULT_MEAL_COLOR = 'var(--ink-tertiary)';
