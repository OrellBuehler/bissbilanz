import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import wordList from '../../training-data/word-list.json';

const messages = (lang: 'en' | 'de') =>
	Object.entries(
		JSON.parse(readFileSync(`messages/training/${lang}.json`, 'utf8')) as Record<string, string>
	);

describe('training texts name no injury or illness (docs: training-data/README.md)', () => {
	test.each(['en', 'de'] as const)('%s messages', (lang) => {
		const hits = messages(lang).filter(([, value]) =>
			wordList[lang].some((word) => new RegExp(word, 'iu').test(value))
		);
		expect(hits).toEqual([]);
	});

	test('the list finds what it should', () => {
		const matches = (lang: 'en' | 'de', value: string) =>
			wordList[lang].some((word) => new RegExp(word, 'iu').test(value));
		expect(matches('en', 'Prevents injuries')).toBe(true);
		expect(matches('de', 'Beugt Verletzungen vor')).toBe(true);
		expect(matches('en', 'Healthy adults')).toBe(false);
		expect(matches('de', 'Beug dich nach vorne')).toBe(false);
	});
});
