import { describe, expect, test } from 'vitest';
import { cn } from '$lib/utils';

describe('cn with the Ledger type styles', () => {
	test('a later type style replaces size, leading, weight and family utilities', () => {
		expect(cn('text-sm leading-none font-medium text-ink', 'type-body')).toBe('text-ink type-body');
	});

	test('one type style replaces another', () => {
		expect(cn('type-label', 'type-body-dense')).toBe('type-body-dense');
	});

	test('a later weight still refines a type style', () => {
		expect(cn('type-body', 'font-semibold')).toBe('type-body font-semibold');
	});

	test('colours are left alone', () => {
		expect(cn('type-meta text-ink-secondary', 'text-ink')).toBe('type-meta text-ink');
	});
});
