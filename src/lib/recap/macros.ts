import type { Recap } from './types';

export type MacroKey = keyof Recap['macros'];

const MACROS: MacroKey[] = ['protein', 'carbs', 'fat', 'fiber'];

export const macrosAscending = (macros: Recap['macros']): MacroKey[] =>
	[...MACROS].sort((a, b) => macros[a] - macros[b]);
