export type MacroKey = 'calories' | 'protein' | 'carbs' | 'fat' | 'fiber';

/**
 * Tailwind utility classes per macro in the Ledger language: the macro colours
 * (Calories=Blue accent, Protein=Red, Carbs=Orange, Fat=Yellow, Fiber=Green)
 * appear only on bars; numbers are ink, the calorie figure is the accent, and
 * nothing gets a tinted tile. Tailwind needs literal class strings.
 *
 * For a CSS colour value (charts, inline styles), see `$lib/colors`.
 */

/** A macro value set as text: ink, with the calorie figure in the accent. */
export const MACRO_TEXT_CLASS: Record<MacroKey, string> = {
	calories: 'text-ledger-accent',
	protein: 'text-ink',
	carbs: 'text-ink',
	fat: 'text-ink',
	fiber: 'text-ink'
};

/** The macro name above or beside its value. */
export const MACRO_LABEL_CLASS: Record<MacroKey, string> = {
	calories: 'text-ink-secondary',
	protein: 'text-ink-secondary',
	carbs: 'text-ink-secondary',
	fat: 'text-ink-secondary',
	fiber: 'text-ink-secondary'
};

/** Ledger has no tinted stat tiles; kept so older call sites render flat. */
export const MACRO_CARD_BG_CLASS: Record<MacroKey, string> = {
	calories: '',
	protein: '',
	carbs: '',
	fat: '',
	fiber: ''
};

/** A compact macro "chip": plain secondary text, no fill. */
export const MACRO_BADGE_CLASS: Record<MacroKey, string> = {
	calories: 'text-ink-secondary',
	protein: 'text-ink-secondary',
	carbs: 'text-ink-secondary',
	fat: 'text-ink-secondary',
	fiber: 'text-ink-secondary'
};

/** Solid fill for a macro bar or split-bar segment. */
export const MACRO_BAR_CLASS: Record<MacroKey, string> = {
	calories: 'bg-calories',
	protein: 'bg-protein',
	carbs: 'bg-carbs',
	fat: 'bg-fat',
	fiber: 'bg-fiber'
};

/**
 * The official Nutri-Score colours with readable text, the food's own grade
 * filled; the letter keeps the grade readable without colour.
 */
export const NUTRI_SCORE_CLASS: Record<'a' | 'b' | 'c' | 'd' | 'e', string> = {
	a: 'bg-nutri-a text-on-nutri-a',
	b: 'bg-nutri-b text-on-nutri-b',
	c: 'bg-nutri-c text-on-nutri-c',
	d: 'bg-nutri-d text-on-nutri-d',
	e: 'bg-nutri-e text-on-nutri-e'
};

/** The NOVA group colours as Open Food Facts draws them, the number on top. */
export const NOVA_CLASS: Record<1 | 2 | 3 | 4, string> = {
	1: 'bg-nova-1 text-on-nova-1',
	2: 'bg-nova-2 text-on-nova-2',
	3: 'bg-nova-3 text-on-nova-3',
	4: 'bg-nova-4 text-on-nova-4'
};
