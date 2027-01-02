import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { helpGuides } from '$lib/help/guides';
import { helpShot, marker } from '$lib/help/shots';
import { studies } from '$lib/help/studies';

const root = path.resolve(__dirname, '../..');
const locales = ['en', 'de'];
const slugs = helpGuides.map((guide) => guide.slug);
const source = (locale: string, slug: string) =>
	readFileSync(path.join(root, 'src/lib/help/content', locale, `${slug}.svelte`), 'utf8');

const figures = (locale: string, slug: string) =>
	[...source(locale, slug).matchAll(/<HelpShot\s([\s\S]*?)\n>([\s\S]*?)<\/HelpShot>/g)].map(
		([, props, body]) => ({
			name: props.match(/name="([^"]+)"/)?.[1] ?? '',
			marks: [...(props.match(/marks=\{\[([\s\S]*?)\]\}/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map(
				([, mark]) => mark
			),
			legend: body.match(/<li>/g)?.length ?? 0
		})
	);

describe.each(locales)('help guides in %s', (locale) => {
	test.each(slugs)('%s explains every mark it draws', (slug) => {
		expect(source(locale, slug).match(/<HelpShot\b/g)?.length ?? 0).toBe(
			figures(locale, slug).length
		);
		for (const { name, marks, legend } of figures(locale, slug)) {
			const { spots } = helpShot(name, locale);
			expect(Object.keys(spots), name).toEqual(expect.arrayContaining(marks));
			expect(legend, name).toBe(marks.length);
		}
	});

	test('link only to guides and sections that exist', () => {
		for (const slug of slugs) {
			for (const [, target, id] of source(locale, slug).matchAll(
				/href="\/help\/([\w-]+)(?:#([\w-]+))?"/g
			)) {
				expect(slugs, slug).toContain(target);
				if (id) expect(source(locale, target), slug).toContain(`id="${id}"`);
			}
		}
	});

	test('use every recorded picture', () => {
		const used = slugs.flatMap((slug) => figures(locale, slug).map(({ name }) => name));
		const recorded = (folder: string, ending: string) =>
			readdirSync(path.join(root, folder))
				.filter((file) => file.endsWith(`-${locale}${ending}`))
				.map((file) => file.slice(0, -`-${locale}${ending}`.length))
				.sort();
		expect(recorded('static/help', '.png')).toEqual([...new Set(used)].sort());
		expect(recorded('src/lib/help/shots', '.json')).toEqual(recorded('static/help', '.png'));
	});
});

test('the two languages show the same pictures and marks', () => {
	for (const slug of slugs) expect(figures('de', slug)).toEqual(figures('en', slug));
});

test('every study is cited', () => {
	const cited = locales.flatMap((locale) =>
		slugs.flatMap((slug) =>
			[...source(locale, slug).matchAll(/<Study id="([^"]+)"/g)].map(([, id]) => id)
		)
	);
	expect([...new Set(cited)].sort()).toEqual(Object.keys(studies).sort());
});

test('a number never covers the spot it points at', () => {
	const at = (x: number, w: number) => marker({ x, y: 40, w, h: 10 }).chip;
	expect(at(5, 90)).toEqual({ x: 0, y: 45, above: false });
	expect(at(80, 15)).toEqual({ x: 100, y: 45, above: false });
	expect(at(40, 20)).toEqual({ x: 50, y: 40, above: true });
});
