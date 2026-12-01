import { getContext, setContext } from 'svelte';
import type { InsightCardId } from './card-ids';

export type InsightPinContext = {
	readonly id: InsightCardId;
	readonly pinned: boolean;
	toggle: () => void;
};

const KEY = Symbol('insight-pin');

export const setInsightPinContext = (value: () => InsightPinContext) => setContext(KEY, value);

export const getInsightPinContext = (): (() => InsightPinContext) | undefined =>
	getContext<(() => InsightPinContext) | undefined>(KEY);

const BASIS_KEY = Symbol('insight-basis');

/**
 * Days an insight card's data covers when that differs from the Insights range
 * (the TDEE model's own window, or a wider one for an insight that needs more
 * days than the range holds), else null. The card says so in a line under its
 * content.
 */
export const setInsightBasisContext = (value: () => number | null) => setContext(BASIS_KEY, value);

export const getInsightBasisContext = (): (() => number | null) | undefined =>
	getContext<(() => number | null) | undefined>(BASIS_KEY);
