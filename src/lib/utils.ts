import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';
import type { HTMLAttributes } from 'svelte/elements';

/** The Ledger type styles from app.css (`type-body`, `type-meta` ...). */
const LEDGER_TYPES = [
	'hero',
	'display',
	'figure',
	'emphasis',
	'value',
	'title-large',
	'title',
	'unit',
	'body',
	'body-dense',
	'row-value',
	'row-value-large',
	'label',
	'aside',
	'meta',
	'eyebrow',
	'tab',
	'action'
];

// A `type-*` style sets the family, size, weight, line height and tracking, so
// it replaces those utilities when it comes later: `cn('text-sm leading-none',
// 'type-body')` keeps only `type-body`. A later size or weight utility still
// refines a type style (`cn('type-body', 'font-semibold')`).
const twMerge = extendTailwindMerge<'ledger-type'>({
	extend: {
		classGroups: { 'ledger-type': [{ type: LEDGER_TYPES }] },
		conflictingClassGroups: {
			'ledger-type': ['font-size', 'leading', 'font-family', 'font-weight', 'tracking']
		}
	}
});

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & {
	ref?: U | null;
};

export type WithoutChildren<T> = T extends { children?: unknown } ? Omit<T, 'children'> : T;

export type WithoutChild<T> = T extends { child?: unknown } ? Omit<T, 'child'> : T;

export type WithoutChildrenOrChild<T> = T extends { children?: unknown; child?: unknown }
	? Omit<T, 'children' | 'child'>
	: T extends { children?: unknown }
		? Omit<T, 'children'>
		: T extends { child?: unknown }
			? Omit<T, 'child'>
			: T;

export type Primitive<T, U extends keyof HTMLAttributes<HTMLElement> = never> = Omit<
	HTMLAttributes<HTMLElement>,
	U
> &
	T;
