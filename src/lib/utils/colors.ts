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
