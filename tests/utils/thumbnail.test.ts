import { describe, test, expect } from 'vitest';
import { thumbnailInitial } from '$lib/utils/thumbnail';

describe('thumbnailInitial', () => {
	test('uppercases the first character', () => {
		expect(thumbnailInitial('banana')).toBe('B');
		expect(thumbnailInitial('Äpfel')).toBe('Ä');
	});

	test('ignores leading whitespace', () => {
		expect(thumbnailInitial('  porridge')).toBe('P');
	});

	test('falls back for an empty name', () => {
		expect(thumbnailInitial('')).toBe('?');
		expect(thumbnailInitial('   ')).toBe('?');
	});

	test('keeps a surrogate pair intact', () => {
		expect(thumbnailInitial('🍕 Pizza')).toBe('🍕');
	});
});
